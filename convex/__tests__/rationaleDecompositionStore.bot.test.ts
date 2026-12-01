// A Rationale decomposition in the Verdict Store (PRD issue #10083): a decided
// record, stored beside the attestation it decomposes, read back intact, and
// never moving an existing verdict or attestation.
//
// Against the in-memory store (`verdictStoreMemory.ts`). A `.bot.test.ts`
// because it derives ids through `convex/gre/ai/verdicts/identity`.

import { describe, expect, it } from "vitest";
import { decideDecomposition } from "../gre/ai/verdicts/decomposition";
import {
    verdictIdOf,
    type VerdictJudgement,
} from "../gre/ai/verdicts/identity";
import type {
    RationaleDecomposition,
    VerdictAttestation,
} from "../gre/ai/verdicts/types";
import {
    drainDecompositionOutbox,
    storeDecompositionRow,
    type DecompositionOutboxRow,
} from "../rationaleDecompositionsOutbox";
import {
    VerdictStoreIntegrityError,
    attestationRevisionPrefix,
    decodeDecompositionObject,
    encodeDecompositionObject,
    putAttestation,
    putDecomposition,
    putVerdict,
    readDecomposition,
    readStoredCorpus,
    readStoredDecompositions,
} from "../verdictStore";
import { createMemoryVerdictStore } from "../verdictStoreMemory";

const JUDGEMENT: VerdictJudgement = {
    spec: { cards: [{ name: "Counterspell", owner: "me", zone: "hand" }] },
    seat: "me",
    candidates: [
        { key: '{"kind":"pass"}', description: "pass" },
        { key: '{"kind":"play-land"}', description: "play Island" },
    ],
    answer: { kind: "right", rightIndexes: [0] },
};
const VERDICT = verdictIdOf(JUDGEMENT);
const AUTHOR = "jovial-guineapig-250:u-judge";

const ATTESTATION: VerdictAttestation = {
    verdictId: VERDICT,
    author: AUTHOR,
    sourceAxis: "explicit",
    createdAt: 500,
    rationale: "they have Exhume and a reanimation target, hold the counter",
    grade: "clear",
};

const PROPOSED: RationaleDecomposition = {
    verdictId: VERDICT,
    attestationAuthor: AUTHOR,
    proposer: "claude-opus-5-5",
    proposal: {
        factors: [
            { name: "answer coverage", dependsOnDeckNeeds: false },
            { name: "exposure", dependsOnDeckNeeds: false },
        ],
        dominant: "exposure",
        condition: { kind: "card", detail: "a reanimation spell in hand" },
    },
    state: "proposed",
    proposedAt: 1_000,
};
const CONFIRMED = {
    ...decideDecomposition(PROPOSED, { kind: "confirm" }, 2_000),
    deployment: "jovial-guineapig-250",
    deploymentKind: "cloud" as const,
};
const CORRECTED = decideDecomposition(
    PROPOSED,
    {
        kind: "correct",
        correction: {
            factors: [{ name: "delay cost", dependsOnDeckNeeds: true }],
            dominant: "delay cost",
            condition: { kind: "other", detail: "unless I am the beatdown" },
        },
    },
    2_000
);

async function attestedStore(attestation = ATTESTATION) {
    const store = createMemoryVerdictStore();
    await putVerdict(store, JUDGEMENT);
    await putAttestation(store, attestation);
    return store;
}

describe("a decided decomposition reaches the Verdict Store", () => {
    it("is read back intact — confirmed", async () => {
        const store = await attestedStore();
        const put = await putDecomposition(store, CONFIRMED);
        expect(put.outcome).toBe("created");
        expect(
            await readDecomposition(store, VERDICT, AUTHOR, put.decompositionId)
        ).toEqual(CONFIRMED);
        expect(await readStoredDecompositions(store)).toEqual([CONFIRMED]);
    });

    it("is read back intact — corrected, with the original proposal beside the correction", async () => {
        const store = await attestedStore();
        const put = await putDecomposition(store, CORRECTED);
        const back = await readDecomposition(
            store,
            VERDICT,
            AUTHOR,
            put.decompositionId
        );
        expect(back?.proposal).toEqual(PROPOSED.proposal);
        expect(back?.correction?.dominant).toBe("delay cost");
        expect(back?.state).toBe("corrected");
    });

    it("is idempotent: the same decision a second time answers exists", async () => {
        const store = await attestedStore();
        await putDecomposition(store, CONFIRMED);
        expect((await putDecomposition(store, CONFIRMED)).outcome).toBe(
            "exists"
        );
    });

    it("changes nothing about the verdict or the attestation it decomposes", async () => {
        const store = await attestedStore();
        const before = await readStoredCorpus(store);
        const [attestationName] = await store.list(
            attestationRevisionPrefix(VERDICT, AUTHOR)
        );
        const attestationBytes = store.objects.get(attestationName);
        await putDecomposition(store, CONFIRMED);
        await putDecomposition(store, CORRECTED);
        expect(await readStoredCorpus(store)).toEqual(before);
        expect(before.verdicts.map(verdictIdOf)).toEqual([VERDICT]);
        expect(attestationBytes).toBeDefined();
        expect(store.objects.get(attestationName)).toEqual(attestationBytes);
    });
});

describe("the store refuses a decomposition that could not count", () => {
    it("of an attestation the store does not hold", async () => {
        const store = createMemoryVerdictStore();
        await putVerdict(store, JUDGEMENT);
        await expect(putDecomposition(store, CONFIRMED)).rejects.toThrow(
            /holds no attestation/
        );
        expect(await readStoredDecompositions(store)).toEqual([]);
    });

    it("of an attestation that carries no Rationale", async () => {
        const silent: VerdictAttestation = { ...ATTESTATION };
        delete silent.rationale;
        const store = await attestedStore(silent);
        await expect(putDecomposition(store, CONFIRMED)).rejects.toThrow(
            /no Rationale/
        );
        expect(await readStoredDecompositions(store)).toEqual([]);
    });

    it("an open proposal: the store keeps decisions", () => {
        expect(() => encodeDecompositionObject(PROPOSED)).toThrow(
            /open proposal/
        );
    });

    it("a stored object whose bytes were altered", () => {
        const { name, bytes } = encodeDecompositionObject(CONFIRMED);
        const text = new TextDecoder()
            .decode(bytes)
            .replace('"confirmed"', '"rejected"');
        expect(() =>
            decodeDecompositionObject(name, new TextEncoder().encode(text))
        ).toThrow(VerdictStoreIntegrityError);
    });
});

describe("the decomposition outbox", () => {
    const row = (
        record: RationaleDecomposition,
        id: string
    ): DecompositionOutboxRow => ({
        _id: id,
        verdictId: record.verdictId,
        attestationAuthor: record.attestationAuthor,
        proposer: record.proposer,
        proposal: record.proposal,
        state: record.state,
        ...(record.correction === undefined
            ? {}
            : { correction: record.correction }),
        proposedAt: record.proposedAt as number,
        ...(record.decidedAt === undefined
            ? {}
            : { decidedAt: record.decidedAt }),
        ...(record.state === "proposed"
            ? {}
            : {
                  decompositionId: encodeDecompositionObject({
                      ...record,
                      deployment: "jovial-guineapig-250",
                      deploymentKind: "cloud",
                  }).decompositionId,
              }),
        deployment: "jovial-guineapig-250",
        deploymentKind: "cloud",
    });

    it("stores a decided row, reads it back, and marks it; an open proposal stays pending", async () => {
        const store = await attestedStore();
        const marked: string[] = [];
        const report = await drainDecompositionOutbox({
            storeRow: (r) => storeDecompositionRow(store, r),
            now: () => 9_000,
            pendingDecompositions: async () => [
                row(CONFIRMED, "r-confirmed"),
                row(PROPOSED, "r-proposed"),
            ],
            markDecompositionStored: async ({ rowId }) => {
                marked.push(rowId);
            },
        });
        expect(report.stored).toBe(1);
        expect(marked).toEqual(["r-confirmed"]);
        expect(report.pending.map((p) => p.rowId)).toEqual(["r-proposed"]);
        expect(await readStoredDecompositions(store)).toEqual([CONFIRMED]);
    });
});
