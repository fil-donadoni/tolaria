// The wire shape of ONE exam position put to a language model — the file the
// Judge instrument's engine half writes and its model half reads
// (`bun run verdicts:judge`, issue #11332, ADR 0187).
//
// The instrument is split in two because of where each half may run. Building
// a Verdict's position needs the engine and the blade builder, which only a
// blade `*.spec.ts` may import (a `scripts/` entry that does drags `lib.dom`
// into the scripts type-check program). Asking the model needs a child
// process and no engine at all. The halves meet at a JSON file of these rows,
// so this module imports nothing: both sides can read it.

/** The version of the text the model reads: the system prompt, the board
 *  rendering and the answer schema together. Bump it whenever any of them
 *  changes, so two agreement numbers read under different prompts are never
 *  compared as one. Recorded on every answer. */
export const JUDGE_PROMPT_VERSION = "judge-2";

/** One candidate as the model is shown it. Interchangeable twins (the Bot's
 *  own candidate set collapses them) are shown ONCE, so one shown candidate
 *  may stand for several of the Verdict's candidates. */
export type JudgeCandidate = {
    /** The text shown after the candidate's number. */
    label: string;
    /** The Verdict's candidate indexes this one stands for; the first is the
     *  one a pick of it is graded as (the rule `searchVerdict` matches a
     *  search pick to a candidate by). */
    verdictIndexes: number[];
    /** Whether picking it agrees with the player (`agreesWithVerdict` on the
     *  first index): an allowed candidate or an accepted alternative. */
    agrees: boolean;
};

/** One exam Verdict, rendered. */
export type JudgePosition = {
    verdictId: string;
    /** The Decision Class it teaches (`verdictDecisionClass`), or
     *  `"unclassified"`. */
    decisionClass: string;
    /** Graded Indifferent: carries no weight, so it is never put to the model
     *  and every tally leaves it out, as `searchVerdict` does. */
    indifferent: boolean;
    /** The board as the deciding seat sees it, then the Oracle text of every
     *  card named and the decklists the seat is granted. */
    board: string;
    candidates: JudgeCandidate[];
};

/** A Verdict whose position could not be built or whose candidates no longer
 *  resolve: reported, never put to the model, never counted. */
export type JudgePositionError = { verdictId: string; error: string };

/** The engine half's whole output. */
export type JudgePositionsFile = {
    promptVersion: string;
    /** `git rev-parse HEAD` of the checkout the positions were built at. */
    builtAt: string;
    positions: JudgePosition[];
    errors: JudgePositionError[];
};
