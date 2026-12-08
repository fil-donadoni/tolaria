// The Playbook question, computed where the search will run (ADR 0187
// Decision 3, issue #11341): the Brain Worker answers a `playbook-question`
// message with the request the page sends to the server, and the candidates'
// move keys the reply is checked against (`./remote`).
//
// THE SAME CANDIDATES AS THE SEARCH. They come from `playbookRootCandidates`,
// the one function the search enumerates its root with, on the same root (the
// same projection, seat, knowledge and decision history the consult will
// carry) — so the answer's indexes are the search's, and the keys prove it.
//
// NOTHING when there is nothing to ask: a seat the Bot controls this turn (CR
// 723.5, answered without a search), not the Bot's decision, a forced move.
//
// NEVER THROWS: a question that cannot be computed is no question, and the
// consult goes on without the Playbook.

import type { PublicGameState } from "../../../gameProjections";
import type { DeckKnowledgeBySeat } from "../../deckKnowledge";
import { actedSeatFor } from "../../expectedInput";
import { moveKey, playbookRootCandidates } from "../../search";
import type { RepetitionHistory } from "../repetition";
import { projectedToGameState } from "../stateAdapter";
import { playbookRequestOf, type PlaybookRequest } from "./contract";
import {
    DEFAULT_PLAYBOOK_NEIGHBOURS,
    playbookQuestionKinds,
    playbookQuestionVectors,
} from "./inMemory";

/** The page asks the Worker for the question of a consult it is about to
 *  post: the same inputs that consult will carry. */
export type BrainPlaybookQuestion = {
    kind: "playbook-question";
    id: number;
    state: PublicGameState;
    botId: string;
    deckKnowledge?: DeckKnowledgeBySeat;
    repetition?: RepetitionHistory;
};

/** The question: the request for the server, and the candidates' move keys
 *  in request order. */
export type PlaybookQuestionAsked = {
    request: PlaybookRequest;
    keys: string[];
};

/** The Worker's reply: the question, or `null` when there is none to ask. */
export type BrainPlaybookQuestionReply = {
    kind: "playbook-question";
    id: number;
    question: PlaybookQuestionAsked | null;
};

export function isBrainPlaybookQuestion(
    message: unknown
): message is BrainPlaybookQuestion {
    return (
        typeof message === "object" &&
        message !== null &&
        (message as { kind?: unknown }).kind === "playbook-question" &&
        "state" in message
    );
}

export function isBrainPlaybookQuestionReply(
    message: unknown
): message is BrainPlaybookQuestionReply {
    return (
        typeof message === "object" &&
        message !== null &&
        (message as { kind?: unknown }).kind === "playbook-question" &&
        "question" in message
    );
}

/** The question a consult with these inputs would ask, or `null`. */
export function playbookQuestionOf(
    message: Omit<BrainPlaybookQuestion, "kind" | "id">,
    k: number = DEFAULT_PLAYBOOK_NEIGHBOURS
): PlaybookQuestionAsked | null {
    const { state, botId, deckKnowledge, repetition } = message;
    try {
        const root = projectedToGameState(state, deckKnowledge, botId);
        // As `handleBrainRequest`: a seat the Bot controls is answered
        // without a search, so nothing is asked for it.
        const acted = actedSeatFor(root, botId);
        if (acted !== null && acted !== botId) return null;
        const real = playbookRootCandidates(
            root,
            botId,
            deckKnowledge,
            repetition
        );
        if (!real) return null;
        const vectors = playbookQuestionVectors({
            state: real.state,
            seatId: botId,
            moves: real.moves,
            deckKnowledge,
        });
        return {
            request: playbookRequestOf(
                vectors.position,
                vectors.candidates,
                k,
                playbookQuestionKinds({ moves: real.moves })
            ),
            keys: real.moves.map(moveKey),
        };
    } catch {
        return null;
    }
}

/** The Worker's answer to a question message. */
export function handlePlaybookQuestion(
    message: BrainPlaybookQuestion
): BrainPlaybookQuestionReply {
    return {
        kind: "playbook-question",
        id: message.id,
        question: playbookQuestionOf(message),
    };
}
