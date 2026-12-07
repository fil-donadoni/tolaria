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
// by.
//
// The labels are the READER's (`readerLabel.ts`, issue #11967): modes in
// words, seats by role ("you" / "the opponent"), and two candidates that
// still read the same told apart by what differs at the table — never by a
// move key or JSON. What nothing visible tells apart is shown once.

import type { Move } from "../../moves";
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
import {
    readerMoveDetails,
    readerMoveLabel,
    withSeatsNamedForReader,
} from "./readerLabel";
import type { Verdict } from "./types";

/** The shown candidates of `moves`: twins collapsed, labels made distinct.
 *  `detailsOf` lists a move's human-visible facts (`readerMoveDetails`):
 *  same-reading candidates show the ones they do not share, and candidates
 *  that read the same even then are one candidate to a reader. */
export function judgeCandidatesOf(
    verdict: Pick<Verdict, "answer" | "reading">,
    moves: readonly Move[],
    labelOf: (move: Move) => string,
    collapse: (move: Move) => string,
    detailsOf: (move: Move) => readonly string[]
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
    }));
    // Identical text would make the choice unreadable: name what differs.
    const sameText = new Map<string, number[]>();
    shown.forEach((c, i) => {
        sameText.set(c.label, (sameText.get(c.label) ?? []).concat(i));
    });
    sameText.forEach((members) => {
        if (members.length < 2) return;
        const details = members.map((i) =>
            detailsOf(moves[shown[i].verdictIndexes[0]])
        );
        members.forEach((i, k) => {
            const own = details[k].filter(
                (d) => !details.every((other) => other.includes(d))
            );
            if (own.length > 0) {
                shown[i].label = `${shown[i].label} (${own.join("; ")})`;
            }
        });
    });
    // Still the same text: nothing a reader can see tells them apart.
    const merged = new Map<string, number[]>();
    shown.forEach((c) => {
        merged.set(
            c.label,
            (merged.get(c.label) ?? []).concat(c.verdictIndexes)
        );
    });
    return [...merged.entries()].map(([label, verdictIndexes]) => ({
        label,
        verdictIndexes,
        agrees: agreesWithVerdict(verdict, verdictIndexes[0]),
    }));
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
        // The seats as the reader knows them, never the harness's names.
        const reader = withSeatsNamedForReader(state, seatId);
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
                (move) => readerMoveLabel(move, reader),
                makeInterchangeableKeyer(state),
                (move) => readerMoveDetails(move, reader)
            ),
        };
    } catch (error) {
        return {
            verdictId: verdict.id,
            error: error instanceof Error ? error.message : String(error),
        };
    }
}
