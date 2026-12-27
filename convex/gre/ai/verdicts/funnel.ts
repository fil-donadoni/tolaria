// The Verdict Proposal funnel, counted (ADR 0129 §8): how many of the
// decisions a human seat owed would survive each filter a proposal has to pass.
//
// FOUR STAGES, each a subset of the one before:
//
//   1. decision    — the seat owed an input and answered it;
//   2. distinct    — at least two candidates whose 1-ply SETTLED states
//                    differ. Read on the settled board (ADR 0129 §3), not on
//                    the move: two copies of a land, two ways to pay one
//                    cost, two orders that reach one board are ONE candidate;
//   3. disagree    — the evaluation's own 1-ply preference is worth more than
//                    the move the player made;
//   4. aboveMargin — by more than `FUNNEL_MARGIN`, the fit's own separation:
//                    a violated constraint, not a tie (ADR 0129 §4).
//
// THE PROBE IS THE FIT'S. Each candidate is settled by `candidateSettledState`
// — the very function the Eval Pairs read their features from — and ordered
// by `policyValueOfSettled`, the number the 1-ply greedy policy and the fit's
// `w · x` both stand on. No search, no rollout: a game-end pass over a few
// dozen decisions.
//
// A SETTLED STATE'S IDENTITY is its per-term evaluation for both seats plus
// its policy value — the readable face of the feature vector. Reading the full
// basis (`featuresOfSettled`, one policy value per fittable weight) would
// multiply the cost by the weight count to separate states the evaluation
// already scores identically on every term.
//
// COUNTS, NOT RECORDS. Nothing here keeps a position, a move or a value past
// the call: a decision becomes four booleans and a class.

import type { Move } from "../../moves";
import type { GameState } from "../../state";
import { evaluateBreakdown, type EvalTerms } from "../../evaluate";
import { moveKey, policyValueOfSettled } from "../../search";
import { DEFAULT_EVAL_WEIGHTS, type EvalWeights } from "../evalWeights";
import { makeInterchangeableKeyer } from "../interchangeable";
import { candidateMoves } from "./candidates";
import { candidateSettledState } from "./evalPairs";
import { FIT_MARGIN } from "./fit";
import {
    DECISION_CLASSES,
    decisionClassOfMove,
    type DecisionClass,
} from "./coverage";

/** How far the 1-ply preference must beat the played move to be a violation
 *  rather than a tie: the Weight Fit's own margin `δ`. A proposal below it
 *  asks the player to rule on a difference the fit would never act on. */
export const FUNNEL_MARGIN = FIT_MARGIN;

/** Two settled values closer than this are one value — float noise between
 *  two probes of the same board, never a preference. */
const SETTLED_EPSILON = 1e-6;

/** The prefix of the one console line a measured game prints — what
 *  {@link parseFunnelLines} reads back. */
export const VERDICT_FUNNEL_LINE = "[verdict-funnel]";

/** One decision, through the funnel. */
export type DecisionFunnel = {
    decisionClass: DecisionClass;
    /** Candidates the deciders see (`candidateMoves`). */
    candidates: number;
    /** Of those, distinct settled states — the player's move counted too. */
    settledCandidates: number;
    distinct: boolean;
    disagrees: boolean;
    aboveMargin: boolean;
};

type Probe = { key: string; value: number };

function round(x: number): number {
    return Math.round(x / SETTLED_EPSILON) * SETTLED_EPSILON;
}

function termsKey(terms: EvalTerms): string {
    return (Object.keys(terms) as (keyof EvalTerms)[])
        .sort()
        .map((k) => round(terms[k]))
        .join(",");
}

function probe(
    position: GameState,
    seatId: string,
    move: Move,
    weights: EvalWeights
): Probe {
    const settled = candidateSettledState(position, seatId, move, weights);
    const value = policyValueOfSettled(settled, seatId, weights);
    const breakdown = evaluateBreakdown(settled, seatId, weights);
    return {
        key: `${termsKey(breakdown.self)}|${termsKey(breakdown.opp)}|${round(value)}`,
        value,
    };
}

/** `humanMove`, made by `seatId` on `position`, through the four stages. */
export function funnelOfDecision(
    position: GameState,
    seatId: string,
    humanMove: Move,
    weights: EvalWeights = DEFAULT_EVAL_WEIGHTS
): DecisionFunnel {
    const moves = candidateMoves(position, seatId);
    const collapse = makeInterchangeableKeyer(position);
    const humanKey = moveKey(humanMove);
    const humanCopy = collapse(humanMove);
    const probes = moves.map((m) => probe(position, seatId, m, weights));
    const offered = moves.findIndex(
        (m) => moveKey(m) === humanKey || collapse(m) === humanCopy
    );
    // A move the candidate set pruned (a dominated no-op the player chose
    // anyway) is still the move made: probe it as it is.
    const human =
        offered >= 0
            ? probes[offered]
            : probe(position, seatId, humanMove, weights);
    const settledCandidates = new Set([...probes.map((p) => p.key), human.key])
        .size;
    const best = Math.max(human.value, ...probes.map((p) => p.value));
    const gap = best - human.value;
    const distinct = settledCandidates >= 2;
    const disagrees = distinct && gap > SETTLED_EPSILON;
    return {
        decisionClass: decisionClassOfMove(humanMove),
        candidates: moves.length,
        settledCandidates,
        distinct,
        disagrees,
        aboveMargin: disagrees && gap > FUNNEL_MARGIN,
    };
}

/** The four stage counts of one group of decisions. */
export type FunnelCounts = {
    decisions: number;
    distinct: number;
    disagree: number;
    aboveMargin: number;
};

const STAGES: readonly (keyof FunnelCounts)[] = [
    "decisions",
    "distinct",
    "disagree",
    "aboveMargin",
];

/** One game's funnel, by Decision Class. */
export type GameFunnel = {
    /** A label the measurer gives the game (its format, its deck). */
    label?: string;
    /** Decisions no legal move realised — owed, but never classed. */
    unidentified: number;
    /** Identified decisions whose probe threw — classed by no stage. */
    unprobed?: number;
    byClass: Partial<Record<DecisionClass, FunnelCounts>>;
};

function zero(): FunnelCounts {
    return { decisions: 0, distinct: 0, disagree: 0, aboveMargin: 0 };
}

/** Fold a game's decisions into its per-class counts. */
export function tallyFunnel(
    decisions: readonly DecisionFunnel[],
    unidentified: number,
    label?: string,
    unprobed = 0
): GameFunnel {
    const byClass: Partial<Record<DecisionClass, FunnelCounts>> = {};
    for (let i = 0; i < decisions.length; i++) {
        const d = decisions[i];
        const row = (byClass[d.decisionClass] ??= zero());
        row.decisions++;
        if (d.distinct) row.distinct++;
        if (d.disagrees) row.disagree++;
        if (d.aboveMargin) row.aboveMargin++;
    }
    return {
        ...(label === undefined ? {} : { label }),
        unidentified,
        ...(unprobed === 0 ? {} : { unprobed }),
        byClass,
    };
}

/** A game's counts over every class. */
export function gameTotals(game: GameFunnel): FunnelCounts {
    const total = zero();
    Object.values(game.byClass).forEach((row) => {
        STAGES.forEach((stage) => (total[stage] += row[stage]));
    });
    return total;
}

/** The median of a non-empty sample — the mean of the middle two when even. */
export function median(values: readonly number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1
        ? sorted[mid]
        : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** The report's two tables: the per-class funnel summed over `games`, and
 *  each game's totals with the per-game median of every stage. */
export function formatFunnelReport(games: readonly GameFunnel[]): string {
    if (games.length === 0) return "No games measured.\n";
    const lines: string[] = [];
    lines.push(
        "| Decision Class | decisions | distinct | disagree | above margin |",
        "| --- | ---: | ---: | ---: | ---: |"
    );
    const sum = zero();
    DECISION_CLASSES.forEach((cls) => {
        const row = zero();
        games.forEach((game) => {
            const r = game.byClass[cls];
            if (r) STAGES.forEach((stage) => (row[stage] += r[stage]));
        });
        if (row.decisions === 0) return;
        STAGES.forEach((stage) => (sum[stage] += row[stage]));
        lines.push(`| ${cls} | ${STAGES.map((s) => row[s]).join(" | ")} |`);
    });
    lines.push(`| **all** | ${STAGES.map((s) => sum[s]).join(" | ")} |`);
    const unidentified = games.reduce((n, g) => n + g.unidentified, 0);
    const unprobed = games.reduce((n, g) => n + (g.unprobed ?? 0), 0);
    lines.push(
        "",
        `Unidentified decisions (owed, no legal move realises them): ${unidentified}.`,
        `Unprobed decisions (identified, the settle threw): ${unprobed}.`,
        "",
        "| Game | decisions | distinct | disagree | above margin |",
        "| --- | ---: | ---: | ---: | ---: |"
    );
    const totals = games.map(gameTotals);
    games.forEach((game, i) => {
        const name = game.label ?? `game ${i + 1}`;
        lines.push(
            `| ${name} | ${STAGES.map((s) => totals[i][s]).join(" | ")} |`
        );
    });
    lines.push(
        `| **median** | ${STAGES.map((s) => median(totals.map((t) => t[s]))).join(" | ")} |`
    );
    return `${lines.join("\n")}\n`;
}

/** Every game line in `text` (a pasted console log), in order. A line that
 *  carries the prefix but no readable counts throws, naming it: a game
 *  silently dropped would shift the median. */
export function parseFunnelLines(text: string): GameFunnel[] {
    const games: GameFunnel[] = [];
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
        const at = lines[i].indexOf(`${VERDICT_FUNNEL_LINE} {`);
        if (at < 0) continue;
        const json = lines[i].slice(at + VERDICT_FUNNEL_LINE.length + 1).trim();
        let game: unknown;
        try {
            game = JSON.parse(json);
        } catch {
            throw new Error(`line ${i + 1}: not a funnel record`);
        }
        const g = game as GameFunnel;
        if (
            typeof g !== "object" ||
            g === null ||
            typeof g.unidentified !== "number" ||
            typeof g.byClass !== "object" ||
            g.byClass === null
        ) {
            throw new Error(`line ${i + 1}: not a funnel record`);
        }
        games.push(g);
    }
    return games;
}
