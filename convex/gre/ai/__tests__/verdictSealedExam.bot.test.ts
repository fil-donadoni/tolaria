// The sealed exam (issue #13801): player Verdicts the lock names in
// `sealedIds`, apart from its corpus, so that no reading, fit or export can
// count them until the exam is opened on purpose.
//
//  - sealed ids live outside `verdictIds`: a lock naming one in both is
//    refused, and an older lock keeps its exact bytes;
//  - the seal takes exactly what the exam step would have taken, and changes
//    nothing else in the lock: ids, pack, exam side;
//  - neither the exam step nor a Promotion ever takes a sealed Verdict;
//  - once a seal exists, a new Verdict is sealed first: the exam step refuses.
import { describe, expect, it } from "vitest";
import {
    ATTESTATION_OBJECT_PREFIX,
    VERDICT_OBJECT_PREFIX,
    putAttestation,
    putVerdict,
} from "../../../verdictStore";
import {
    createMemoryVerdictStore,
    type MemoryVerdictStore,
} from "../../../verdictStoreMemory";
import {
    parseVerdictLock,
    planExam,
    planPromotion,
    planSeal,
    serializeVerdictLock,
    validateStoreObjects,
    verdictIdOf,
    type VerdictJudgement,
    type VerdictLock,
} from "../verdicts";

const NO_TEST_POSITIONS: ReadonlySet<string> = new Set();

const judgementAt = (turn: number, right = 1): VerdictJudgement => ({
    spec: { cards: [], phase: "PRECOMBAT_MAIN" as const, turn },
    seat: "me",
    candidates: [
        { key: '{"kind":"pass"}', description: "pass" },
        { key: '{"kind":"cast-spell"}', description: "cast Terror" },
    ],
    answer: { kind: "right", rightIndexes: [right] },
});

async function stored(
    store: MemoryVerdictStore,
    j: VerdictJudgement
): Promise<string> {
    const { verdictId } = await putVerdict(store, j);
    await putAttestation(store, {
        verdictId,
        author: "prod-a:alice",
        sourceAxis: "explicit",
    });
    return verdictId;
}

const listing = async (store: MemoryVerdictStore, prefix: string) =>
    Promise.all(
        (await store.list(prefix)).map(async (name) => ({
            name,
            bytes: (await store.get(name))!,
        }))
    );

const validate = async (store: MemoryVerdictStore) =>
    validateStoreObjects(
        await listing(store, VERDICT_OBJECT_PREFIX),
        await listing(store, ATTESTATION_OBJECT_PREFIX),
        () => null,
        []
    );

/** A lock holding one exam Verdict, and two newer ones in the store. */
async function lockedThenTwoNew() {
    const store = createMemoryVerdictStore();
    await stored(store, judgementAt(1));
    const lock = planExam(null, await validate(store), NO_TEST_POSITIONS).lock;
    const fresh = [
        await stored(store, judgementAt(2)),
        await stored(store, judgementAt(3)),
    ].sort();
    return { store, lock, fresh };
}

const seal = async (store: MemoryVerdictStore, lock: VerdictLock) =>
    planSeal(lock, await validate(store), NO_TEST_POSITIONS);

describe("the lock format carries the seal (issue #13801)", () => {
    it("writes sealedIds sorted and reads them back; a lock without them keeps its bytes", async () => {
        const { lock, fresh } = await lockedThenTwoNew();
        const text = serializeVerdictLock({
            ...lock,
            sealedIds: fresh.slice().reverse(),
        });
        expect(parseVerdictLock(text).sealedIds).toEqual(fresh);
        expect(serializeVerdictLock(parseVerdictLock(text))).toBe(text);
        expect(serializeVerdictLock({ ...lock, sealedIds: [] })).toBe(
            serializeVerdictLock(lock)
        );
    });

    it("refuses a sealed id that is no id, is named twice, or is also in the corpus", async () => {
        const { lock, fresh } = await lockedThenTwoNew();
        const text = (sealedIds: string[]) =>
            JSON.stringify({ ...lock, sealedIds });
        expect(() => parseVerdictLock(text(["nope"]))).toThrow(
            /"sealedIds"\[0\] .* not a verdict id/
        );
        expect(() => parseVerdictLock(text([fresh[0], fresh[0]]))).toThrow(
            /"sealedIds" names .* twice/
        );
        expect(() => parseVerdictLock(text([lock.verdictIds[0]]))).toThrow(
            /"verdictIds" also names/
        );
    });
});

describe("planSeal (issue #13801)", () => {
    it("seals what the lock does not name, leaves the rest of the lock as it was, and is a no-op re-run", async () => {
        const { store, lock, fresh } = await lockedThenTwoNew();
        const plan = await seal(store, lock);
        expect(plan.sealed).toEqual(fresh);
        expect(plan.noop).toBe(false);
        expect(plan.lock).toEqual({ ...lock, sealedIds: fresh });

        const again = await seal(store, plan.lock);
        expect(again).toMatchObject({ sealed: [], unsealed: [], noop: true });
        expect(again.lock).toEqual(plan.lock);
    });

    it("drops a sealed Verdict that is no longer promotable, naming why", async () => {
        const { store, lock, fresh } = await lockedThenTwoNew();
        const plan = await seal(store, lock);
        // Another answer on turn 2's board contests it.
        await stored(store, judgementAt(2, 0));
        const after = await seal(store, plan.lock);
        expect(after.unsealed).toHaveLength(1);
        expect(after.unsealed[0].why).toMatch(/contested|disagree|answers/i);
        expect(after.lock.sealedIds).toHaveLength(1);
        expect(fresh).toContain(after.lock.sealedIds![0]);
    });
});

describe("no step reads a sealed Verdict (issue #13801)", () => {
    it("the exam step and a Promotion leave it out and carry the seal", async () => {
        const { store, lock } = await lockedThenTwoNew();
        const sealed = (await seal(store, lock)).lock;
        const validation = await validate(store);

        const exam = planExam(sealed, validation, NO_TEST_POSITIONS);
        expect(exam).toMatchObject({ named: [], noop: true });
        expect(exam.lock).toEqual(sealed);

        const newId = await stored(store, judgementAt(4));
        const promoted = planPromotion(sealed, await validate(store));
        expect(promoted.added).toEqual([newId]);
        expect(promoted.lock.sealedIds).toEqual(sealed.sealedIds);
    });

    it("a late half of a sealed Minimal Pair waits for the seal: no other step takes it", async () => {
        const { store, lock } = await lockedThenTwoNew();
        const discriminant = {
            kind: "step" as const,
            detail: "opponent's end step",
        };
        const anchor: VerdictJudgement = {
            ...judgementAt(10),
            answer: { kind: "forbidden", forbiddenIndexes: [1] },
            classification: { kind: "conditional", discriminant },
        };
        const half = (turn: number): VerdictJudgement => ({
            ...judgementAt(turn),
            pairOf: { anchorId: verdictIdOf(anchor), discriminant },
        });
        const anchorId = await stored(store, anchor);
        const firstId = await stored(store, half(11));
        const sealed = (await seal(store, lock)).lock;
        expect(sealed.sealedIds).toEqual(
            expect.arrayContaining([anchorId, firstId])
        );

        const lateId = await stored(store, half(12));
        const validation = await validate(store);
        expect(planPromotion(sealed, validation).added).toEqual([]);
        const exam = planExam(sealed, validation, NO_TEST_POSITIONS);
        expect(exam.named).toEqual([]);
        expect(exam.skipped.map((s) => s.verdictId)).toEqual([lateId]);
        expect((await seal(store, sealed)).sealed).toEqual([lateId]);
    });

    it("once a seal exists, the exam step refuses a Verdict nobody sealed", async () => {
        const { store, lock } = await lockedThenTwoNew();
        const sealed = (await seal(store, lock)).lock;
        await stored(store, judgementAt(4));
        const validation = await validate(store);
        expect(() => planExam(sealed, validation, NO_TEST_POSITIONS)).toThrow(
            /verdicts:seal/
        );
        expect((await seal(store, sealed)).lock.sealedIds).toHaveLength(3);
    });
});
