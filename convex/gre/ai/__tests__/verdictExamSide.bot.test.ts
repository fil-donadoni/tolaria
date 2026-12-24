// The exam side BY RULE (issue #10851, ADR 0186 Decision 7): player Verdicts
// the lock names in `examIds` are held out whatever their scenario hashes to.
//
// Claims, each a property the Weight Fit or Held-out Agreement depends on:
//
//  - an older lock (no `examIds`) still reads, as no exam side, and is
//    written back to the byte — upcast at read, never rewritten;
//  - a named Verdict is held out, never reaches the fit, and is counted on
//    the rule side of the exam; the Test Position override still wins, and
//    burns it;
//  - a Minimal Pair is never split by the rule — the lock refuses it;
//  - the exam step widens the lock on the exam side only: the fit over the
//    widened lock is the fit over the committed lock, whatever the committed
//    weights are, a re-run is a no-op, a Promotion carries the exam side unchanged, and nothing locked
//    is ever dropped or moved by it.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_EVAL_WEIGHTS } from "../evalWeights";
import {
    runVerdictPromotionStep,
    WEIGHTS_LAG_NOTE,
} from "../blade/verdictPromotion";
import {
    ATTESTATION_OBJECT_PREFIX,
    RESOLUTION_OBJECT_PREFIX,
    VERDICT_OBJECT_PREFIX,
    encodeVerdictObject,
    putAttestation,
    putResolution,
    putVerdict,
} from "../../../verdictStore";
import {
    createMemoryVerdictStore,
    type MemoryVerdictStore,
} from "../../../verdictStoreMemory";
import {
    burnedCountOf,
    burnedOf,
    EVAL_WEIGHTS_PATH,
    evalPairsOf,
    fitInputPairs,
    heldOutBucketOf,
    parseVerdictLock,
    planExam,
    planPromotion,
    positionKeyOf,
    scenarioKeyOf,
    serializeVerdictLock,
    validateStoreObjects,
    verdictIdOf,
    verdictSideOf,
    verdictSidesOf,
    verdictsFromLock,
    verdictsFromRegistry,
    VERDICT_LOCK_PATH,
    type Discriminant,
    type EvalPair,
    type StoreObject,
    type StoredVerdictPayload,
    type VerdictJudgement,
    type VerdictLock,
} from "../verdicts";

const ROOT = resolve(__dirname, "../../../..");
const COMMITTED_WEIGHTS_SOURCE = readFileSync(
    join(ROOT, EVAL_WEIGHTS_PATH),
    "utf8"
);
const NO_TEST_POSITIONS: ReadonlySet<string> = new Set();
const PACK = "0".repeat(64);
const END_STEP: Discriminant = { kind: "step", detail: "opponent's end step" };

const board = (turn: number) => ({
    spec: { cards: [], phase: "PRECOMBAT_MAIN" as const, turn },
    seat: "me" as const,
    candidates: [
        { key: '{"kind":"pass"}', description: "pass" },
        { key: '{"kind":"cast-spell"}', description: "cast Terror" },
    ],
});

const judgementAt = (turn: number): VerdictJudgement => ({
    ...board(turn),
    answer: { kind: "right", rightIndexes: [1] },
});

/** The first board, scanning turns, whose scenario hashes to `bucket0` (or
 *  not) — so a test can prove the rule, not the hash, decided. */
function boardHashing(fitSide: boolean, from = 1): VerdictJudgement {
    for (let turn = from; turn < from + 500; turn++) {
        const j = judgementAt(turn);
        if ((heldOutBucketOf(scenarioKeyOf(j)) === 0) !== fitSide) return j;
    }
    throw new Error("no board in 500 turns");
}

const payloadOf = (j: VerdictJudgement): StoredVerdictPayload => {
    const { verdictId } = encodeVerdictObject(j);
    return { verdictId, payload: j };
};

const lockOf = (
    judgements: VerdictJudgement[],
    examIds?: string[]
): VerdictLock => ({
    verdictIds: judgements.map((j) => verdictIdOf(j)),
    packHash: PACK,
    ...(examIds === undefined ? {} : { examIds }),
});

const read = (judgements: VerdictJudgement[], examIds?: string[]) =>
    verdictsFromLock(lockOf(judgements, examIds), judgements.map(payloadOf));

describe("the lock format carries the exam side (issue #10851)", () => {
    it("reads the committed lock and writes it back to the byte, with or without its exam side", () => {
        const text = readFileSync(join(ROOT, VERDICT_LOCK_PATH), "utf8");
        const lock = parseVerdictLock(text);
        expect(serializeVerdictLock(lock)).toBe(text);
        // The committed lock carries an exam side since issue #10855; the
        // same lock without it still reads as having none and keeps its bytes.
        // Its corrections go with it: a correction names an exam Verdict.
        const bare = serializeVerdictLock({
            ...lock,
            examIds: undefined,
            corrections: undefined,
        });
        expect(parseVerdictLock(bare)).not.toHaveProperty("examIds");
        expect(serializeVerdictLock(parseVerdictLock(bare))).toBe(bare);
    });

    it("writes examIds sorted, before verdictIds, and reads them back", () => {
        const [a, b] = [judgementAt(1), judgementAt(2)];
        const ids = [verdictIdOf(a), verdictIdOf(b)];
        const text = serializeVerdictLock(
            lockOf([a, b], ids.slice().reverse())
        );
        expect(parseVerdictLock(text).examIds).toEqual(ids.slice().sort());
        expect(text.indexOf('"examIds"')).toBeLessThan(
            text.indexOf('"verdictIds"')
        );
    });

    it("refuses an exam id the lock does not name, or names twice", () => {
        const a = judgementAt(1);
        const other = verdictIdOf(judgementAt(2));
        expect(() =>
            parseVerdictLock(JSON.stringify(lockOf([a], [other])))
        ).toThrow(/"examIds"\[0\] .* which "verdictIds" does not name/);
        const id = verdictIdOf(a);
        expect(() =>
            parseVerdictLock(JSON.stringify(lockOf([a], [id, id])))
        ).toThrow(/"examIds" names .* twice/);
    });
});

describe("a Verdict named by rule is held out (issue #10851)", () => {
    it("is held out though it hashes fit-side, and its pairs never reach the fit", () => {
        const j = boardHashing(true);
        const [plain] = read([j]);
        const [exam] = read([j], [verdictIdOf(j)]);
        expect(verdictSideOf(plain, NO_TEST_POSITIONS)).toBe("fit");
        expect(exam.heldOutByRule).toBe(true);
        expect(verdictSideOf(exam, NO_TEST_POSITIONS)).toBe("held-out");
        const pairs = [{ verdictId: exam.id, kind: "right" } as EvalPair];
        expect(fitInputPairs(pairs, [plain], NO_TEST_POSITIONS)).toHaveLength(
            1
        );
        expect(fitInputPairs(pairs, [exam], NO_TEST_POSITIONS)).toEqual([]);
    });

    it("counts the exam by side: hash, rule, and their total", () => {
        const byRule = boardHashing(true);
        const byHash = boardHashing(false);
        const verdicts = read([byRule, byHash], [verdictIdOf(byRule)]);
        expect(burnedCountOf(verdicts, NO_TEST_POSITIONS)).toEqual({
            burned: 0,
            heldOutN: 2,
            byHash: 1,
            byRule: 1,
            corrected: 0,
            lastCorrectedAt: null,
        });
    });

    it("yields to the Test Position override, and is then burned", () => {
        const j = boardHashing(true);
        const verdicts = read([j], [verdictIdOf(j)]);
        const admitted = new Set([scenarioKeyOf(j)]);
        expect(verdictSideOf(verdicts[0], admitted)).toBe("fit");
        expect(burnedOf(verdicts, admitted)).toEqual(verdicts);
    });
});

describe("the rule never splits a Minimal Pair (issue #10851, ADR 0148)", () => {
    const anchor = (turn: number): VerdictJudgement => ({
        ...board(turn),
        answer: { kind: "forbidden", forbiddenIndexes: [1] },
        classification: { kind: "conditional", discriminant: END_STEP },
    });
    const halfOf = (a: VerdictJudgement, turn: number): VerdictJudgement => ({
        ...board(turn),
        answer: { kind: "right", rightIndexes: [1] },
        pairOf: { anchorId: verdictIdOf(a), discriminant: END_STEP },
    });

    it("puts both halves on the exam side when both are named", () => {
        const a = anchor(10);
        const h = halfOf(a, 11);
        const verdicts = read([a, h], [verdictIdOf(a), verdictIdOf(h)]);
        const sides = verdictSidesOf(verdicts, NO_TEST_POSITIONS);
        expect([...sides.values()]).toEqual(["held-out", "held-out"]);
    });

    it("refuses a lock naming one half without the other", () => {
        const a = anchor(10);
        const h = halfOf(a, 11);
        expect(() => read([a, h], [verdictIdOf(a)])).toThrow(
            /splits the Minimal Pair/
        );
        expect(() => read([a, h], [verdictIdOf(h)])).toThrow(
            /splits the Minimal Pair/
        );
    });

    it("refuses a named half whose anchor the lock does not name", () => {
        const h = halfOf(anchor(10), 11);
        expect(() => read([h], [verdictIdOf(h)])).toThrow(
            /anchor .* the lock does not name/
        );
    });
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

async function listing(
    store: MemoryVerdictStore,
    prefix: string
): Promise<StoreObject[]> {
    return Promise.all(
        (await store.list(prefix)).map(async (name) => ({
            name,
            bytes: (await store.get(name))!,
        }))
    );
}

const validate = async (store: MemoryVerdictStore) =>
    validateStoreObjects(
        await listing(store, VERDICT_OBJECT_PREFIX),
        await listing(store, ATTESTATION_OBJECT_PREFIX),
        () => null,
        [],
        await listing(store, RESOLUTION_OBJECT_PREFIX)
    );

describe("planExam — the lock widens on the exam side only (issue #10851)", () => {
    it("appends what is new to the exam side, keeps the locked ids, and is a no-op re-run", async () => {
        const store = createMemoryVerdictStore();
        const fitId = await stored(store, judgementAt(1));
        const locked = planPromotion(null, await validate(store)).lock;
        const examId = await stored(store, judgementAt(2));

        const plan = planExam(locked, await validate(store), NO_TEST_POSITIONS);
        expect(plan.named).toEqual([examId]);
        expect(plan.lock.verdictIds).toEqual([fitId, examId]);
        expect(plan.lock.examIds).toEqual([examId]);
        expect(plan.noop).toBe(false);

        const again = planExam(
            plan.lock,
            await validate(store),
            NO_TEST_POSITIONS
        );
        expect(again.noop).toBe(true);
        expect(again.lock).toEqual(plan.lock);
    });

    it("a Promotion carries the exam side: nothing held out by rule moves to the fit", async () => {
        const store = createMemoryVerdictStore();
        await stored(store, judgementAt(1));
        const examId = await stored(store, judgementAt(2));
        const exam = planExam(null, await validate(store), NO_TEST_POSITIONS);
        expect(exam.lock.examIds?.sort()).toEqual(exam.lock.verdictIds.sort());
        await stored(store, judgementAt(3));
        const promoted = planPromotion(exam.lock, await validate(store)).lock;
        expect(promoted.verdictIds).toHaveLength(3);
        expect(promoted.examIds).toContain(examId);
        expect(promoted.examIds).toHaveLength(2);
    });

    it("refuses to drop a locked verdict that is no longer promotable", async () => {
        const store = createMemoryVerdictStore();
        await stored(store, judgementAt(1));
        const locked = planPromotion(null, await validate(store)).lock;
        // The same board judged the other way: the locked verdict is contested.
        await stored(store, {
            ...judgementAt(1),
            answer: { kind: "right", rightIndexes: [0] },
        });
        const validation = await validate(store);
        expect(() => planExam(locked, validation, NO_TEST_POSITIONS)).toThrow(
            /no longer promotable[^]*PRD issue #10849/
        );
    });
});

describe("verdicts:exam — the engine step (issue #10851)", () => {
    /** A registry position as a stored judgement, answered `right`. */
    const judgementOn = (
        pick: ReturnType<typeof verdictsFromRegistry>["verdicts"][number],
        right: number
    ): VerdictJudgement => ({
        spec: pick.spec,
        ...(pick.setup?.length ? { setup: pick.setup } : {}),
        seat: pick.seat,
        ...(pick.deckKnowledge?.length
            ? { deckKnowledge: pick.deckKnowledge }
            : {}),
        candidates: pick.candidates,
        answer: { kind: "right", rightIndexes: [right] },
    });

    /** Two real two-candidate positions the committed weights satisfy with
     *  room to spare, the second hashing FIT-side: judged the other way, it
     *  is a pair the fit could only answer by moving a weight. */
    function positions() {
        const satisfied = verdictsFromRegistry().verdicts.filter((v) => {
            if (
                v.answer.kind !== "right" ||
                v.answer.rightIndexes.length !== 1 ||
                v.candidates.length !== 2
            )
                return false;
            const out = evalPairsOf(v, DEFAULT_EVAL_WEIGHTS);
            return (
                out.error === undefined &&
                out.pairs.length > 0 &&
                out.pairs.every((p) => p.delta > 1)
            );
        });
        const right = (v: (typeof satisfied)[number]) =>
            v.answer.kind === "right" ? v.answer.rightIndexes[0] : 0;
        const fitSide = satisfied.filter(
            (v) => heldOutBucketOf(scenarioKeyOf(v)) !== 0
        );
        if (fitSide.length < 2) throw new Error("need two fit-side positions");
        const [first, second] = fitSide;
        return {
            locked: judgementOn(first, right(first)),
            flipped: judgementOn(second, 1 - right(second)),
        };
    }

    const b64 = async (store: MemoryVerdictStore, prefix: string) =>
        (await listing(store, prefix)).map(({ name, bytes }) => ({
            name,
            base64: Buffer.from(bytes).toString("base64"),
        }));

    /** A Promotion of one fit-side position, then a second one stored: the
     *  flipped position the exam step must hold out. */
    async function promotedThenFlipped() {
        const { locked, flipped } = positions();
        const store = createMemoryVerdictStore();
        await stored(store, locked);
        const snapshot = async () => ({
            verdictObjects: await b64(store, VERDICT_OBJECT_PREFIX),
            attestationObjects: await b64(store, ATTESTATION_OBJECT_PREFIX),
        });
        const promoted = runVerdictPromotionStep(
            {
                mode: "promote",
                lock: null,
                streakLedger: null,
                admission: {
                    minPersons: 2,
                    ownerPersons: [],
                    minConsecutivePromotions: 1,
                    seeds: [1],
                    iterations: 30,
                },
                evalWeightsSource: COMMITTED_WEIGHTS_SOURCE,
                ...(await snapshot()),
            },
            []
        );
        if (promoted.mode !== "promote" || promoted.noop)
            throw new Error("expected a promotion that writes");
        const flippedId = await stored(store, flipped);
        return { promoted, flippedId, snapshot };
    }

    it("widens the lock on the exam side, and a re-run is a no-op: the exam side is invisible to the fit", async () => {
        const { promoted, flippedId, snapshot } = await promotedThenFlipped();
        const exam = runVerdictPromotionStep(
            {
                mode: "exam",
                lock: promoted.lockText,
                evalWeightsSource: promoted.evalWeightsSource,
                ...(await snapshot()),
            },
            []
        );
        if (exam.mode !== "exam" || exam.noop)
            throw new Error("expected an exam step that writes");
        expect(exam.lock.examIds).toEqual([flippedId]);
        expect(exam.text).toContain("rule side 1");
        expect(exam.text).not.toContain(WEIGHTS_LAG_NOTE);
        expect(exam).not.toHaveProperty("evalWeightsSource");

        const again = runVerdictPromotionStep(
            {
                mode: "exam",
                lock: exam.lockText,
                evalWeightsSource: promoted.evalWeightsSource,
                ...(await snapshot()),
            },
            []
        );
        expect(again).toMatchObject({ mode: "exam", noop: true });
    });

    it("seals instead, on the same store: only sealedIds moves, and the exam step then has nothing new (issue #13801)", async () => {
        const { promoted, flippedId, snapshot } = await promotedThenFlipped();
        const step = async (mode: "seal" | "exam", lock: string) =>
            runVerdictPromotionStep(
                {
                    mode,
                    lock,
                    evalWeightsSource: promoted.evalWeightsSource,
                    ...(await snapshot()),
                },
                []
            );
        const out = await step("seal", promoted.lockText);
        if (out.mode !== "seal" || out.noop) throw new Error("expected a seal");
        expect(parseVerdictLock(out.lockText)).toEqual({
            ...parseVerdictLock(promoted.lockText),
            sealedIds: [flippedId],
        });
        expect(await step("seal", out.lockText)).toMatchObject({ noop: true });
        expect(await step("exam", out.lockText)).toMatchObject({ noop: true });
    });

    // The committed weights are base-owned derived state (`derive:sync`
    // refits them after a merge), and the fit reads them on paths that never
    // take the fit base, so a refit moves the next fit (issue #13849). The
    // exam's proof is the committed lock's fit, never those bytes.
    it("runs over committed weights that are not the lock's fit, and says so (issue #13849)", async () => {
        const { promoted, flippedId, snapshot } = await promotedThenFlipped();
        expect(promoted.evalWeightsSource).not.toBe(COMMITTED_WEIGHTS_SOURCE);
        const exam = runVerdictPromotionStep(
            {
                mode: "exam",
                lock: promoted.lockText,
                evalWeightsSource: COMMITTED_WEIGHTS_SOURCE,
                ...(await snapshot()),
            },
            []
        );
        if (exam.mode !== "exam" || exam.noop)
            throw new Error("expected an exam step that writes");
        expect(exam.lock.examIds).toEqual([flippedId]);
        expect(exam.text).toContain(WEIGHTS_LAG_NOTE);
    });

    it("reads a refit's own jitter as no lag: the note keeps the refit check's tolerance", async () => {
        const { promoted, snapshot } = await promotedThenFlipped();
        const line = promoted.evalWeightsSource.match(
            /^ {4}manaWeight: (-?[\d.]+),$/m
        )!;
        const jittered = promoted.evalWeightsSource.replace(
            line[0],
            `    manaWeight: ${Number(line[1]) * (1 + 1e-7)},`
        );
        expect(jittered).not.toBe(promoted.evalWeightsSource);
        const exam = runVerdictPromotionStep(
            {
                mode: "exam",
                lock: promoted.lockText,
                evalWeightsSource: jittered,
                ...(await snapshot()),
            },
            []
        );
        if (exam.mode !== "exam" || exam.noop)
            throw new Error("expected an exam step that writes");
        expect(exam.text).not.toContain(WEIGHTS_LAG_NOTE);
    });
});

describe("a conceded exam Verdict is corrected in place (PRD issue #11330 story 3)", () => {
    const CONCEDED_AT = Date.parse("2026-11-30T09:00:00.000Z");

    /** The owner concedes `old` to the model: the corrected Verdict, and the
     *  resolution accepting it over `old` with the reason — the one act
     *  `verdictReviewActions.concedeToModel` writes. */
    async function concede(
        store: MemoryVerdictStore,
        old: VerdictJudgement
    ): Promise<string> {
        const corrected: VerdictJudgement = {
            ...old,
            answer: { kind: "right", rightIndexes: [0] },
        };
        const correctedId = await stored(store, corrected);
        await putResolution(store, {
            positionKey: positionKeyOf(old),
            acceptedVerdictId: correctedId,
            rejected: [
                {
                    verdictId: verdictIdOf(old),
                    reason: "the model was right: passing keeps Terror for the bigger threat",
                },
            ],
            author: "prod-a:owner",
            createdAt: CONCEDED_AT,
        });
        return correctedId;
    }

    it("puts the corrected Verdict on the exam in the old one's place, keeps the old one in the store, and counts only the corrected", async () => {
        const store = createMemoryVerdictStore();
        const fitId = await stored(store, judgementAt(1));
        const locked = planPromotion(null, await validate(store)).lock;
        const old = judgementAt(2);
        const oldId = await stored(store, old);
        const exam = planExam(locked, await validate(store), NO_TEST_POSITIONS);
        expect(exam.lock.examIds).toEqual([oldId]);

        const correctedId = await concede(store, old);
        const plan = planExam(
            exam.lock,
            await validate(store),
            NO_TEST_POSITIONS
        );
        expect(plan.noop).toBe(false);
        expect(plan.named).toEqual([]);
        expect(plan.corrected).toEqual([
            { replaces: oldId, verdictId: correctedId },
        ]);
        expect(plan.lock.verdictIds).toEqual([fitId, correctedId]);
        expect(plan.lock.examIds).toEqual([correctedId]);
        expect(plan.lock.corrections).toEqual({
            [correctedId]: {
                replaces: oldId,
                resolutionId: expect.stringMatching(/^v1-/),
                correctedAt: "2026-11-30T09:00:00.000Z",
            },
        });
        // The old one is retained in the Verdict Store, with its reason.
        const names = await store.list(VERDICT_OBJECT_PREFIX);
        expect(names.filter((n) => n.includes(oldId))).toHaveLength(1);
        const validation = await validate(store);
        expect(validation.rows.find((r) => r.verdictId === oldId)?.status).toBe(
            "rejected"
        );

        // The lock round-trips, and every exam tool reads the corrected one
        // only: the held-out count, and its correction line.
        const text = serializeVerdictLock(plan.lock);
        expect(serializeVerdictLock(parseVerdictLock(text))).toBe(text);
        const verdicts = verdictsFromLock(parseVerdictLock(text), plan.entries);
        expect(verdicts.map((v) => v.id)).toEqual([fitId, correctedId]);
        const count = burnedCountOf(verdicts, NO_TEST_POSITIONS);
        expect(count.byRule).toBe(1);
        expect(count.corrected).toBe(1);
        expect(count.lastCorrectedAt).toBe("2026-11-30T09:00:00.000Z");

        const again = planExam(plan.lock, validation, NO_TEST_POSITIONS);
        expect(again.noop).toBe(true);
        expect(again.lock).toEqual(plan.lock);
        // A Promotion carries the correction with the exam side.
        const promoted = planPromotion(plan.lock, validation).lock;
        expect(promoted.corrections).toEqual(plan.lock.corrections);
    });

    it("corrects a conceded Verdict held out by its hash, and names the correction on the exam by rule", async () => {
        const store = createMemoryVerdictStore();
        const old = boardHashing(false);
        const oldId = await stored(store, old);
        // Locked by a Promotion: on the exam side by its bucket, not by rule.
        const locked = planPromotion(null, await validate(store)).lock;
        expect(locked.examIds).toBeUndefined();

        const correctedId = await concede(store, old);
        const plan = planExam(locked, await validate(store), NO_TEST_POSITIONS);
        expect(plan.corrected).toEqual([
            { replaces: oldId, verdictId: correctedId },
        ]);
        expect(plan.lock.verdictIds).toEqual([correctedId]);
        // The correction hashes wherever it hashes: the rule holds it out.
        expect(plan.lock.examIds).toEqual([correctedId]);
        expect(plan.lock.corrections?.[correctedId]?.replaces).toBe(oldId);
    });

    it("never corrects a fit-side Verdict: dropping it would move the weights", async () => {
        const store = createMemoryVerdictStore();
        const old = boardHashing(true);
        await stored(store, old);
        const locked = planPromotion(null, await validate(store)).lock;
        await concede(store, old);
        const validation = await validate(store);
        expect(() => planExam(locked, validation, NO_TEST_POSITIONS)).toThrow(
            /no longer promotable/
        );
    });

    it("refuses a lock whose correction still names the conceded Verdict", () => {
        const [a, b] = [judgementAt(1), judgementAt(2)];
        const [aId, bId] = [verdictIdOf(a), verdictIdOf(b)];
        const lock: VerdictLock = {
            ...lockOf([a, b], [bId]),
            corrections: {
                [bId]: {
                    replaces: aId,
                    resolutionId: "v1-x",
                    correctedAt: "2026-11-30T09:00:00.000Z",
                },
            },
        };
        expect(() => serializeVerdictLock(lock)).toThrow(
            /still names — a conceded Verdict is counted nowhere/
        );
        expect(() =>
            serializeVerdictLock({
                ...lockOf([a, b], [bId]),
                corrections: {
                    [aId]: {
                        replaces: bId,
                        resolutionId: "v1-x",
                        correctedAt: "2026-11-30T09:00:00.000Z",
                    },
                },
            })
        ).toThrow(/"examIds" does not name it/);
    });
});

describe('a "both stand" regrade reaches the lock on the exam step (PRD issue #11330 story 5)', () => {
    /** The review's "both stand": the owner attests the SAME Verdict again,
     *  Preferred, with the model's move accepted. */
    const bothStand = (store: MemoryVerdictStore, verdictId: string) =>
        putAttestation(store, {
            verdictId,
            author: "prod-a:alice",
            sourceAxis: "explicit",
            grade: "preferred",
            acceptedIndexes: [0],
            // Newer than `stored`'s undated one: this revision is current.
            createdAt: Date.parse("2026-12-01T17:00:00.000Z"),
        });

    it("regrades a locked exam Verdict, by rule or by hash, and is a no-op re-run", async () => {
        const store = createMemoryVerdictStore();
        const byHashId = await stored(store, boardHashing(false));
        const locked = planPromotion(null, await validate(store)).lock;
        const byRuleId = await stored(store, boardHashing(true, 600));
        const exam = planExam(locked, await validate(store), NO_TEST_POSITIONS);
        expect(exam.lock.examIds).toEqual([byRuleId]);

        await bothStand(store, byHashId);
        await bothStand(store, byRuleId);
        const plan = planExam(
            exam.lock,
            await validate(store),
            NO_TEST_POSITIONS
        );
        expect(plan.noop).toBe(false);
        expect(plan.regraded).toEqual([byHashId, byRuleId].sort());
        const preferred = { grade: "preferred", acceptedIndexes: [0] };
        expect(plan.lock.readings).toEqual({
            [byHashId]: preferred,
            [byRuleId]: preferred,
        });
        expect(plan.lock.verdictIds).toEqual(exam.lock.verdictIds);

        const again = planExam(
            plan.lock,
            await validate(store),
            NO_TEST_POSITIONS
        );
        expect(again.noop).toBe(true);
        expect(again.lock).toEqual(plan.lock);
    });

    it("never regrades a fit-side Verdict: that moves the weights, a Promotion's act", async () => {
        const store = createMemoryVerdictStore();
        const fitId = await stored(store, boardHashing(true));
        const locked = planPromotion(null, await validate(store)).lock;
        await bothStand(store, fitId);
        const plan = planExam(locked, await validate(store), NO_TEST_POSITIONS);
        expect(plan.regraded).toEqual([]);
        expect(plan.noop).toBe(true);
        expect(plan.lock.readings).toBeUndefined();
    });
});

describe("a retired Verdict leaves the exam, and the fit only with a Promotion (issue #13839)", () => {
    const REASON = "captured before the monarch reached the Scenario Spec";
    const validateRetiring = async (
        store: MemoryVerdictStore,
        retired: ReadonlyMap<string, string>
    ) =>
        validateStoreObjects(
            await listing(store, VERDICT_OBJECT_PREFIX),
            await listing(store, ATTESTATION_OBJECT_PREFIX),
            () => null,
            [],
            await listing(store, RESOLUTION_OBJECT_PREFIX),
            retired
        );

    it("is never promotable, and says why", async () => {
        const store = createMemoryVerdictStore();
        const id = await stored(store, judgementAt(1));
        const validation = await validateRetiring(
            store,
            new Map([[id, REASON]])
        );
        expect(validation.promotable).toEqual([]);
        expect(validation.rows.find((r) => r.verdictId === id)).toMatchObject({
            status: "retired",
            reasons: [expect.stringContaining(REASON)],
        });
    });

    it("drops a retired exam Verdict from the lock, its reading with it, and is a no-op re-run", async () => {
        const store = createMemoryVerdictStore();
        const fitId = await stored(store, boardHashing(true));
        const locked = planPromotion(null, await validate(store)).lock;
        const examId = await stored(store, judgementAt(700));
        const keptId = await stored(store, judgementAt(701));
        const exam = planExam(locked, await validate(store), NO_TEST_POSITIONS);
        expect(exam.lock.examIds?.sort()).toEqual([examId, keptId].sort());

        const retired = new Map([[examId, REASON]]);
        const validation = await validateRetiring(store, retired);
        const plan = planExam(exam.lock, validation, NO_TEST_POSITIONS);
        expect(plan.noop).toBe(false);
        expect(plan.retired).toEqual([{ verdictId: examId, why: REASON }]);
        expect(plan.lock.verdictIds).toEqual([fitId, keptId]);
        expect(plan.lock.examIds).toEqual([keptId]);
        expect(plan.lock.readings?.[examId]).toBeUndefined();
        expect(plan.entries.map((e) => e.verdictId)).toEqual([fitId, keptId]);

        const again = planExam(plan.lock, validation, NO_TEST_POSITIONS);
        expect(again.noop).toBe(true);
        expect(again.lock).toEqual(plan.lock);
    });

    it("keeps a retired fit-side Verdict locked until a Promotion, which drops it", async () => {
        const store = createMemoryVerdictStore();
        const fitId = await stored(store, boardHashing(true));
        const otherId = await stored(store, boardHashing(true, 600));
        const locked = planPromotion(null, await validate(store)).lock;

        const validation = await validateRetiring(
            store,
            new Map([[fitId, REASON]])
        );
        const plan = planExam(locked, validation, NO_TEST_POSITIONS);
        expect(plan.noop).toBe(true);
        expect(plan.lock).toEqual(locked);
        expect(plan.retiredFitSide).toEqual([fitId]);

        const promoted = planPromotion(locked, validation);
        expect(promoted.lock.verdictIds).toEqual([otherId]);
        expect(promoted.dropped).toEqual([
            { verdictId: fitId, why: expect.stringContaining(REASON) },
        ]);
    });
});
