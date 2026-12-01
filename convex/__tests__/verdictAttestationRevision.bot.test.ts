// An author revises their own attestation of a Verdict (ADR 0128 §4, issue
// #11395): a revision is a new immutable object beside the old one, and every
// reader — the corpus read, the review merge, a promotion's readings — keeps
// the author's newest word. Objects written before revisions existed are read
// beside the new ones.
//
// A `.bot.test.ts` because it derives ids through
// `convex/gre/ai/verdicts/identity`.

import { describe, expect, it } from "vitest";
import {
    positionKeyOf,
    verdictIdOf,
    type VerdictJudgement,
} from "../gre/ai/verdicts/identity";
import {
    promotionReadings,
    validateStoreObjects,
    type StoreObject,
} from "../gre/ai/verdicts/promotion";
import type { VerdictAttestation } from "../gre/ai/verdicts/types";
import {
    ATTESTATION_OBJECT_PREFIX,
    VERDICT_OBJECT_PREFIX,
    VerdictStoreIntegrityError,
    attestationRevisionPrefix,
    decodeAttestationObject,
    encodeAttestationObject,
    legacyAttestationObjectName,
    putAttestation,
    putVerdict,
    readAttestation,
    readStoredCorpus,
    type VerdictStoreWriter,
} from "../verdictStore";
import {
    createMemoryVerdictStore,
    type MemoryVerdictStore,
} from "../verdictStoreMemory";
import { reviewSourcesOf } from "../verdictReview";
import {
    storeOutboxRow,
    type OutboxRow,
    type VerdictDeployment,
} from "../verdictsOutbox";

const HERE: VerdictDeployment = { name: "jovial-guineapig-250", kind: "cloud" };

const JUDGEMENT: VerdictJudgement = {
    spec: { cards: [{ name: "Mountain", owner: "me" }] },
    seat: "me",
    candidates: [
        { key: '{"kind":"pass"}', description: "pass" },
        { key: '{"kind":"cast-spell"}', description: "cast Lightning Bolt" },
        { key: '{"kind":"play-land"}', description: "play Mountain" },
    ],
    answer: { kind: "right", rightIndexes: [1] },
};
const VERDICT_ID = verdictIdOf(JUDGEMENT);
const OWNER = `${HERE.name}:u-owner`;
const TESTER = `${HERE.name}:u-tester`;

/** A fat outbox row by the owner, as `submit` writes it. */
const ownerRow = (
    id: string,
    createdAt: number,
    reading: Pick<OutboxRow, "grade" | "acceptedIndexes" | "note"> = {}
): OutboxRow => ({
    _id: id,
    ...JUDGEMENT,
    author: "Owner",
    authorId: "u-owner",
    createdAt,
    verdictHash: VERDICT_ID,
    positionKey: positionKeyOf(JUDGEMENT),
    attestationAuthor: OWNER,
    deployment: HERE.name,
    deploymentKind: HERE.kind,
    ...reading,
});

const word = (
    author: string,
    createdAt: number,
    reading: Pick<VerdictAttestation, "grade" | "acceptedIndexes"> = {}
): VerdictAttestation => ({
    verdictId: VERDICT_ID,
    author,
    sourceAxis: "explicit",
    createdAt,
    ...reading,
});

/** An attestation as the store held it before revisions: at
 *  `attestations/<verdictId>/<author>`. */
function putLegacy(
    store: MemoryVerdictStore,
    attestation: VerdictAttestation
): void {
    store.objects.set(
        legacyAttestationObjectName(attestation.verdictId, attestation.author),
        encodeAttestationObject(attestation).bytes
    );
}

async function listing(
    store: MemoryVerdictStore,
    prefix: string
): Promise<StoreObject[]> {
    return Promise.all(
        (await store.list(prefix)).map(async (name) => ({
            name,
            bytes: (await store.get(name)) as Uint8Array,
        }))
    );
}

describe("an author revises their attestation (ADR 0128 §4)", () => {
    it("a second word by the same author reaches the store as a new object", async () => {
        const store = createMemoryVerdictStore();
        const first = await storeOutboxRow(store, ownerRow("r-1", 100), HERE);
        const revised = await storeOutboxRow(
            store,
            ownerRow("r-2", 200, { grade: "preferred", acceptedIndexes: [2] }),
            HERE
        );

        expect(first).toMatchObject({
            status: "stored",
            attestation: "created",
        });
        expect(revised).toMatchObject({
            status: "stored",
            attestation: "created",
        });
        expect(
            await store.list(attestationRevisionPrefix(VERDICT_ID, OWNER))
        ).toHaveLength(2);
        expect(await readAttestation(store, VERDICT_ID, OWNER)).toMatchObject({
            createdAt: 200,
            grade: "preferred",
            acceptedIndexes: [2],
        });
        // The same word again is the same object: a retried drain writes
        // nothing.
        expect(
            await storeOutboxRow(
                store,
                ownerRow("r-2", 200, {
                    grade: "preferred",
                    acceptedIndexes: [2],
                }),
                HERE
            )
        ).toMatchObject({ status: "stored", attestation: "exists" });
    });

    it("the drain leaves a row fat when the object it wrote does not read back, whatever else the author has stored", async () => {
        const store = createMemoryVerdictStore();
        await putVerdict(store, JUDGEMENT);
        // The owner's earlier word, stored before revisions existed.
        putLegacy(store, word(OWNER, 100));
        // A bucket that answers every attestation upload and keeps none.
        const dropping: VerdictStoreWriter = {
            get: (name) => store.get(name),
            list: (prefix) => store.list(prefix),
            put: async (name, bytes, type) =>
                name.startsWith(ATTESTATION_OBJECT_PREFIX)
                    ? "exists"
                    : store.put(name, bytes, type),
        };

        const result = await storeOutboxRow(
            dropping,
            ownerRow("r-2", 200, { grade: "preferred", acceptedIndexes: [2] }),
            HERE
        );

        expect(result).toEqual({
            status: "pending",
            rowId: "r-2",
            reason: `the attestation of ${VERDICT_ID} by ${OWNER} is not in the store after its upload`,
        });
    });

    it("a revision name holding another revision's bytes is refused", () => {
        const older = encodeAttestationObject(word(OWNER, 100));
        const newer = encodeAttestationObject(word(OWNER, 200));
        expect(() => decodeAttestationObject(newer.name, older.bytes)).toThrow(
            VerdictStoreIntegrityError
        );
        expect(() => decodeAttestationObject(newer.name, older.bytes)).toThrow(
            "not what its name promises"
        );
    });
});

describe("readers keep each author's newest word, legacy objects included", () => {
    it("the corpus read keeps one attestation per (verdict, author), the newest", async () => {
        const store = createMemoryVerdictStore();
        await putVerdict(store, JUDGEMENT);
        putLegacy(store, word(OWNER, 100));
        await putAttestation(
            store,
            word(OWNER, 200, { grade: "preferred", acceptedIndexes: [2] })
        );
        putLegacy(store, word(TESTER, 300, { grade: "indifferent" }));
        // Older than the tester's legacy word: history, not their reading.
        await putAttestation(store, word(TESTER, 50));

        const { attestations } = await readStoredCorpus(store);

        expect(
            attestations
                .map((a) => [a.author, a.createdAt, a.grade])
                .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
        ).toEqual([
            [OWNER, 200, "preferred"],
            [TESTER, 300, "indifferent"],
        ]);
        expect(
            (await readAttestation(store, VERDICT_ID, TESTER))?.createdAt
        ).toBe(300);
    });

    it("the review merge reads a revision still in the outbox over the store's word", async () => {
        const store = createMemoryVerdictStore();
        await putVerdict(store, JUDGEMENT);
        await putAttestation(store, {
            ...word(OWNER, 100),
            deployment: HERE.name,
        });

        const sources = reviewSourcesOf({
            stored: await readStoredCorpus(store),
            verdictRows: [
                ownerRow("r-2", 200, {
                    grade: "preferred",
                    acceptedIndexes: [2],
                }),
            ],
            resolutionRows: [],
            here: HERE,
        });

        expect(
            sources.attestations.map((a) => [a.author, a.createdAt, a.grade])
        ).toEqual([[OWNER, 200, "preferred"]]);
    });

    it("a promotion reads the revised grade, not the one it replaced", async () => {
        const store = createMemoryVerdictStore();
        await putVerdict(store, JUDGEMENT);
        // Least committal across both would read `indifferent`; the owner's
        // word now is `preferred`.
        putLegacy(store, word(OWNER, 100, { grade: "indifferent" }));
        await putAttestation(
            store,
            word(OWNER, 200, { grade: "preferred", acceptedIndexes: [2] })
        );

        const validation = validateStoreObjects(
            await listing(store, VERDICT_OBJECT_PREFIX),
            await listing(store, ATTESTATION_OBJECT_PREFIX),
            () => null
        );

        expect(validation.attestationProblems).toEqual([]);
        expect(
            promotionReadings(validation, [VERDICT_ID], () => false)
        ).toEqual({
            [VERDICT_ID]: { grade: "preferred", acceptedIndexes: [2] },
        });
    });
});
