// The Eval Pair report — no fit yet (issue #3400, PRD #3397 story 5/6).
//
// Walks every pair of every verdict under the CURRENT weights and answers
// three questions, which are the three the Weight Fit will need answered
// before it is allowed to move anything:
//
//   1. Which pairs does the evaluation already order correctly? That count is
//      the BEFORE-STATE — the evaluation's own pass-rate on the same corpus
//      the blade suite measures the search on, and the number a refit has to
//      beat (ADR 0124 §2).
//   2. Which pairs does it get backwards? Each is printed with its verdict,
//      the two candidates and the term deltas, because "which term is wrong"
//      is the only actionable form of that answer.
//   3. Which pairs are CONTRADICTORY — identical feature vectors, opposite
//      order? No weight vector satisfies both, so they are not a fit failure
//      but a data failure: one of the two verdicts is wrong, or the position
//      differs in something no evaluation term can see. Surfaced by reading
//      (PRD story 6), never by a weaker Bot.
//
// Contradiction is decided on the FITTABLE basis, not on the full policy-value
// gap: the constraint a fit solves is `w · Δbasis ≥ δ`, so two pairs whose
// `Δbasis` are exact negatives are unsatisfiable together for EVERY `w`,
// whatever their residuals do. A pair whose residual alone decides it (a
// terminal win, the Danger Clock) is not contradictory — it is simply out of
// the fit's reach, which the violated list already says.
//
// A FOURTH answer falls out of the same arithmetic and is kept separate: the
// BLIND pair, where the evaluation cannot tell the two candidates apart AT
// ALL. That is what ADR 0124 §3 means by "the pairs the fit could not satisfy
// are reported, never dropped — they name a missing term", and it is, verbatim,
// the identical-feature-vector proof the root-rule moratorium (§5) demands
// before a decision may be settled at the root instead. Which makes the TEST
// for it load-bearing, and a zero `Δbasis` alone is NOT that test: several
// evaluation terms carry no `EvalWeights` scalar at all (`creatureValueRaw`,
// `nonCreatureBodyValue`, a hand card's clamped floor), so a pair the
// `creatures` term separates by 302 points reads as a zero basis delta —
// measured, 5 of the 30 must-tier pairs a basis-only test called blind. A root
// rule admitted on that "proof" would be admitted over a pair an EXISTING term
// already separates.
//
// So blind means all three at once: no fittable weight moves it (`Δbasis`
// zero), no evaluation term moves it (`Δterms` zero), and the decider does not
// separate them either (`Δpolicy` zero — the Danger Clock and the two combat
// corrections live outside `EvalTerms` and would otherwise slip through).
// Every blind pair is therefore also a violated one, which is the honest
// reading: a decision the evaluation cannot make.
//
// Blind pairs are held OUT of the contradiction scan for an arithmetic reason
// as well: the zero vector is its own negation, so N of them read as N² false
// disagreements (measured: 492 before the split, 53 after).
//
// A FIFTH answer is not the evaluation's at all: the TIMING pairs
// (`evalPairs.ts` header, issue #4764) — "pass" against a deferrable action,
// which the fit cannot order because the two reach the same board. They are
// listed in their own section, checked by the search (`verdicts:search`), and
// the contradiction count is printed both with and without them so the
// classification's effect on the corpus is read, not assumed.

import { DEFAULT_EVAL_WEIGHTS, type EvalWeights } from "../evalWeights";
import {
    EVAL_TERM_KEYS,
    FITTABLE_WEIGHT_KEYS,
    type FittableWeightKey,
} from "./features";
import { evalPairsOf, type EvalPair } from "./evalPairs";
import type { EvalPairsMemo } from "./evalPairsMemo";
import { verdictIdOf } from "./identity";
import { pairSplitRefusals } from "./heldOut";
import { minimalPairStandings } from "./minimalPair";
import type { Verdict, VerdictGap } from "./types";

/** How much of a gap counts as "ordered correctly". Strictly positive: a tie
 *  is not a correct ordering — it is exactly the shape where the pick falls to
 *  rollout noise (`/bot-change` phase 0, step 2). Exported so a caller reading
 *  RE-DERIVED pairs (real engine deltas, not the fit's own margin-scaled
 *  `FitPairOutcome`) can use the SAME bar `VerdictRow.ok` and `violated` use
 *  here — `fit.ts`'s `minimalPairFitOutcomes` is one such reader. */
export const SATISFIED_EPS = 1e-9;

/** One verdict's outcome. `ok` — every pair it yields is ordered correctly, so
 *  the evaluation alone would rank the judged move top. */
export type VerdictRow = {
    verdictId: string;
    kind: "right" | "forbidden";
    candidates: number;
    pairs: number;
    violated: number;
    /** Timing pairs the verdict yielded — never fitted, never in `pairs`. */
    timing: number;
    ok: boolean;
    error?: string;
};

export type Contradiction = { a: EvalPair; b: EvalPair };

/** Can the evaluation tell this pair's two candidates apart in ANY way it
 *  exposes? No fittable weight, no evaluation term, and not the decider's own
 *  number — see the header for why all three are needed. Exported for the
 *  readers that ask the same question of a second vector (the generated one,
 *  ADR 0186): "blind" must mean one thing. */
export function isBlindPair(pair: EvalPair): boolean {
    return (
        FITTABLE_WEIGHT_KEYS.every(
            (k) => Math.abs(pair.basis[k]) < BASIS_EPS
        ) &&
        EVAL_TERM_KEYS.every((k) => Math.abs(pair.terms[k]) < TERM_EPS) &&
        Math.abs(pair.delta) < TERM_EPS
    );
}

/** Below this, a margin-point difference is float noise rather than a
 *  position the evaluation actually scores differently. */
const TERM_EPS = 1e-6;

/** Below this, a basis component is noise from the derivative step rather
 *  than a unit the position holds (`features.ts` sizes that step so the noise
 *  stays orders of magnitude under it). */
const BASIS_EPS = 1e-6;

export type VerdictReport = {
    verdicts: number;
    rows: VerdictRow[];
    pairs: EvalPair[];
    satisfied: EvalPair[];
    violated: EvalPair[];
    contradictions: Contradiction[];
    /** TIMING pairs (issue #4764): "pass" against a deferrable action, in the
     *  window where the judgement is about WHEN. Never fitted — the search
     *  checks them (`verdicts:search`). */
    timing: EvalPair[];
    /** The contradictory-pair count had the timing pairs stayed in the fit —
     *  the BEFORE of the classification, beside `contradictions.length`. */
    contradictionsWithTiming: number;
    /** Pairs the evaluation cannot separate at all — same fittable basis, same
     *  term breakdown, same policy value. A missing evaluation term (ADR 0124
     *  §3) and the identical-feature-vector proof §5 asks for. Always a subset
     *  of `violated`. */
    blind: EvalPair[];
    /** Entries that yielded no verdict at all, carried through from the
     *  source so one report answers "what was in, and what was left out". */
    gaps: VerdictGap[];
    /** Verdicts whose position could not be rebuilt or whose candidates no
     *  longer enumerate. */
    errors: { verdictId: string; error: string }[];
    /** Conditional Verdicts without their Minimal Pair, and right-hand halves
     *  without their anchor (ADR 0148, `minimalPair.ts`): they yield NO Eval
     *  Pairs and no row — half an argument is never fitted — and are listed
     *  here so the corpus still says what it held. */
    incomplete: { verdictId: string; why: string }[];
};

/** Canonical key of a basis delta's DIRECTION, for anti-parallel matching.
 *
 *  Normalised to unit length first, because the unsatisfiable-together
 *  relation is about direction, not magnitude: `w · v ≥ δ` and
 *  `w · (−2v) ≥ δ` are exactly as irreconcilable as `v` against `−v`, and
 *  keying the raw vectors would report the first couple and miss the second.
 *
 *  Rounded to 1e-6 afterwards so the derivative's float noise cannot split two
 *  identical directions; the derivative uses a power-of-two step precisely so
 *  that noise stays orders of magnitude below this (`features.ts`; the
 *  measured floor on today's corpus is 1e-9…1e-4 for a zero component against
 *  7.5e-2 for the smallest real one). It is grid rounding rather than a
 *  tolerance, so two directions 7e-7 apart CAN straddle a boundary and fail to
 *  match — harmless at this corpus size, and the thing to replace with
 *  tolerance-based clustering when the corpus grows past hand-reading. */
export function basisDirectionKey(
    basis: Record<FittableWeightKey, number>,
    sign: 1 | -1
): string {
    let norm = 0;
    const kList = FITTABLE_WEIGHT_KEYS;
    for (let i = 0; i < kList.length; i++) {
        const k = kList[i];
        norm += basis[k] ** 2;
    }
    norm = Math.sqrt(norm) || 1;
    return FITTABLE_WEIGHT_KEYS.map((k) =>
        // `+ 0` normalises the negative zero `-1 * 0` produces, which would
        // otherwise stringify as "-0" and never match its own positive twin.
        (Math.round((sign * basis[k] * 1e6) / norm) / 1e6 + 0).toString()
    ).join("|");
}

function basisKey(pair: EvalPair, sign: 1 | -1): string {
    return basisDirectionKey(pair.basis, sign);
}

/** Every couple of pairs no weight vector can satisfy together: their basis
 *  directions are exact negatives, so `w · v ≥ δ` and `w · (−v) ≥ δ` are
 *  irreconcilable for every `w`. Indexed by the positive key — a pair
 *  contradicts another when its NEGATED key is already present — so each
 *  unordered couple is reported once.
 *
 *  BLIND pairs are held out: the zero vector is its own negation, so N of
 *  them read as N² false disagreements (measured: 492 before the split, 53
 *  after). Exported because the Weight Fit (issue #3401) reports the same
 *  relation over the pairs it was handed, and two copies of this scan would
 *  drift the first time the holdout rule changed. */
export function contradictoryCouples(
    pairs: readonly EvalPair[]
): Contradiction[] {
    const byKey = new Map<string, EvalPair[]>();
    const out: Contradiction[] = [];
    for (let i = 0; i < pairs.length; i++) {
        const pair = pairs[i];
        if (isBlindPair(pair)) continue;
        const opposite = byKey.get(basisKey(pair, -1));
        if (opposite)
            for (let j = 0; j < opposite.length; j++) {
                const a = opposite[j];
                out.push({ a, b: pair });
            }
        const key = basisKey(pair, 1);
        const bucket = byKey.get(key);
        if (bucket) bucket.push(pair);
        else byKey.set(key, [pair]);
    }
    return out;
}

/** Walk every verdict, build its pairs, and classify. `onRow` fires as each
 *  verdict completes so a long run can stream progress. */
export function collectVerdictReport(
    verdicts: readonly Verdict[],
    options: {
        weights?: EvalWeights;
        gaps?: VerdictGap[];
        onRow?: (row: VerdictRow) => void;
        /** `testPositionKeysOf(<the registry>)`: the held-out split's
         *  refusal of a pair needs the sides (ADR 0148 § Split). */
        testPositions: ReadonlySet<string>;
        /** Shared across the calls of one corpus consumer, so a verdict is
         *  rebuilt once and probed once per weight vector. */
        memo?: EvalPairsMemo;
    }
): VerdictReport {
    const weights = options.weights ?? DEFAULT_EVAL_WEIGHTS;
    const rows: VerdictRow[] = [];
    const pairs: EvalPair[] = [];
    const timing: EvalPair[] = [];
    const errors: VerdictReport["errors"] = [];
    const incomplete: VerdictReport["incomplete"] = [];

    // The Minimal Pair filter (ADR 0148), over the corpus as handed in. Only
    // a verdict read from the store is upcast: a registry one is code, and an
    // authored one says exactly what its author wrote.
    const ids = verdicts.map(verdictIdOf);
    const refusals = pairSplitRefusals(verdicts, options.testPositions);
    const standings = minimalPairStandings(
        verdicts.map((verdict, i) => ({
            verdictId: ids[i],
            judgement: verdict,
            stored: verdict.source === "store",
            splitRefusal: refusals.get(ids[i]),
        }))
    );

    for (let i = 0; i < verdicts.length; i++) {
        const verdict = verdicts[i];
        const standing = standings.get(ids[i]);
        if (standing?.kind === "incomplete") {
            incomplete.push({ verdictId: verdict.id, why: standing.why });
            continue;
        }
        const out = evalPairsOf(verdict, weights, options.memo);
        const violated = out.pairs.filter((p) => p.delta <= SATISFIED_EPS);
        const row: VerdictRow = {
            verdictId: verdict.id,
            kind: verdict.answer.kind,
            candidates: verdict.candidates.length,
            pairs: out.pairs.length,
            violated: violated.length,
            timing: out.timing.length,
            ok: out.error === undefined && violated.length === 0,
            ...(out.error ? { error: out.error } : {}),
        };
        if (out.error) errors.push({ verdictId: verdict.id, error: out.error });
        pairs.push(...out.pairs);
        timing.push(...out.timing);
        rows.push(row);
        options.onRow?.(row);
    }

    const satisfied = pairs.filter((p) => p.delta > SATISFIED_EPS);
    const violated = pairs.filter((p) => p.delta <= SATISFIED_EPS);

    const blind = pairs.filter(isBlindPair);
    const contradictions = contradictoryCouples(pairs);

    return {
        verdicts: verdicts.length,
        rows,
        pairs,
        satisfied,
        violated,
        contradictions,
        timing,
        contradictionsWithTiming: contradictoryCouples(pairs.concat(timing))
            .length,
        blind,
        gaps: options.gaps ?? [],
        errors,
        incomplete,
    };
}

function pct(n: number, d: number): string {
    return d === 0 ? "—" : `${((100 * n) / d).toFixed(1)}%`;
}

/** The term deltas that actually moved, biggest first — the actionable half of
 *  a violated pair. */
function termDeltaLine(pair: EvalPair): string {
    const moved = EVAL_TERM_KEYS.map((k) => [k, pair.terms[k]] as const)
        .filter(([, v]) => Math.abs(v) >= 0.5)
        .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    if (moved.length === 0) return "no term moved (identical positions)";
    return moved
        .map(([k, v]) => `${k} ${v >= 0 ? "+" : ""}${v.toFixed(1)}`)
        .join(", ");
}

/** One line per verdict, the shape a streaming runner prints. */
export function formatVerdictRow(row: VerdictRow): string {
    const state = row.error ? "ERR " : row.ok ? "ok  " : "FAIL";
    const tail = row.error
        ? `  ${row.error}`
        : `  ${row.pairs - row.violated}/${row.pairs} pairs`;
    return `[${row.kind.padEnd(9)}] ${state}${tail}  ${row.verdictId}`;
}

export function formatVerdictReport(
    report: VerdictReport,
    elapsedMs: number
): string {
    const out: string[] = [];
    const ok = report.rows.filter((r) => r.ok).length;
    out.push(
        `== Eval Pairs vs the current weights (issue #3400) — ${report.verdicts} verdicts, ${report.pairs.length} pairs, ${(elapsedMs / 1000).toFixed(1)}s`
    );
    out.push(
        `  verdicts fully ordered : ${ok}/${report.rows.length} (${pct(ok, report.rows.length)})`
    );
    out.push(
        `  pairs satisfied        : ${report.satisfied.length}/${report.pairs.length} (${pct(report.satisfied.length, report.pairs.length)})`
    );
    out.push(`  pairs violated         : ${report.violated.length}`);
    out.push(
        `  incomplete pairs       : ${report.incomplete.length} (Conditional Verdicts without their Minimal Pair — not fitted, ADR 0148)`
    );
    out.push(
        `  contradictory pairs    : ${report.contradictions.length} (${report.contradictionsWithTiming} with the timing pairs in the fit)`
    );
    out.push(
        `  timing pairs           : ${report.timing.length} (checked by the search, never fitted)`
    );
    out.push(
        `  blind pairs            : ${report.blind.length} (identical feature vectors — a missing term)`
    );
    out.push(`  verdicts in error      : ${report.errors.length}`);

    const byKind = (k: "right" | "forbidden") => {
        const rows = report.rows.filter((r) => r.kind === k);
        return `${rows.filter((r) => r.ok).length}/${rows.length}`;
    };
    out.push(
        `  by answer kind         : right ${byKind("right")}, forbidden ${byKind("forbidden")}`
    );

    out.push(
        `\n== verdicts the evaluation gets WRONG (${report.rows.filter((r) => !r.ok && !r.error).length})`
    );
    const rowList = report.rows;
    for (let i = 0; i < rowList.length; i++) {
        const row = rowList[i];
        if (row.ok || row.error) continue;
        out.push(`  ${row.verdictId}`);
        const pairList = report.violated;
        for (let j = 0; j < pairList.length; j++) {
            const pair = pairList[j];
            if (pair.verdictId !== row.verdictId) continue;
            out.push(
                `      want  ${pair.right.description}\n      over  ${pair.other.description}\n      Δ policy ${pair.delta.toFixed(1)} (fittable ${pair.fittableDelta.toFixed(1)})  |  ${termDeltaLine(pair)}`
            );
        }
    }

    if (report.contradictions.length > 0) {
        // One line per distinct VERDICT COUPLE: a position with several
        // equivalent candidates yields several pairs carrying the same
        // vector, and printing each would bury how many real disagreements
        // there are behind their multiplicity.
        const couples = new Map<
            string,
            { a: EvalPair; b: EvalPair; n: number }
        >();
        const entries = report.contradictions;
        for (let i = 0; i < entries.length; i++) {
            const { a, b } = entries[i];
            const key = [a.verdictId, b.verdictId].sort().join(" \u21c4 ");
            const seen = couples.get(key);
            if (seen) seen.n++;
            else couples.set(key, { a, b, n: 1 });
        }
        out.push(
            `\n== CONTRADICTORY verdicts (${couples.size} couples, ${report.contradictions.length} pairs) — identical feature vectors, opposite order`
        );
        couples.forEach(({ a, b, n }) => {
            out.push(
                `  ${a.verdictId}: ${a.right.description} > ${a.other.description}\n  ${b.verdictId}: ${b.right.description} > ${b.other.description}${n > 1 ? `\n      (and ${n - 1} further pair${n === 2 ? "" : "s"} with the same vector)` : ""}`
            );
        });
    }

    out.push(`\n${formatTimingSection(report)}`);

    if (report.blind.length > 0) {
        out.push(
            `\n== BLIND pairs (${report.blind.length}) — the evaluation cannot separate the two candidates at all`
        );
        const pairList2 = report.blind;
        for (let i = 0; i < pairList2.length; i++) {
            const pair = pairList2[i];
            out.push(
                `  ${pair.verdictId}\n      want  ${pair.right.description}\n      over  ${pair.other.description}`
            );
        }
    }

    // A conditional registry entry that lowers to no verdict (a `predicate`,
    // an unbuildable board…) owes its pair all the same (issue #4797).
    const conditionalGaps = report.gaps.filter(
        (g) => g.conditional !== undefined
    );
    const debt = report.incomplete.length + conditionalGaps.length;
    if (debt > 0) {
        out.push(
            `\n== INCOMPLETE pairs — debt (${debt}): kept as Test Positions, left out of the fit (ADR 0148)`
        );
        const rowList2 = report.incomplete;
        for (let i = 0; i < rowList2.length; i++) {
            const row = rowList2[i];
            out.push(`  ${row.verdictId}: ${row.why}`);
        }
        for (let i = 0; i < conditionalGaps.length; i++) {
            const g = conditionalGaps[i];
            out.push(
                `  registry:${g.label}: Conditional Test Position (${g.conditional!.kind}: ${g.conditional!.detail}) with no right-hand half, and no verdict of its own (${g.reason}) (ADR 0148)`
            );
        }
    }

    if (report.errors.length > 0) {
        out.push(`\n== verdicts in ERROR (${report.errors.length})`);
        const eList = report.errors;
        for (let i = 0; i < eList.length; i++) {
            const e = eList[i];
            out.push(`  ${e.verdictId}: ${e.error}`);
        }
    }

    if (report.gaps.length > 0) {
        const byReason = new Map<string, VerdictGap[]>();
        const gapList = report.gaps;
        for (let i = 0; i < gapList.length; i++) {
            const gap = gapList[i];
            const bucket = byReason.get(gap.reason);
            if (bucket) bucket.push(gap);
            else byReason.set(gap.reason, [gap]);
        }
        out.push(
            `\n== sources that yielded NO verdict (${report.gaps.length})`
        );
        byReason.forEach((gaps, reason) => {
            out.push(`  ${reason} (${gaps.length})`);
            for (let i = 0; i < gaps.length; i++) {
                const gap = gaps[i];
                out.push(`      [${gap.tier}] ${gap.label} — ${gap.detail}`);
            }
        });
    }
    return out.join("\n");
}

/** The timing section (issue #4764): every pair the lowering classified as a
 *  judgement about WHEN, one line per pair, so a verdict leaving the fit is
 *  always named, headed by the contradictory-pair count before and after the
 *  classification. Shared by the report and the promotion, so both print the
 *  same section. */
export function formatTimingSection(
    report: Pick<
        VerdictReport,
        "timing" | "contradictions" | "contradictionsWithTiming"
    >
): string {
    const out = [
        `== TIMING pairs (${report.timing.length}) — checked by the search, never fitted; contradictory pairs ${report.contradictionsWithTiming} → ${report.contradictions.length}`,
    ];
    const pairList = report.timing;
    for (let i = 0; i < pairList.length; i++) {
        const pair = pairList[i];
        out.push(
            `  ${pair.verdictId}\n      want  ${pair.right.description}\n      over  ${pair.other.description}`
        );
    }
    return out.join("\n");
}

/** The ordering a HUMAN reads off a report, as a comparable tuple. */
export type ReportScore = {
    verdictsOk: number;
    verdicts: number;
    satisfied: number;
    pairs: number;
    contradictions: number;
    blind: number;
};

/** Score a report on the ordering, NOT on the fit's loss.
 *
 *  `fitWeights` minimises a hinge with a MARGIN (`δ`, 100 by default), so it
 *  will happily flip a pair sitting just past zero in order to push a dozen
 *  others further past `δ`: a strictly lower loss that orders FEWER verdicts.
 *  Measured on the first whole-corpus refit (issue #3406, 174 verdicts / 492
 *  pairs): loss 2.4173 → 2.3293 while pairs satisfied went 328 → 326 and
 *  verdicts fully ordered 79 → 78. What a Verdict corpus is FOR is the
 *  ordering, so that is what an incumbent vector is defended on. */
export function scoreVerdictReport(report: VerdictReport): ReportScore {
    return {
        verdictsOk: report.rows.filter((r) => r.ok).length,
        verdicts: report.rows.length,
        satisfied: report.satisfied.length,
        pairs: report.pairs.length,
        contradictions: report.contradictions.length,
        blind: report.blind.length,
    };
}

/** Is `candidate` an improvement on `incumbent` over the SAME corpus?
 *
 *  Verdicts fully ordered leads, pairs satisfied breaks its tie — but a win on
 *  the first key still may not LOSE on the second: +1 verdict bought with a
 *  collapse in satisfied pairs is a regression wearing the headline number.
 *  A tie on both is not an improvement either; a vector nobody can show is
 *  better is churn, and every refit costs a blade run to re-prove.
 *
 *  Throws when the two scores do not share a corpus. The runner builds both
 *  from one `verdicts` array so the denominators are equal by construction,
 *  but this is exported from the barrel where that guarantee does not travel,
 *  and comparing two different corpora silently is the one way to get a
 *  confident wrong answer out of it. */
export function improvesOnIncumbent(
    candidate: ReportScore,
    incumbent: ReportScore
): boolean {
    if (
        candidate.verdicts !== incumbent.verdicts ||
        candidate.pairs !== incumbent.pairs
    ) {
        throw new Error(
            `two vectors scored on DIFFERENT corpora cannot be compared — ` +
                `candidate ${candidate.verdictsOk}/${candidate.verdicts} verdicts, ` +
                `${candidate.satisfied}/${candidate.pairs} pairs against ` +
                `incumbent ${incumbent.verdictsOk}/${incumbent.verdicts}, ` +
                `${incumbent.satisfied}/${incumbent.pairs}`
        );
    }
    if (candidate.verdictsOk !== incumbent.verdictsOk) {
        return (
            candidate.verdictsOk > incumbent.verdictsOk &&
            candidate.satisfied >= incumbent.satisfied
        );
    }
    return candidate.satisfied > incumbent.satisfied;
}

/** What the runner should tell a human to do with the block it just printed.
 *
 *  Three outcomes, and the middle one is the whole point: before issue #3406
 *  ANY difference from the committed vector printed the paste instruction,
 *  having compared the fit only against the hand-picked prior it linearises
 *  at — so a measured regression read as "STALE". */
export function pasteInstruction(upToDate: boolean, better: boolean): string {
    if (upToDate) return "== the committed DEFAULT_EVAL_WEIGHTS is up to date";
    if (better) {
        return (
            "== the committed DEFAULT_EVAL_WEIGHTS is STALE — paste the block above,\n" +
            "   then run `bun run test:blade`: the ordering is all this compares, and a\n" +
            "   `predicate` blade entry yields no verdict at all, so a vector can improve\n" +
            "   here and still red the must tier (issue #3406)."
        );
    }
    return (
        "== DO NOT PASTE — the fitted vector orders FEWER verdicts than the\n" +
        "   committed one on this very corpus. A lower fit loss with a worse\n" +
        "   ordering is the margin (δ) trading a satisfied pair for separation\n" +
        "   elsewhere; the corpus is asking for a missing TERM, not a refit.\n" +
        "   Fewer BLIND pairs alone does not buy the paste either — it names the\n" +
        "   missing term, it does not order a single verdict (issue #3406)."
    );
}

const SCORE_COLUMNS = [
    "verdicts ordered",
    "pairs satisfied",
    "contradictory",
    "blind",
] as const;

/** The one table that answers "should this vector land?" — every row scored on
 *  the SAME corpus, so the columns are comparable by construction. */
export function formatScoreComparison(
    rows: { label: string; score: ReportScore }[],
    /** Which side of the held-out split the scores are computed on
     *  (issue #5070); omitted = the whole corpus. */
    scope = "the same corpus"
): string {
    if (rows.length === 0) return "== no vector scored";
    const cells = rows.map(({ label, score }) => [
        label,
        `${score.verdictsOk}/${score.verdicts} (${pct(score.verdictsOk, score.verdicts)})`,
        `${score.satisfied}/${score.pairs} (${pct(score.satisfied, score.pairs)})`,
        String(score.contradictions),
        String(score.blind),
    ]);
    const header = ["vector", ...SCORE_COLUMNS];
    // Widths from the header AND every value, so a longer label or a corpus
    // past 999 verdicts widens the column instead of shunting the next one
    // right (`padEnd` never truncates).
    const width = header.map((h, i) =>
        Math.max(h.length, ...cells.map((row) => row[i].length))
    );
    const line = (row: readonly string[]) =>
        `  ${row
            .map((cell, i) => cell.padEnd(width[i]))
            .join("   ")
            .trimEnd()}`;
    return [
        `== ${scope}, ${rows.length} vectors — ordering, not loss (issue #3406)`,
        line(header),
    ]
        .concat(cells.map(line))
        .join("\n");
}
