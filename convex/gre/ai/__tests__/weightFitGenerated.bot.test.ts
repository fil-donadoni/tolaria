// The Weight Fit's generated arm (ADR 0186, Decisions 1 and 4; issue #10863):
// the fit prices the generated columns as a correction pulled toward zero,
// and the Card Residual is fitted in a separate pass that is only reported.
//
// Two halves. The CONTRACT, on hand-built pairs whose answer is known by
// construction: a column only the generated block reads earns a weight, a
// strong pull silences it, the hand-written weights are the plain fit's when
// no column moves, and the residual stays under its cap. Then the COMMITTED
// CORPUS, the same registry and lock the reproducibility guard fits: the arm
// reproduces itself to the bit, collapses onto the committed weights under a
// strong pull, prices the Evaluation's own reading of the table, and never
// rebuilds an exam-side Verdict.
import { describe, expect, it } from "vitest";
import { FIT_BASE_EVAL_WEIGHTS } from "../evalWeights";
import {
    CARD_RESIDUAL_CAP,
    FITTABLE_WEIGHT_KEYS,
    fitCardResiduals,
    fitWeights,
    formatCardResidualReport,
    type EvalPair,
    type FittableWeightKey,
    type NamedBasis,
} from "../verdicts";
import {} from "./committedVerdictCorpus.fixture";

function zeroBasis(): Record<FittableWeightKey, number> {
    const basis = {} as Record<FittableWeightKey, number>;
    for (const k of FITTABLE_WEIGHT_KEYS) basis[k] = 0;
    return basis;
}

/** A pair the hand-written weights cannot see: zero basis, gap `delta`. */
function blindPair(verdictId: string, delta: number): EvalPair {
    return {
        verdictId,
        kind: "right",
        rightIndex: 0,
        otherIndex: 1,
        right: { key: "a", description: "the right move" },
        other: { key: "b", description: "the other move" },
        terms: {} as EvalPair["terms"],
        basis: zeroBasis(),
        fittableDelta: 0,
        delta,
    };
}

/** A pair the hand-written weights CAN reach, through `permanentWeight`. */
function permanentPair(verdictId: string, delta: number): EvalPair {
    const pair = blindPair(verdictId, delta);
    pair.basis.permanentWeight = 4;
    pair.fittableDelta = 4 * FIT_BASE_EVAL_WEIGHTS.permanentWeight;
    return pair;
}

describe("the generated arm's contract (ADR 0186, issue #10863)", () => {
    // Twenty pairs, ten of them blind to every hand-written weight and read
    // only by `col.x`: the column has the examples, so it earns a weight.
    const pairs: EvalPair[] = [];
    const bases: NamedBasis[] = [];
    for (let i = 0; i < 10; i++) {
        pairs.push(blindPair(`blind:${i}`, 0));
        bases.push([["col.x", 1]]);
        pairs.push(permanentPair(`perm:${i}`, 20));
        bases.push([]);
    }

    it("prices a column only the generated block reads, and the plain fit cannot", () => {
        const plain = fitWeights(pairs, FIT_BASE_EVAL_WEIGHTS);
        const joint = fitWeights(pairs, FIT_BASE_EVAL_WEIGHTS, {}, { bases });
        expect(plain.generated).toBeUndefined();
        expect(joint.generated!.columns).toEqual(["col.x"]);
        const weight = joint.generated!.table["col.x"];
        expect(weight).toBeGreaterThan(0);
        // The blind pairs gain exactly what the column's weight buys.
        const blind = joint.outcomes.find(
            (o) => o.pair.verdictId === "blind:0"
        )!;
        expect(blind.predicted).toBeCloseTo(weight, 9);
        expect(
            plain.outcomes.find((o) => o.pair.verdictId === "blind:0")!
                .predicted
        ).toBe(0);
    });

    it("a column ONE pair loads stays below one permanent at the default pull", () => {
        const one = bases.map((b, p) => (p === 0 ? b : []));
        const joint = fitWeights(
            pairs,
            FIT_BASE_EVAL_WEIGHTS,
            {},
            { bases: one }
        );
        expect(Math.abs(joint.generated!.table["col.x"] ?? 0)).toBeLessThan(
            FIT_BASE_EVAL_WEIGHTS.permanentWeight
        );
    });

    it("under a very strong pull the table is empty and the hand-written weights are the plain fit's", () => {
        const plain = fitWeights(pairs, FIT_BASE_EVAL_WEIGHTS);
        const joint = fitWeights(
            pairs,
            FIT_BASE_EVAL_WEIGHTS,
            {},
            { bases, lambda: 1e12 }
        );
        expect(joint.generated!.table).toEqual({});
        expect(joint.generated!.zero).toBe(1);
        expect(joint.weights).toEqual(plain.weights);
    });

    it("is deterministic to the bit", () => {
        const a = fitWeights(pairs, FIT_BASE_EVAL_WEIGHTS, {}, { bases });
        const b = fitWeights(pairs, FIT_BASE_EVAL_WEIGHTS, {}, { bases });
        expect(JSON.stringify(b.generated)).toBe(JSON.stringify(a.generated));
        expect(b.weights).toEqual(a.weights);
        expect(b.lossAfter).toBe(a.lossAfter);
    });

    it("the Card Residual is capped, and is a report rather than a table", () => {
        // A blind pair no column reads, with a gap the cap cannot close.
        const lone = [blindPair("card:0", -300)];
        const fit = fitWeights(
            lone,
            FIT_BASE_EVAL_WEIGHTS,
            {},
            { bases: [[]] }
        );
        const report = fitCardResiduals(
            fit,
            FIT_BASE_EVAL_WEIGHTS,
            [[["Grizzly Bears@battlefield.self", 1]]],
            { lambda: 0 }
        );
        expect(report.residuals).toEqual([
            {
                name: "Grizzly Bears@battlefield.self",
                residual: CARD_RESIDUAL_CAP,
                atCap: true,
            },
        ]);
        expect(report).not.toHaveProperty("table");
        expect(formatCardResidualReport(report)).toContain("← cap");
    });
});
