// Synthetic Verdicts (ADR 0187 Decision 5, issue #11346): a language model's
// judgement of a position taken from a game, lowered to a Playbook entry of
// the `synthetic` source kind.
//
// THREE REFUSALS, each a test:
//
//   - THE EXAM SIDE. A position from a game on the exam side of the split
//     (`playbookSideOfGame`) is never judged and never an entry: the exam is
//     what the Playbook has never seen (ADR 0187 Decision 8). The generator
//     skips such a game unless asked to play it for the exam (issue #13801);
//     this module refuses again, so a positions file written by hand or for
//     the exam cannot leak one. `examVerdictOf` is the exam's own door, for
//     the owner's ruling.
//   - THE CLASS. A Synthetic Verdict exists only in a Decision Class the
//     Judge gate's rule admitted. The class is the JUDGEMENT's — the class of
//     the move the model picked (`verdictDecisionClass`), as an exam
//     Verdict's is the class of the player's move — so it is known only after
//     the answer, and a pick outside the admitted set is refused here.
//     A HOLE (ADR 0187 Amendment IV, issue #12086) is the one exception: a
//     run aimed at a move kind the store held no entry of names that kind
//     (`holeKinds`), and an answer whose every right move is of a hole kind
//     is admitted outside the classes. Its entry carries the kind
//     (`synthetic.holeKind`); the owner reads a sample of each hole round by
//     hand, which stands in for the gate's measurement.
//   - NO PREFERENCE. What `playbookEntryOf` refuses (every candidate right,
//     none right) stays refused.
//
// WHAT THE MODEL SAW. The position is the deciding seat's view: the
// opponent's hand is a count (the generator masks it before lowering), the
// libraries are counts, and both decklists are granted, as the Brain's
// search is granted them in play (`DIFFICULTY_KNOWS_OPPONENT`).
//
// AN OPENING HAND. A dealt hand of a named deck is a mulligan
// question (`./mulligan`): no game, no Move to resolve. It is rendered here
// (`syntheticJudgePositionOf`): the seat's board as any position's, headed by
// the window — play or draw, the mulligans taken, what is decided — and its
// candidates in words (Keep, Mulligan, Bottom …), one per candidate.
//
// PROVENANCE. Every entry carries `synthetic`: model, effort, prompt version
// and the texts read (name + content hash), with the model's reasoning and
// Factors. The service stores a field it does not know with the rest of the
// entry (`docs/guides/playbook-repo.md` § The service's question).

import { seatPlayerId } from "../blade/matcher";
import { verdictDecisionClass } from "../verdicts/coverage";
import { verdictIdOf } from "../verdicts/identity";
import { renderJudgeBoard } from "../verdicts/judgeBoard";
import type {
    JudgePosition,
    JudgePositionError,
} from "../verdicts/judgePosition";
import { judgePositionOf } from "../verdicts/judgePositions";
import { buildVerdictState } from "../verdicts/position";
import type { Verdict } from "../verdicts/types";
import { moveKindOfKey } from "./contract";
import { playbookEntryOf, type PlaybookRefusal } from "./entry";
import { isMulliganQuestion, mulliganSpotOf } from "./mulligan";
import {
    describeMulliganCandidate,
    mulliganCandidates,
    type MulliganSpot,
} from "./mulliganCandidates";
import { playbookSideOfGame } from "./split";
import {
    syntheticSourceOf,
    type SyntheticAnswer,
    type SyntheticPosition,
    type SyntheticProvenance,
} from "./syntheticTypes";
import type { PlaybookEntry } from "./types";

export { syntheticSourceOf } from "./syntheticTypes";
export type {
    SyntheticAnswer,
    SyntheticGameSource,
    SyntheticPosition,
    SyntheticProvenance,
    SyntheticTextRead,
} from "./syntheticTypes";

/** A Playbook entry of the `synthetic` kind, with its provenance. */
export type SyntheticPlaybookEntry = PlaybookEntry & {
    synthetic: SyntheticProvenance;
};

/** Throws unless `gameId` is on the Playbook side of the split. */
export function assertPlaybookSideGame(gameId: string): void {
    if (playbookSideOfGame(gameId) !== "playbook") {
        throw new Error(
            `game ${gameId} is on the exam side: no position of it is ever judged (ADR 0187 Decision 8)`
        );
    }
}

/** The position as a Verdict whose right moves are `answer.verdictIndexes`.
 *  Refuses a position of an exam-side game. */
export function syntheticVerdictOf(
    position: SyntheticPosition,
    answer: Pick<SyntheticAnswer, "verdictIndexes">,
    createdAt: string
): Verdict {
    assertPlaybookSideGame(position.gameId);
    return verdictOfPosition(position, answer, createdAt, "synthetic");
}

/** The owner's ruling on an exam-side position as a Verdict (issue #13801):
 *  the other half of the split, so a position the Playbook may hold is
 *  refused. */
export function examVerdictOf(
    position: SyntheticPosition,
    answer: Pick<SyntheticAnswer, "verdictIndexes">,
    createdAt: string
): Verdict {
    if (playbookSideOfGame(position.gameId) !== "exam") {
        throw new Error(
            `game ${position.gameId} is on the playbook side: the exam never takes a position of it (ADR 0187 Decision 8)`
        );
    }
    return verdictOfPosition(position, answer, createdAt, "owner");
}

function verdictOfPosition(
    position: SyntheticPosition,
    answer: Pick<SyntheticAnswer, "verdictIndexes">,
    createdAt: string,
    author: string
): Verdict {
    const judgement = {
        spec: position.spec,
        seat: "me" as const,
        ...(position.deckKnowledge.length
            ? { deckKnowledge: position.deckKnowledge }
            : {}),
        candidates: position.candidates,
        answer: {
            kind: "right" as const,
            rightIndexes: [...answer.verdictIndexes].sort((a, b) => a - b),
        },
    };
    return {
        id: verdictIdOf(judgement),
        ...judgement,
        botPickIndex: position.botPickIndex,
        author,
        createdAt,
        source: "authored",
        origin: { gameId: position.gameId, seq: position.seq },
    };
}

/** The line heading an opening hand's board: play or draw (CR 103.1), the
 *  mulligans taken and what is decided now (CR 103.5, the London mulligan). */
export function mulliganWindowLine(spot: MulliganSpot): string {
    const side = spot.onThePlay
        ? "You are on the play (you take the first turn)."
        : "You are on the draw (the opponent takes the first turn).";
    const taken = spot.mulligansTaken;
    if (spot.bottomCount <= 0 && taken > 0) {
        return `Before the game: a new hand of ${spot.hand.length} cards. ${side} You have taken ${taken} mulligan${taken === 1 ? "" : "s"}. Keep this hand and put ${taken} ${taken === 1 ? "card" : "cards"} from it on the bottom of your library, or mulligan again: shuffle it into your library, draw seven new cards, and put ${taken + 1} of them on the bottom of your library.`;
    }
    if (spot.bottomCount <= 0) {
        return `Before the game: your opening hand of ${spot.hand.length} cards. ${side} You have taken no mulligan. Keep this hand, or mulligan: shuffle it into your library, draw seven new cards, and put one of them on the bottom of your library.`;
    }
    const cards = spot.bottomCount === 1 ? "card" : "cards";
    return `Before the game: you have taken ${spot.bottomCount} mulligan${spot.bottomCount === 1 ? "" : "s"} and kept this hand of ${spot.hand.length} cards. ${side} Put ${spot.bottomCount} ${cards} from your hand on the bottom of your library; you play with the other ${spot.hand.length - spot.bottomCount}.`;
}

/** An opening hand rendered for the model: the board headed by the window,
 *  one candidate per mulligan candidate, labelled in words. */
function mulliganJudgePositionOf(
    verdict: Verdict,
    spot: MulliganSpot
): JudgePosition {
    const state = buildVerdictState(verdict);
    const seatId = seatPlayerId(state, verdict.seat);
    const deckKnowledge = (verdict.deckKnowledge ?? []).map((k) => ({
        playerId: seatPlayerId(state, k.seat),
        cards: k.cards,
    }));
    const lines = renderJudgeBoard(state, seatId, deckKnowledge).split("\n");
    // The first line names a turn and a step: no turn has begun yet.
    lines[0] = mulliganWindowLine(spot);
    const right =
        verdict.answer.kind === "right" ? verdict.answer.rightIndexes : [];
    return {
        verdictId: verdict.id,
        decisionClass: verdictDecisionClass(verdict) ?? "unclassified",
        indifferent: false,
        board: lines.join("\n"),
        candidates: mulliganCandidates(spot).map((candidate, i) => ({
            label: describeMulliganCandidate(candidate),
            verdictIndexes: [i],
            agrees: right.includes(i),
        })),
    };
}

/** `verdict` rendered for the model: an opening hand by its own window
 *  (issue #12023), any other position as the Judge instrument renders it. */
export function syntheticJudgePositionOf(
    verdict: Verdict
): JudgePosition | JudgePositionError {
    const keys = verdict.candidates.map((c) => c.key);
    if (!isMulliganQuestion(keys)) return judgePositionOf(verdict);
    const spot = mulliganSpotOf(verdict, keys);
    if (!spot) {
        return {
            verdictId: verdict.id,
            error: "mulligan candidates that are not this hand's",
        };
    }
    try {
        return mulliganJudgePositionOf(verdict, spot);
    } catch (error) {
        return {
            verdictId: verdict.id,
            error: error instanceof Error ? error.message : String(error),
        };
    }
}

/** The hole kind every right move of `verdict` is of, or `undefined` when
 *  they span none, or more than one, of `holeKinds`. */
function holeKindOfAnswer(
    verdict: Verdict,
    holeKinds: ReadonlySet<string> | undefined
): string | undefined {
    if (!holeKinds || holeKinds.size === 0) return undefined;
    if (verdict.answer.kind !== "right") return undefined;
    const kinds = new Set(
        verdict.answer.rightIndexes.map((i) =>
            moveKindOfKey(verdict.candidates[i]?.key ?? "")
        )
    );
    if (kinds.size !== 1) return undefined;
    const [kind] = [...kinds];
    return kind !== null && holeKinds.has(kind) ? kind : undefined;
}

/** `position` judged by `answer` as a Playbook entry, or why it is none. */
export function syntheticEntryOf(
    position: SyntheticPosition,
    answer: SyntheticAnswer,
    options: {
        admittedClasses: ReadonlySet<string>;
        /** The move kinds a hole round aims at (ADR 0187 Amendment IV). */
        holeKinds?: ReadonlySet<string>;
        catalogueVersion: string;
        createdAt: string;
    }
): { entry: SyntheticPlaybookEntry } | PlaybookRefusal {
    if (playbookSideOfGame(position.gameId) !== "playbook") {
        return {
            verdictId: position.positionId,
            refused: `game ${position.gameId} is on the exam side`,
        };
    }
    if (answer.verdictIndexes.length === 0) {
        return { verdictId: position.positionId, refused: "no answer" };
    }
    const verdict = syntheticVerdictOf(position, answer, options.createdAt);
    const decisionClass = verdictDecisionClass(verdict) ?? "unclassified";
    const holeKind = options.admittedClasses.has(decisionClass)
        ? undefined
        : holeKindOfAnswer(verdict, options.holeKinds);
    if (!options.admittedClasses.has(decisionClass) && !holeKind) {
        return {
            verdictId: verdict.id,
            refused: `Decision Class ${decisionClass} is not admitted`,
        };
    }
    const out = playbookEntryOf(verdict, {
        source: syntheticSourceOf(answer),
        catalogueVersion: options.catalogueVersion,
    });
    if (!("entry" in out)) return out;
    return {
        entry: {
            ...out.entry,
            synthetic: {
                model: answer.model,
                effort: answer.effort,
                promptVersion: answer.promptVersion,
                textsRead: answer.textsRead,
                reasoning: answer.reasoning,
                factors: answer.factors,
                gameSource: position.gameSource,
                pool: position.pool,
                deck: position.deck,
                plan: position.plan,
                botAgrees: answer.verdictIndexes.includes(
                    position.botPickIndex
                ),
                ...(holeKind ? { holeKind } : {}),
            },
        },
    };
}
