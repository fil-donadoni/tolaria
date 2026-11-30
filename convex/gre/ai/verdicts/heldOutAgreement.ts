// Held-out agreement (issue #3982, PRD #3980, ADR 0138, ADR 0148): how often
// the Bot answers as the player did, measured ONLY on the Verdicts the Weight
// Fit never read (`heldOut.ts`). Two measures, one shape:
//
//   - EVAL agreement: the share of held-out Eval Pairs the Evaluation orders as
//     the player did, printed beside the promotion report. Timing pairs (the
//     fit cannot order them, `evalPairs.ts`) and incomplete units (half a
//     Minimal Pair, never an argument, `report.ts`) are not agreement evidence:
//     they are excluded and counted on their own line.
//   - PICK agreement: `searchVerdict` over the held-out Verdicts (`searchAgreement.ts`
//     uses `heldOutVerdicts` below — a side filter, not a second runner).
//
// Both are aggregate + per Decision Class, each with its `n`, and flagged
// `indicative, not a claim` under `INDICATIVE_BELOW`: a share over fewer
// samples than that is a reading, not evidence of strength. A measurement
// only — it gates nothing in v1 (ADR 0143).
//
// Pure: reads a `VerdictReport` and a corpus, no engine of its own.

import { verdictDecisionClass } from "./coverage";
import { isAcceptedAlternative, isIndifferent } from "./grade";
import { burnedOf, pairSplitRefusals, verdictSidesOf } from "./heldOut";
import { verdictIdOf } from "./identity";
import { SATISFIED_EPS, type VerdictReport } from "./report";
import type { Verdict } from "./types";

/** Under this many samples a share is "indicative, not a claim". */
export const INDICATIVE_BELOW = 100;

/** The Verdicts of `verdicts` on the held-out side of the split — the ONLY
 *  ones a held-out measure may read. A Verdict whose side is unknown (a
 *  Minimal Pair half without its anchor) is not on it. */
export function heldOutVerdicts(
    verdicts: readonly Verdict[],
    testPositions: ReadonlySet<string>
): Verdict[] {
    const sideOf = verdictSidesOf(verdicts, testPositions);
    // A Minimal Pair half the split refuses sits beside a board already judged
    // on the fit side (`pairSplitRefusals`): it is no held-out evidence.
    const refused = pairSplitRefusals(verdicts, testPositions);
    return verdicts.filter(
        (v) => sideOf.get(v.id) === "held-out" && !refused.has(verdictIdOf(v))
    );
}

/** The burned count (`burnedOf`) beside the held-out `n` it reduced, and
 *  that `n` split by what holds each Verdict out. */
export type BurnedCount = {
    burned: number;
    /** Held-out Verdicts that remain (`heldOutVerdicts`):
     *  `byHash + byRule`. */
    heldOutN: number;
    /** Held out by their scenario's bucket alone (`heldOutBucketOf`). */
    byHash: number;
    /** Held out by rule: the lock names them on the exam side
     *  (`VerdictLock.examIds`, ADR 0186 Decision 7) — whatever they hash to. */
    byRule: number;
    /** Held-out Verdicts that replaced a conceded one
     *  (`VerdictLock.corrections`, PRD issue #11330 story 6). */
    corrected: number;
    /** The newest of their corrections (ISO 8601), `null` with none: a
     *  number read before it is not comparable with one read after. */
    lastCorrectedAt: string | null;
};

/** `burnedOf` and the held-out `n` it reduced — printed beside every
 *  agreement number (issue #3983), with the hash and rule sides' sizes. */
export function burnedCountOf(
    verdicts: readonly Verdict[],
    testPositions: ReadonlySet<string>
): BurnedCount {
    const heldOut = heldOutVerdicts(verdicts, testPositions);
    const byRule = heldOut.filter((v) => v.heldOutByRule === true).length;
    const correctedAt = heldOut
        .map((v) => v.correction?.correctedAt)
        .filter((at): at is string => at !== undefined)
        .sort();
    return {
        burned: burnedOf(verdicts, testPositions).length,
        heldOutN: heldOut.length,
        byHash: heldOut.length - byRule,
        byRule,
        corrected: correctedAt.length,
        lastCorrectedAt:
            correctedAt.length === 0
                ? null
                : correctedAt[correctedAt.length - 1],
    };
}

/** The `burned`, `exam` and `corrected` lines of an agreement block. */
export function formatBurned({
    burned,
    heldOutN,
    byHash,
    byRule,
    corrected,
    lastCorrectedAt,
}: BurnedCount): string {
    return [
        `  burned             : ${burned} held-out positions admitted to the registry anyway (held-out n = ${heldOutN} remaining)`,
        `  exam               : n = ${heldOutN} (hash side ${byHash}, rule side ${byRule})`,
        `  corrected          : ${formatCorrected(corrected, lastCorrectedAt)}`,
    ].join("\n");
}

/** How many exam Verdicts were corrected, and when the last one was — never
 *  compare a number read before that date with one read after it. */
export function formatCorrected(
    corrected: number,
    lastCorrectedAt: string | null
): string {
    if (corrected === 0 || lastCorrectedAt === null) {
        return "0 verdicts corrected";
    }
    return `${corrected} verdicts corrected, last on ${lastCorrectedAt.slice(0, 10)} — compare no number across that date`;
}

/** One tally: how many of `n` agreed. */
export type AgreementTally = { agreed: number; n: number };

export type HeldOutEvalAgreement = {
    aggregate: AgreementTally;
    /** Per Decision Class (`verdictDecisionClass`, `"unclassified"` when none),
     *  keyed in sorted order. */
    byClass: Record<string, AgreementTally>;
    /** Held-out timing pairs — excluded, they reach the same board either way. */
    excludedTiming: number;
    /** Held-out (or side-unknown) incomplete units — excluded, never an
     *  argument on their own. */
    excludedIncomplete: number;
    /** Held-out positions admitted to the registry anyway (issue #3983). */
    burned: BurnedCount;
    /** Held-out Verdicts graded Indifferent (`grade.ts`) — excluded: they
     *  carry no weight, so none of their pairs is counted. */
    excludedIndifferent: number;
};

/**
 * The held-out Eval Pairs of `report`, tallied: a pair agrees when the
 * Evaluation orders the judged candidate strictly above the other
 * (`SATISFIED_EPS`, the bar `VerdictRow.ok` uses — a tie is not agreement),
 * or when the other is an alternative the Verdict's Preferred grade accepts
 * (`grade.ts`): playing it is agreement whichever way the pair is ordered. An
 * Indifferent Verdict's pairs are left out and the Verdict counted.
 * `report` must be the report of `verdicts`.
 */
export function heldOutEvalAgreement(
    report: Pick<VerdictReport, "pairs" | "timing" | "incomplete">,
    verdicts: readonly Verdict[],
    testPositions: ReadonlySet<string>
): HeldOutEvalAgreement {
    const sideOf = verdictSidesOf(verdicts, testPositions);
    const classOf = new Map(
        verdicts.map((v) => [v.id, verdictDecisionClass(v) ?? "unclassified"])
    );
    const isHeldOut = (verdictId: string) =>
        sideOf.get(verdictId) === "held-out";
    const byId = new Map(verdicts.map((v) => [v.id, v]));
    const indifferent = new Set(
        verdicts.filter((v) => isIndifferent(v)).map((v) => v.id)
    );

    const aggregate: AgreementTally = { agreed: 0, n: 0 };
    const byClass = new Map<string, AgreementTally>();
    const pairList = report.pairs;
    for (let i = 0; i < pairList.length; i++) {
        const pair = pairList[i];
        if (!isHeldOut(pair.verdictId) || indifferent.has(pair.verdictId)) {
            continue;
        }
        const cls = classOf.get(pair.verdictId) ?? "unclassified";
        const tally = byClass.get(cls) ?? { agreed: 0, n: 0 };
        const verdict = byId.get(pair.verdictId);
        const accepted =
            verdict !== undefined &&
            isAcceptedAlternative(verdict, pair.otherIndex);
        const agreed = accepted || pair.delta > SATISFIED_EPS ? 1 : 0;
        tally.agreed += agreed;
        tally.n++;
        aggregate.agreed += agreed;
        aggregate.n++;
        byClass.set(cls, tally);
    }
    return {
        aggregate,
        byClass: Object.fromEntries(
            [...byClass.entries()].sort(([a], [b]) => (a < b ? -1 : 1))
        ),
        excludedTiming: report.timing.filter(
            (p) => isHeldOut(p.verdictId) && !indifferent.has(p.verdictId)
        ).length,
        // An incomplete unit's side may be unknown (its anchor is missing):
        // it is not fit-side evidence either way, so only a fit-side one is
        // left out of this count.
        excludedIncomplete: report.incomplete.filter(
            (u) => sideOf.get(u.verdictId) !== "fit"
        ).length,
        burned: burnedCountOf(verdicts, testPositions),
        excludedIndifferent: [...indifferent].filter(isHeldOut).length,
    };
}

/** `agreed/n (x.x%)`, with the `indicative` flag under `INDICATIVE_BELOW`. */
export function formatAgreementTally(tally: AgreementTally): string {
    if (tally.n === 0) return "— (n = 0, indicative, not a claim)";
    const share = `${tally.agreed}/${tally.n} (${((100 * tally.agreed) / tally.n).toFixed(1)}%)`;
    return tally.n < INDICATIVE_BELOW
        ? `${share}  n = ${tally.n}, indicative, not a claim`
        : `${share}  n = ${tally.n}`;
}

/** The held-out section of the Verdict report, printed by `verdicts:promote`. */
export function formatHeldOutEvalAgreement(
    agreement: HeldOutEvalAgreement
): string {
    const out = [
        "== held-out eval agreement (issue #3982) — pairs the Evaluation orders as the player did, held-out side only",
        formatBurned(agreement.burned),
        `  all                : ${formatAgreementTally(agreement.aggregate)}`,
        `  excluded           : ${agreement.excludedTiming} timing pairs, ${agreement.excludedIncomplete} incomplete units (not agreement evidence)`,
        `  indifferent        : ${agreement.excludedIndifferent} verdicts graded Indifferent (no weight, outside the count)`,
        "  by Decision Class",
    ];
    const entries2 = Object.entries(agreement.byClass);
    for (let i = 0; i < entries2.length; i++) {
        const [cls, tally] = entries2[i];
        out.push(`    ${cls.padEnd(16)} : ${formatAgreementTally(tally)}`);
    }
    return out.join("\n");
}
