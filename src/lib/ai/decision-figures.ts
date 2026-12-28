// The figures of a bot decision, named (issue #15005).
//
// The decision box used to print the search's numbers as glyphs
// (`v201 r0.08 h0.39 s0.24`, `L160 H155.126`). This file is what it prints
// instead: every reward on one 0–100 scale, visits as a share of the search,
// and the evaluation terms as rows with a name and the difference from the
// move that was played.
//
// Pure and client-only (ADR 0074): it reads a trace the search already built.

import type { CandidateTrace, EvalTerms } from "@convex/gre";
import type { SearchStopReason } from "@convex/gre/ai/decisionTelemetry";
import { EVAL_TERM_LABELS, EVAL_TERM_ORDER } from "./eval-term-labels";

/** Why the search stopped looking, exhaustive by type. */
export const STOP_SENTENCES: Record<SearchStopReason, string> = {
    iterations: "it used its whole budget",
    time: "the clock ran out",
    settled: "the leader could no longer be overtaken",
};

/** What a rating is the sum of (`CandidateTrace.scoreParts`), largest share
 *  first. The first two are ONE evaluation of the board read at two moments:
 *  a simulated line stops at the Bot's next main phase, never at the end of
 *  the game. */
export const RATING_PARTS = [
    {
        key: "playouts",
        name: "Next turn",
        meaning: "the board a turn later, after simulated replies",
        fill: "bg-accent",
    },
    {
        key: "position",
        name: "Right away",
        meaning: "the board as soon as the move resolves",
        fill: "bg-text-disabled",
    },
    {
        key: "playbook",
        name: "Playbook",
        meaning: "the push to its own move",
        fill: "bg-signal-pending",
    },
] as const satisfies readonly {
    key: keyof NonNullable<CandidateTrace["scoreParts"]>;
    name: string;
    meaning: string;
    fill: string;
}[];

/** A search reward in [0, 1] on the box's 0–100 scale. */
export function ratingOf(reward: number): number {
    return Math.round(reward * 100);
}

/** The share of the search `cand` received among `candidates`, 0–100. */
export function searchShareOf(
    cand: CandidateTrace,
    candidates: readonly CandidateTrace[]
): number {
    const total = candidates.reduce((n, c) => n + c.visits, 0);
    return total === 0 ? 0 : Math.round((cand.visits / total) * 100);
}

/** One evaluation term of a position, for both players. */
export type TermFigure = {
    key: keyof EvalTerms;
    /** The term's name without its explanation. */
    name: string;
    /** The whole name, explanation included. */
    hint: string;
    self: number;
    opp: number;
    /** The value less the played move's; 0 for the played move itself. */
    selfDelta: number;
    oppDelta: number;
};

/** Points to one decimal: the evaluation's third decimal is float noise. */
function points(n: number): number {
    return Math.round(n * 10) / 10;
}

/** The terms of `cand` that are worth a row: not zero, or not what they are
 *  after `played`. With no `played` to compare with, every delta is 0. */
export function termFigures(
    cand: CandidateTrace,
    played?: CandidateTrace
): TermFigure[] {
    const base = played?.eval ?? cand.eval;
    return EVAL_TERM_ORDER.map((key) => {
        const hint = EVAL_TERM_LABELS[key].name;
        return {
            key,
            name: hint.split(" (")[0],
            hint,
            self: points(cand.eval.self[key]),
            opp: points(cand.eval.opp[key]),
            selfDelta: points(cand.eval.self[key] - base.self[key]),
            oppDelta: points(cand.eval.opp[key] - base.opp[key]),
        };
    }).filter((f) => f.self || f.opp || f.selfDelta || f.oppDelta);
}

/** A difference with its sign: `+89`, `−12.5`; empty for none. */
export function formatDelta(delta: number): string {
    if (delta === 0) return "";
    return delta > 0 ? `+${delta}` : `−${Math.abs(delta)}`;
}
