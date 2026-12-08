// The in-memory Playbook (ADR 0187 Decision 2): a Playbook that answers from a
// given set of entries through the contract's exact reference answer
// (`playbookReferenceAnswer`). The tests' source, and the reference a remote
// Playbook's answer must equal on the same entries.
//
// THE QUESTION'S VECTORS are read the way an entry's are (`entry.ts`): the
// Generated Vector of the position, and of each candidate's settled 1-ply
// probe (`candidateSettledState`), for the deciding seat, with the deck
// knowledge the search holds — so an entry built from a position and a
// question asked at that position read one board the same way.
//
// Reaches the engine (it probes each candidate): kept out of `./consult`, which
// the Brain Worker imports.

import { generatedVector } from "../generatedVector/generate";
import { sortedNamedEntries } from "../generatedVector/vector";
import { candidateSettledState } from "../verdicts/evalPairs";
import {
    calibratedProposalOfAnswer,
    type PlaybookCalibration,
} from "./calibration";
import { playbookReferenceAnswer, playbookRequestOf } from "./contract";
import type { Playbook, PlaybookQuestion } from "./consult";
import type { PlaybookEntry, PlaybookVectors } from "./types";

/** How many nearest entries an in-memory Playbook reads, unless told. */
export const DEFAULT_PLAYBOOK_NEIGHBOURS = 5;

/** The Generated Vectors of a question: its position and the position after
 *  each of its moves, in order. */
export function playbookQuestionVectors(
    question: PlaybookQuestion
): PlaybookVectors {
    const { state, seatId, deckKnowledge } = question;
    const read = (board: typeof state) =>
        sortedNamedEntries(
            generatedVector(board, seatId, undefined, deckKnowledge)
        );
    return {
        position: read(state),
        candidates: question.moves.map((move) =>
            read(candidateSettledState(state, seatId, move))
        ),
    };
}

/** A Playbook answering from `entries`, reading the `k` nearest. Its
 *  proposals pull as `calibration` says (issue #12048); with none they pull
 *  nothing, and are read and recorded only. */
export function inMemoryPlaybook(
    entries: readonly PlaybookEntry[],
    k: number = DEFAULT_PLAYBOOK_NEIGHBOURS,
    calibration?: PlaybookCalibration
): Playbook {
    const held = entries.slice();
    return {
        kind: "in-memory",
        propose(question) {
            if (held.length === 0 || question.moves.length === 0) return null;
            const vectors = playbookQuestionVectors(question);
            return calibratedProposalOfAnswer(
                playbookReferenceAnswer(
                    playbookRequestOf(vectors.position, vectors.candidates, k),
                    held
                ),
                calibration
            );
        },
    };
}
