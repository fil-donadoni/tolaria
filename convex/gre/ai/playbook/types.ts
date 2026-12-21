// The Playbook entry as DATA (ADR 0187; `GLOSSARY.md` § Playbook): a judged
// position kept with the move that is right there, in the shape of a Verdict,
// plus the numbers the Playbook service searches by.
//
// WHAT CROSSES THE BOUNDARY. The service knows no Magic: it reads the
// Generated Vector of the position and of the position after each candidate
// move, as sparse `[column name, count]` rows sorted by name, zeros omitted.
// Column NAMES, never indexes — a new Mechanics Registry row renumbers the
// columns of a build, and a stored index would then count the wrong thing.
//
// WHAT IS DURABLE. The position (`position`, the Verdict's own Scenario Spec,
// setup, seat and deck knowledge) and the candidates are the entry; the
// vectors are DERIVED from them under one catalogue version and recomputed
// when the columns change (`rebuildEntryVectors`).

import type { ScenarioSpec } from "../../../debugScenarioSpec";
import type { BladeSeat, BladeSetupStep, MoveMatcher } from "../blade/types";
import type { DecisionClass } from "../verdicts/coverage";
import type { JudgePosition } from "../verdicts/judgePosition";
import type { Verdict, VerdictCandidate } from "../verdicts/types";
import type { PlaybookSource } from "./source";

/** The entry layout this module writes. A reader refuses any other. */
export const PLAYBOOK_ENTRY_SCHEMA = 1;

/** A Generated Vector as `[column name, count]` rows, sorted by name, no
 *  zero count (`sortedNamedEntries`). */
export type NamedVector = [string, number][];

// The source kinds live in the leaf `./source`, re-exported here.
export {
    PLAYBOOK_SOURCE_KINDS,
    type PlaybookSource,
    type PlaybookSourceKind,
} from "./source";

/** The game a decision was taken in, when it is known. */
export type PlaybookGame = { gameId: string; seq?: number };

/** The position half of a Verdict — what the vectors are computed from. */
export type PlaybookPosition = Pick<
    Verdict,
    "spec" | "setup" | "seat" | "deckKnowledge"
>;

/** The Generated Vectors of one entry, computed under `catalogueVersion`. */
export type PlaybookVectors = {
    /** The position, read for the deciding seat. */
    position: NamedVector;
    /** The position after each candidate, in `candidates` order. */
    candidates: NamedVector[];
};

/** One Playbook entry. */
export type PlaybookEntry = {
    schema: typeof PLAYBOOK_ENTRY_SCHEMA;
    /** `pb1-<sha256>` over the judgement, the source and the game
     *  (`playbookEntryIdOf`) — never over the vectors, which are derived. */
    id: string;
    /** The Verdict id of the judgement this entry holds. */
    verdictId: string;
    position: PlaybookPosition;
    /** The candidates as the Verdict recorded them. */
    candidates: VerdictCandidate[];
    /** The candidates playing which agrees with the judgement — the right
     *  ones, every one not forbidden, plus a Preferred grade's accepted
     *  alternatives — ascending, never empty and never all of them. */
    rightIndexes: number[];
    /** The Decision Class the judgement teaches (`verdictDecisionClass`). */
    decisionClass: DecisionClass | "mixed" | "unclassified";
    source: PlaybookSource;
    /** `null` for a decision no game names (a quiz, a hand-written one). */
    game: PlaybookGame | null;
    /** The catalogue the vectors were computed under
     *  (`data/catalogue/source-hash.json`). */
    catalogueVersion: string;
    vectors: PlaybookVectors;
};

// ── Parallel Scenarios (issue #13803, PRD issue #13792) ─────────────────────
//
// A Rule of Engagement is the rule behind a `must` or Must-not blade entry,
// stated in words that name no card; a Parallel Scenario is a position
// written from it with other cards and another board. Both are written
// outside Tolaria (a language model, the owner) and handed to
// `bun run playbook:parallel` as a rule file of this shape.

/** One Parallel Scenario as written: a Scenario Spec, the deciding seat
 *  (`me` when absent) and the expected move, in the blade expectation's own
 *  vocabulary — the moves that are right, or the Must-not moves. */
export type ParallelScenario = {
    /** Names the scenario in the report; its index (1-based) when absent. */
    id?: string;
    spec: ScenarioSpec;
    setup?: BladeSetupStep[];
    bot?: BladeSeat;
    deckKnowledge?: { seat: BladeSeat; cards: string[] }[];
    expect: { moves: MoveMatcher[] } | { mustNot: MoveMatcher[] };
};

/** A rule file: the `must` or Must-not entry it was written from (its blade
 *  label), the Rule of Engagement, and the Parallel Scenarios written from
 *  it. */
export type RuleOfEngagementFile = {
    origin: string;
    rule: string;
    scenarios: ParallelScenario[];
};

/** Why a Parallel Scenario is not admitted. `unknown-origin`: the rule names
 *  no `must` entry with a `moves` or `mustNot` expectation. `unbuildable`:
 *  the position does not build, the seat owes no decision there, or the
 *  expectation matches no candidate — it does not lower. `forced`: one
 *  candidate, or every candidate right — no preference to teach. `original`:
 *  the position is a `must` entry's own (or a variant of one), which never
 *  enters the fit. `duplicate`: the rule file already holds this judgement.
 *  `judge-contradicted`: the judge picked a move the expectation does not
 *  accept. `judge-unanswered`: the judge gave no answer. */
export const PARALLEL_REFUSAL_REASONS = [
    "unknown-origin",
    "unbuildable",
    "forced",
    "original",
    "duplicate",
    "judge-contradicted",
    "judge-unanswered",
] as const;

export type ParallelRefusalReason = (typeof PARALLEL_REFUSAL_REASONS)[number];

/** One Parallel Scenario refused, and why. */
export type ParallelRefusal = {
    origin: string;
    scenarioId: string;
    reason: ParallelRefusalReason;
    detail: string;
};

/** The source of a Parallel Scenario judged by `model` at `effort` under
 *  the judge's prompt version: one source per way of judging. */
export function parallelSourceOf(judge: {
    model: string;
    effort: string;
    promptVersion: string;
}): PlaybookSource {
    return {
        id: `parallel:${judge.model}:${judge.effort}:${judge.promptVersion}`,
        kind: "parallel",
    };
}

/** The judge's answer an admitted Parallel Scenario carries. */
export type ParallelJudgement = {
    model: string;
    effort: string;
    promptVersion: string;
    reasoning: string;
    factors: string[];
};

/** What every Parallel Scenario entry carries: the entry it was written
 *  from (its registry Verdict id, `registry:<label>`), the rule, its id in
 *  the rule file, and — once admitted — the judge's answer. */
export type ParallelProvenance = {
    origin: string;
    rule: string;
    scenarioId: string;
    judge?: ParallelJudgement;
};

/** A Playbook entry of the `parallel` source kind. */
export type ParallelPlaybookEntry = PlaybookEntry & {
    parallel: ParallelProvenance;
};

/** A Parallel Scenario built and lowered, waiting for the judge: its entry
 *  (no judgement yet) and the position as the judge is shown it. */
export type ParallelCandidate = {
    scenarioId: string;
    entry: ParallelPlaybookEntry;
    position: JudgePosition;
};

/** The engine half's output (`parallelCandidatesOf`): what goes to the
 *  judge, and what was refused before it. */
export type ParallelBuild = {
    candidates: ParallelCandidate[];
    refusals: ParallelRefusal[];
};
