// An exam Verdict as a language model is asked it (the Judge instrument,
// `bun run verdicts:judge`, ADR 0187): the position rebuilt, the board
// rendered for the deciding seat (`judgeBoard.ts`), and the Verdict's own
// candidates labelled and graded.
//
// The candidates are the RECORDED ones, resolved on the rebuilt position by
// `resolveVerdictMoves` and graded by `agreesWithVerdict` — exactly as
// `searchVerdict` grades the Brain, so a model's agreement and the Brain's
// are read against the same answer. Interchangeable twins are shown once, as
// the Bot's own candidate set collapses them; a pick of a collapsed group is
// graded as its first member, the rule `searchVerdict` matches a search pick
// by. Two candidates whose text is still identical carry what tells them
// apart.

import { describeMove } from "../../describeMove";
import type { Move } from "../../moves";
import { moveKey } from "../../search";
import { seatPlayerId } from "../blade/matcher";
import { makeInterchangeableKeyer } from "../interchangeable";
import { verdictDecisionClass } from "./coverage";
import { resolveVerdictMoves } from "./evalPairs";
import { agreesWithVerdict, isIndifferent } from "./grade";
import { renderJudgeBoard } from "./judgeBoard";
import type {
    JudgeCandidate,
    JudgePosition,
    JudgePositionError,
} from "./judgePosition";
import { buildVerdictState } from "./position";
import type { Verdict } from "./types";

/** The shown candidates of `moves`: twins collapsed, labels made distinct. */
export function judgeCandidatesOf(
    verdict: Pick<Verdict, "answer" | "reading" | "candidates">,
    moves: readonly Move[],
    labelOf: (move: Move) => string,
    collapse: (move: Move) => string
): JudgeCandidate[] {
    const groups = new Map<string, number[]>();
    for (let i = 0; i < moves.length; i++) {
        const key = collapse(moves[i]);
        const group = groups.get(key);
        if (group) group.push(i);
        else groups.set(key, [i]);
    }
    const shown = [...groups.values()].map((indexes) => ({
        label: labelOf(moves[indexes[0]]),
        verdictIndexes: indexes,
        agrees: agreesWithVerdict(verdict, indexes[0]),
    }));
    // Identical text would make the choice unreadable: tell them apart by the
    // recorded description, then by the move's own key.
    const count = (label: string) =>
        shown.filter((c) => c.label === label).length;
    const first = shown.map((c) => c.label);
    for (let i = 0; i < shown.length; i++) {
        if (count(first[i]) < 2) continue;
        const recorded = verdict.candidates[shown[i].verdictIndexes[0]];
        if (recorded && recorded.description !== first[i]) {
            shown[i].label = `${first[i]} (${recorded.description})`;
        }
    }
    const second = shown.map((c) => c.label);
    for (let i = 0; i < shown.length; i++) {
        if (second.filter((l) => l === second[i]).length < 2) continue;
        shown[i].label =
            `${second[i]} [${moveKey(moves[shown[i].verdictIndexes[0]])}]`;
    }
    return shown;
}

/** `verdict` rendered for the model, or why it cannot be. */
export function judgePositionOf(
    verdict: Verdict
): JudgePosition | JudgePositionError {
    const decisionClass = verdictDecisionClass(verdict) ?? "unclassified";
    try {
        const state = buildVerdictState(verdict);
        const seatId = seatPlayerId(state, verdict.seat);
        const resolved = resolveVerdictMoves(verdict, state, seatId);
        if ("error" in resolved) {
            return { verdictId: verdict.id, error: resolved.error };
        }
        const deckKnowledge = (verdict.deckKnowledge ?? []).map((k) => ({
            playerId: seatPlayerId(state, k.seat),
            cards: k.cards,
        }));
        return {
            verdictId: verdict.id,
            decisionClass,
            indifferent: isIndifferent(verdict),
            board: renderJudgeBoard(state, seatId, deckKnowledge),
            candidates: judgeCandidatesOf(
                verdict,
                resolved.moves,
                (move) => describeMove(move, state),
                makeInterchangeableKeyer(state)
            ),
        };
    } catch (error) {
        return {
            verdictId: verdict.id,
            error: error instanceof Error ? error.message : String(error),
        };
    }
}
