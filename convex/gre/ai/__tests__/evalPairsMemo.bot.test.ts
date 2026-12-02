// The Eval Pairs memo (issue #11466): a corpus walk that shares one reads the
// same pairs a cold build does. Through the REAL builder, enumerator and probe
// on a registry position, like `verdicts.bot.test.ts`.
import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../blade/registry";
import { DEFAULT_EVAL_WEIGHTS } from "../evalWeights";
import {
    buildVerdictState,
    createEvalPairsMemo,
    evalPairsOf,
    verdictFromScenario,
    withWeight,
    type Verdict,
} from "../verdicts";

const STONE_RAIN_LABEL =
    "board-aware removal: casts Stone Rain on a land when there is nothing better to do";

function stoneRainVerdict(): Verdict {
    const scenario = BLADE_SCENARIOS.find((s) => s.label === STONE_RAIN_LABEL);
    expect(
        scenario,
        `registry entry "${STONE_RAIN_LABEL}" is gone`
    ).toBeDefined();
    const out = verdictFromScenario(scenario!);
    expect("verdict" in out ? "" : out.gap.detail).toBe("");
    return (out as { verdict: Verdict }).verdict;
}

describe("the Eval Pairs memo hands back the cold build (issue #11466)", () => {
    it("at a second weight vector over a cached position, and on a hit", () => {
        const verdict = stoneRainVerdict();
        const moved = withWeight(
            DEFAULT_EVAL_WEIGHTS,
            "permanentWeight",
            DEFAULT_EVAL_WEIGHTS.permanentWeight * 1.5
        );
        const memo = createEvalPairsMemo();
        const first = evalPairsOf(verdict, DEFAULT_EVAL_WEIGHTS, memo);
        expect(first.error).toBeUndefined();
        expect(first.pairs.length).toBeGreaterThan(0);

        // The second vector reuses the cached position and moves, and probes
        // afresh: the same pairs as a cold build at that vector, and not the
        // first vector's (the weight move does move the features).
        const second = evalPairsOf(verdict, moved, memo);
        expect(memo.prepared.size).toBe(1);
        expect(memo.results.size).toBe(2);
        expect(second).toEqual(evalPairsOf(verdict, moved));
        expect(second.features).not.toEqual(first.features);

        // Two walks over it left the cached position as the builder made it.
        const [cached] = [...memo.prepared.values()];
        expect("state" in cached && cached.state).toEqual(
            buildVerdictState(verdict)
        );

        // A hit on a content-equal verdict object is the cold build bound to
        // THAT object, with pair objects of its own.
        const twin = stoneRainVerdict();
        const hit = evalPairsOf(twin, DEFAULT_EVAL_WEIGHTS, memo);
        expect(memo.results.size).toBe(2);
        expect(hit).toEqual(evalPairsOf(twin));
        expect(hit.verdict).toBe(twin);
        expect(hit.pairs[0].right).toBe(
            twin.candidates[hit.pairs[0].rightIndex]
        );
        expect(hit.pairs[0]).not.toBe(first.pairs[0]);
    });

    it("a cached result is frozen where it is shared: a write throws instead of reaching the next caller", () => {
        const verdict = stoneRainVerdict();
        const memo = createEvalPairsMemo();
        const first = evalPairsOf(verdict, DEFAULT_EVAL_WEIGHTS, memo);
        expect(() => {
            (first.pairs[0].basis as Record<string, number>).lifeWeight = 1e9;
        }).toThrow(TypeError);
        expect(() => {
            (first.features as unknown as number[]).push(0);
        }).toThrow(TypeError);
        // The pair object itself is this caller's own: a write lands on it
        // and never on the next hit.
        first.pairs[0].delta = 1e9;
        expect(
            evalPairsOf(verdict, DEFAULT_EVAL_WEIGHTS, memo).pairs[0].delta
        ).toBe(evalPairsOf(verdict).pairs[0].delta);
    });
});
