// "Both stand" (PRD issue #11330 story 5) end to end through the seams that
// already count an accepted alternative: the REGISTERED `recordBothStand`
// mutation writes the owner's attestation row, the outbox drain stores it
// beside the owner's earlier Clear word, a promotion reads the newest word
// into a Preferred reading (`grade.ts`), and pick agreement
// (`agreesWithVerdict`, the grader `searchVerdict` uses) and held-out eval
// agreement (`heldOutEvalAgreement`) count the model's move as agreement on
// that Verdict. No new Verdict and no second notion of an accepted move: the
// same id, the existing reading.
//
// A `.bot.test.ts` because it derives ids through
// `convex/gre/ai/verdicts/identity`.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agreesWithVerdict } from "../gre/ai/verdicts/grade";
import { heldOutEvalAgreement } from "../gre/ai/verdicts/heldOutAgreement";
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
import type { EvalPair } from "../gre/ai/verdicts/evalPairs";
import type { Verdict, VerdictReading } from "../gre/ai/verdicts/types";
import { recordBothStand } from "../verdictResolutions";
import {
    ATTESTATION_OBJECT_PREFIX,
    VERDICT_OBJECT_PREFIX,
} from "../verdictStore";
import {
    createMemoryVerdictStore,
    type MemoryVerdictStore,
} from "../verdictStoreMemory";
import {
    storeOutboxRow,
    type OutboxRow,
    type VerdictDeployment,
} from "../verdictsOutbox";
import {
    makeMutationCtx,
    runMutation,
    type Row,
} from "./gameMutationHarness.fixture";

const HERE: VerdictDeployment = { name: "jovial-guineapig-250", kind: "cloud" };
const OWNER = `${HERE.name}:u-owner`;
const ADMIN: Row = {
    _id: "u-owner",
    __table: "users",
    nickname: "Owner",
    isAdmin: true,
};

// The owner said "pass"; the model said "cast Lightning Bolt" (index 1).
const JUDGEMENT: VerdictJudgement = {
    spec: { cards: [{ name: "Mountain", owner: "me" }] },
    seat: "me",
    candidates: [
        { key: '{"kind":"pass"}', description: "pass" },
        { key: '{"kind":"cast-spell"}', description: "cast Lightning Bolt" },
        { key: '{"kind":"play-land"}', description: "play Mountain" },
    ],
    answer: { kind: "right", rightIndexes: [0] },
};
const VERDICT_ID = verdictIdOf(JUDGEMENT);
const MODEL_MOVE = 1;

/** The owner's first, Clear word, as `submit` writes it. */
const clearRow: OutboxRow = {
    _id: "r-clear",
    ...JUDGEMENT,
    author: "Owner",
    authorId: "u-owner",
    createdAt: 100,
    verdictHash: VERDICT_ID,
    positionKey: positionKeyOf(JUDGEMENT),
    attestationAuthor: OWNER,
    deployment: HERE.name,
    deploymentKind: HERE.kind,
};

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

/** The reading a promotion records for the Verdict, `undefined` = Clear. */
async function readingInStore(
    store: MemoryVerdictStore,
    verdictId: string = VERDICT_ID
): Promise<VerdictReading | undefined> {
    const validation = validateStoreObjects(
        await listing(store, VERDICT_OBJECT_PREFIX),
        await listing(store, ATTESTATION_OBJECT_PREFIX),
        () => null
    );
    expect(validation.attestationProblems).toEqual([]);
    return promotionReadings(
        validation,
        [verdictId],
        (author) => author === OWNER
    )[verdictId];
}

/** The Verdict as the lock carries it, on the held-out side. */
const verdictWith = (reading: VerdictReading | undefined): Verdict => ({
    id: VERDICT_ID,
    ...JUDGEMENT,
    author: OWNER,
    createdAt: "2026-12-01T00:00:00.000Z",
    source: "authored",
    heldOutByRule: true,
    ...(reading === undefined ? {} : { reading }),
});

/** Held-out eval agreement on one pair the Evaluation orders the WRONG way:
 *  the model's move scored above the owner's. */
const evalAgreed = (verdict: Verdict): number =>
    heldOutEvalAgreement(
        {
            pairs: [
                {
                    verdictId: VERDICT_ID,
                    otherIndex: MODEL_MOVE,
                    delta: -5,
                } as EvalPair,
            ],
            timing: [],
            incomplete: [],
        },
        [verdict],
        new Set()
    ).aggregate.agreed;

beforeEach(() => {
    vi.stubEnv("CONVEX_CLOUD_URL", `https://${HERE.name}.convex.cloud`);
});
afterEach(() => {
    vi.unstubAllEnvs();
});

describe('"both stand" reaches every agreement measure (PRD issue #11330 story 5)', () => {
    it("the owner's Preferred word over their Clear one makes the model's move agreement", async () => {
        const store = createMemoryVerdictStore();
        await storeOutboxRow(store, clearRow, HERE);

        // Before the ruling the model's move is a disagreement.
        const before = verdictWith(await readingInStore(store));
        expect(agreesWithVerdict(before, MODEL_MOVE)).toBe(false);
        expect(evalAgreed(before)).toBe(0);

        const stub = makeMutationCtx("u-owner", [ADMIN]);
        await runMutation(recordBothStand, stub.ctx, {
            verdictId: VERDICT_ID,
            positionKey: positionKeyOf(JUDGEMENT),
            judgement: JUDGEMENT,
            acceptedIndexes: [MODEL_MOVE],
            modelMove: "cast Lightning Bolt",
            modelReasoning: "Bolt removes the only blocker.",
            model: "claude-opus-5-5",
            promptVersion: "judge-2",
        });
        const attestation = stub.writes.find((w) => w.table === "verdicts");
        expect(attestation).toBeDefined();
        const written = stub.doc(attestation!.id) as unknown as OutboxRow;
        expect(written.verdictHash).toBe(VERDICT_ID);
        expect(await storeOutboxRow(store, written, HERE)).toMatchObject({
            status: "stored",
            attestation: "created",
        });

        const reading = await readingInStore(store);
        expect(reading).toEqual({
            grade: "preferred",
            acceptedIndexes: [MODEL_MOVE],
        });
        const after = verdictWith(reading);
        expect(agreesWithVerdict(after, MODEL_MOVE)).toBe(true);
        // The owner's own move still agrees; the third move still does not.
        expect(agreesWithVerdict(after, 0)).toBe(true);
        expect(agreesWithVerdict(after, 2)).toBe(false);
        expect(evalAgreed(after)).toBe(1);
    });

    it("on an answer that forbids exactly the model's move, writes Indifferent: every move stands", async () => {
        // The owner said "casting Lightning Bolt is wrong"; the model cast it.
        const forbidding: VerdictJudgement = {
            ...JUDGEMENT,
            answer: { kind: "forbidden", forbiddenIndexes: [MODEL_MOVE] },
        };
        const id = verdictIdOf(forbidding);
        const store = createMemoryVerdictStore();
        await storeOutboxRow(
            store,
            {
                ...clearRow,
                ...forbidding,
                verdictHash: id,
                positionKey: positionKeyOf(forbidding),
            },
            HERE
        );
        const stub = makeMutationCtx("u-owner", [ADMIN]);
        await runMutation(recordBothStand, stub.ctx, {
            verdictId: id,
            positionKey: positionKeyOf(forbidding),
            judgement: forbidding,
            acceptedIndexes: [MODEL_MOVE],
            modelMove: "cast Lightning Bolt",
            modelReasoning: "Bolt removes the only blocker.",
            model: "claude-opus-5-5",
            promptVersion: "judge-2",
        });
        const attestation = stub.writes.find((w) => w.table === "verdicts");
        const written = stub.doc(attestation!.id) as unknown as OutboxRow;
        await storeOutboxRow(store, written, HERE);
        expect(await readingInStore(store, id)).toEqual({
            grade: "indifferent",
        });
    });
});
