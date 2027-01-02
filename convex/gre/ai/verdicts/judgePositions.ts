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
import { withCountedLibraries } from "../playbook/rebuiltLibrary";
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
    readerMoveSight,
    withSeatsNamedForReader,
} from "./readerLabel";
import type { Verdict } from "./types";

/** A doomed-source float: a standalone mana-ability activation with no
 *  decision cost (`ai/doomedManaFloat.ts`). */
function isManaFloat(move: Move): boolean {
    return (
        move.kind === "activate-mana-ability" && move.abilityId === undefined
    );
}

/** The indexes of `moves` the Judge is shown. CR 601.2g: mana abilities are
 *  activated while a cost is paid, so floating a doomed source's mana and
 *  spending it is the payment of the spender, not a decision of its own — a
 *  float competing with what its mana pays for would grade the same play as a
 *  disagreement. Every float is left out, unless the Verdict's answer or an
 *  accepted alternative names one: then the float IS the decision taught. The
 *  Bot's own move set is untouched; this is the reader's list only. */
function judgeShownIndexes(
    verdict: Pick<Verdict, "answer" | "reading">,
    moves: readonly Move[]
): number[] {
    const { answer } = verdict;
    const named = new Set([
        ...(answer.kind === "right"
            ? answer.rightIndexes
            : answer.forbiddenIndexes),
        ...(verdict.reading?.acceptedIndexes ?? []),
    ]);
    const floatNamed = [...named].some(
        (i) => moves[i] !== undefined && isManaFloat(moves[i])
    );
    const out: number[] = [];
    for (let i = 0; i < moves.length; i++) {
        if (floatNamed || !isManaFloat(moves[i])) out.push(i);
    }
    return out;
}

/** The shown candidates of `moves`: doomed-source floats left out
 *  (`judgeShownIndexes`), twins collapsed, labels made distinct.
 *  `sightOf` is what a reader can see of a move (`readerMoveSight`: its
 *  label with every permanent named by its board line, never its id), and
 *  `detailsOf` its human-visible facts (`readerMoveDetails`). Candidates that
 *  look the same show the facts they do not share; candidates that look the
 *  same even then — the same move with one of two identical-looking copies —
 *  are one candidate, shown with the first one's label. */
export function judgeCandidatesOf(
    verdict: Pick<Verdict, "answer" | "reading">,
    moves: readonly Move[],
    labelOf: (move: Move) => string,
    collapse: (move: Move) => string,
    detailsOf: (move: Move) => readonly string[],
    sightOf: (move: Move) => string
): JudgeCandidate[] {
    const shownMoves = judgeShownIndexes(verdict, moves);
    const groups = new Map<string, number[]>();
    for (let s = 0; s < shownMoves.length; s++) {
        const i = shownMoves[s];
        const key = collapse(moves[i]);
        const group = groups.get(key);
        if (group) group.push(i);
        else groups.set(key, [i]);
    }
    const shown = [...groups.values()].map((indexes) => ({
        label: labelOf(moves[indexes[0]]),
        sight: sightOf(moves[indexes[0]]),
        verdictIndexes: indexes,
    }));
    // The same sight would make the choice unreadable: name what differs.
    // (The same label implies the same sight, so this covers both.)
    const sameSight = new Map<string, number[]>();
    shown.forEach((c, i) => {
        sameSight.set(c.sight, (sameSight.get(c.sight) ?? []).concat(i));
    });
    sameSight.forEach((members) => {
        if (members.length < 2) return;
        const details = members.map((i) =>
            detailsOf(moves[shown[i].verdictIndexes[0]])
        );
        members.forEach((i, k) => {
            const own = details[k].filter(
                (d) => !details.every((other) => other.includes(d))
            );
            if (own.length > 0) {
                const told = ` (${own.join("; ")})`;
                shown[i].label += told;
                shown[i].sight += told;
            }
        });
    });
    // Still the same sight: nothing a reader can see tells them apart.
    const merged = new Map<
        string,
        { label: string; verdictIndexes: number[] }
    >();
    shown.forEach((c) => {
        const into = merged.get(c.sight);
        if (into) into.verdictIndexes.push(...c.verdictIndexes);
        else {
            merged.set(c.sight, {
                label: c.label,
                verdictIndexes: c.verdictIndexes.slice(),
            });
        }
    });
    return [...merged.values()].map(({ label, verdictIndexes }) => ({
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
            // The moves are resolved on the position as built; only the text
            // reads the libraries at the size they had in play.
            board: renderJudgeBoard(
                withCountedLibraries(state, verdict, deckKnowledge),
                seatId,
                deckKnowledge
            ),
            candidates: judgeCandidatesOf(
                verdict,
                resolved.moves,
                (move) => readerMoveLabel(move, reader),
                makeInterchangeableKeyer(state),
                (move) => readerMoveDetails(move, reader),
                (move) => readerMoveSight(move, reader, seatId)
            ),
        };
    } catch (error) {
        return {
            verdictId: verdict.id,
            error: error instanceof Error ? error.message : String(error),
        };
    }
}
