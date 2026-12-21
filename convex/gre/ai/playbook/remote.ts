// The remote Playbook (ADR 0187 Decision 3, issue #11341): the service's
// answer, asked BEFORE the search and handed to it as a Playbook that returns
// that answer.
//
// THE PATH. The Brain Worker computes the question (`./question`): the real
// root's candidates, exactly as the search will enumerate them, and the
// Generated Vectors of the position and of each candidate's after-state. The
// page sends the vectors to the server (`convex/playbook.ts`), which holds the
// service key and the per-account limit, asks the service and returns only,
// per candidate, the support and the entries' identities. The page then posts
// the consult with that reply (`BrainRequest.playbook`), and the search reads
// it here.
//
// ABSENT IS AN ANSWER. Every way the question can fail — no service
// configured, the account over its limit, a timeout, an error — reaches the
// search as a remote Playbook that proposes nothing and names why
// (`PlaybookAbsence`): the Bot plays as today and the decision record says the
// Playbook was absent.
//
// THE CANDIDATES ARE CHECKED, NOT TRUSTED. The reply carries the candidates'
// move keys in the order the question was asked; the search's own candidates
// must be the same keys in the same order, or the answer is read as none
// (`mismatch`): an index into another list would propose another move.
//
// THE POLICY PROPOSES (contract 7, PRD issue #13792, issue #13809). The root
// proposal is the Playbook Policy's top-scored candidate, its pull read off
// the margin curve the answer carries (`policyProposalOfAnswer`), exactly as
// the in-memory Playbook handed the same Policy reads it. The likeness
// reading — and the likeness curve of contract 5 — stays in the answer, and
// in the proposal for the DecisionTrace, pulling nothing. An answer carrying
// no Policy reading (the service holds none fitted on its store, or answered
// an older contract) is ABSENT (`no-policy`): the Bot plays as today.
//
// AN UNCOVERED KIND IS AN ANSWER TOO (contract 4, ADR 0187 Amendment III): the
// service read no entry because the store holds none of the question's move
// kinds; the Playbook proposes nothing and names those kinds (`uncovered`),
// distinct from every absence.
//
// Plain data on the wire (`PlaybookReply`), so it survives `postMessage`.

import { moveKey } from "../../search";
import { policyProposalOfAnswer } from "./calibration";
import type { PlaybookAnswer } from "./contract";
import type { Playbook, PlaybookAbsence } from "./consult";

/** What the page hands the search about the question it asked: the answer
 *  with the candidates' keys it was asked about, or why there is none. `ms`
 *  is how long the question took, from the worker computing it to the answer
 *  reaching the page — the time taken out of the search's budget. */
export type PlaybookReply =
    | { answered: true; keys: string[]; answer: PlaybookAnswer; ms: number }
    | { answered: false; absence: PlaybookAbsence; ms: number };

/** The Playbook a search reads the reply through. */
export function remotePlaybook(reply: PlaybookReply): Playbook {
    if (!reply.answered) {
        return {
            kind: "remote",
            absence: reply.absence,
            ms: reply.ms,
            propose: () => null,
        };
    }
    let absence: PlaybookAbsence | undefined;
    let uncovered: readonly string[] | undefined;
    return {
        kind: "remote",
        ms: reply.ms,
        get absence() {
            return absence;
        },
        get uncovered() {
            return uncovered;
        },
        propose(question) {
            uncovered = undefined;
            const { moves } = question;
            const fits =
                moves.length === reply.keys.length &&
                reply.answer.candidates.length === moves.length &&
                moves.every((move, i) => moveKey(move) === reply.keys[i]);
            if (!fits) {
                absence = "mismatch";
                return null;
            }
            if (reply.answer.uncovered !== null) {
                uncovered = reply.answer.uncovered.slice();
                return null;
            }
            const proposal = policyProposalOfAnswer(reply.answer);
            if (!proposal) absence = "no-policy";
            return proposal;
        },
    };
}
