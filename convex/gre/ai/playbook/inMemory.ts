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
    playbookCurveOfStore,
    policyProposalOfAnswer,
    type PlaybookCalibration,
} from "./calibration";
import {
    DEFAULT_PLAYBOOK_NEIGHBOURS,
    playbookReferenceAnswer,
    playbookRequestOf,
    playbookStoreKinds,
    playbookUncoveredKinds,
    type PlaybookPolicy,
} from "./contract";
import type { Playbook, PlaybookQuestion } from "./consult";
import type { PlaybookEntry, PlaybookVectors } from "./types";

// The default `k` lives in the pure `./contract`, so a script reads it
// without the engine this module reaches.
export { DEFAULT_PLAYBOOK_NEIGHBOURS } from "./contract";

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

/** The move kind of each of a question's candidates, in order — what the
 *  contract's kinds gate reads (`PlaybookRequest.kinds`). */
export function playbookQuestionKinds(
    question: Pick<PlaybookQuestion, "moves">
): string[] {
    return question.moves.map((move) => move.kind);
}

/** A Playbook answering from `entries`, reading the `k` nearest. Its
 *  proposals pull as `calibration` says (issue #12048) when it was fitted on
 *  exactly these entries at this `k` — the contract's point 6, as the
 *  service applies it; otherwise they pull nothing, and are read and
 *  recorded only.
 *
 *  The kinds gate (contract 4, issue #12049) is read before any vector is
 *  computed: a question at a kind the store never offered costs nothing and
 *  sets `uncovered`. The reference answer applies the same gate.
 *
 *  Handed `policy` — the Playbook Policy, already checked against these
 *  entries (`playbookPolicyOfStore`) — it proposes as the remote Playbook
 *  does (issue #13809): the Policy's top candidate, pulling what its margin
 *  curve says, the likeness reading beside it pulling nothing. Without one it
 *  is the likeness reading's Playbook, the arm the earlier readings measured
 *  (ADR 0187 Amendment III). */
export function inMemoryPlaybook(
    entries: readonly PlaybookEntry[],
    k: number = DEFAULT_PLAYBOOK_NEIGHBOURS,
    calibration?: PlaybookCalibration,
    policy?: PlaybookPolicy
): Playbook {
    const held = entries.slice();
    const storeKinds = playbookStoreKinds(held);
    const curve = playbookCurveOfStore(calibration, held);
    let uncovered: readonly string[] | undefined;
    return {
        kind: "in-memory",
        get uncovered() {
            return uncovered;
        },
        propose(question) {
            uncovered = undefined;
            if (question.moves.length === 0) return null;
            const kinds = playbookQuestionKinds(question);
            const refused = playbookUncoveredKinds(kinds, storeKinds);
            if (refused !== null) {
                uncovered = refused;
                return null;
            }
            const vectors = playbookQuestionVectors(question);
            const answer = playbookReferenceAnswer(
                playbookRequestOf(
                    vectors.position,
                    vectors.candidates,
                    k,
                    kinds
                ),
                held,
                curve,
                policy ?? null
            );
            return policy
                ? policyProposalOfAnswer(answer)
                : calibratedProposalOfAnswer(answer);
        },
    };
}
