/**
 * Known failures (ADR 0070 §2, issue #13714): the blade entries and Lines the
 * Bot gets wrong TODAY, each with the issue that owns the fix.
 *
 * There is one tier. An entry is admitted because its answer is the only one,
 * so a Bot that misses it is a fact to record here, never a reason to weaken
 * the entry. Every blade run holds each row to its claim: a listed entry must
 * FAIL, and the day it passes its test is red until the row is deleted. An
 * entry that is not listed must pass.
 *
 * Deliberately free of the registry and of `./types`: `scripts/` reads this
 * list, and importing either pulls `convex/game.ts` and with it `lib.dom` into
 * the `scripts` tsconfig project. That every row names a real entry is the
 * integrity suite's check (`blade.shard-0.spec.ts`).
 */

/** One entry the Bot gets wrong today: its exact label, and its issue. */
export type KnownFailure = { label: string; issue: number };

export const KNOWN_FAILURES: readonly KnownFailure[] = [
    {
        label: "line: Amulet Titan in one turn — transmute Tolaria West for Summoner's Pact, Pact for Primeval Titan, fetch Hanweir Battlements and Gruul Turf, haste, attack, fetch again",
        issue: 15112,
    },
    {
        label: "line: Tron over two turns — Expedition Map for Urza's Tower now, Sylvan Scrying for Urza's Mine next turn",
        issue: 15112,
    },
    {
        label: "line: Tron, the Tower destroyed between the turns — Sylvan Scrying re-reads the library for the last Urza's Tower",
        issue: 15112,
    },
];

/** Whether `label` is on the list. */
export function isKnownFailure(
    label: string,
    rows: readonly KnownFailure[] = KNOWN_FAILURES
): boolean {
    return rows.some((r) => r.label === label);
}

/**
 * What is wrong with a blade run's verdict on `label`; empty when nothing is.
 *
 * `experiment` is a run under a search variant or a Playbook. The list claims
 * what the production search does, so there a listed entry is not judged: its
 * pass is the experiment's result, never a stale row.
 */
export function bladeVerdictProblem(
    label: string,
    result: { ok: boolean; failureMessage: string },
    options: { rows?: readonly KnownFailure[]; experiment?: boolean } = {}
): string {
    const row = (options.rows ?? KNOWN_FAILURES).find((r) => r.label === label);
    if (row === undefined)
        return result.ok ? "" : result.failureMessage || "failed";
    if (options.experiment || !result.ok) return "";
    return `the Bot now passes this known failure: delete its row "${label}" (issue #${row.issue}) from convex/gre/ai/blade/knownFailures.ts`;
}

/** What is wrong with the list itself: a row whose label is not among
 *  `labels`, a label listed twice, a row with no issue. */
export function knownFailureProblems(
    labels: readonly string[],
    rows: readonly KnownFailure[] = KNOWN_FAILURES
): string[] {
    const known = new Set(labels);
    const seen = new Set<string>();
    const out: string[] = [];
    for (let i = 0; i < rows.length; i++) {
        const { label, issue } = rows[i];
        if (!known.has(label))
            out.push(`known failure "${label}" names no blade entry`);
        if (seen.has(label))
            out.push(`known failure "${label}" is listed twice`);
        seen.add(label);
        if (!Number.isInteger(issue) || issue <= 0)
            out.push(`known failure "${label}" names no issue`);
    }
    return out;
}
