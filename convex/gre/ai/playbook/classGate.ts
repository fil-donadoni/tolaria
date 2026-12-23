// A Playbook whose proposal is served only in some Decision Classes (issue
// #13712): the admission per class of PRD issue #13792, read at the root.
//
// THE CLASS OF A DECISION AT THE ROOT is the class of the move the Playbook
// proposes. The class of the right move is what the admission table was read
// on, and nobody knows it at the root; the class of the search's own pick
// would cost a second search. So a gate on `pass` serves the proposal to pass
// and drops the proposal to cast: a gated Playbook never pulls towards a class
// outside its list.
//
// A dropped proposal is no proposal (`null`): the search plays as it does
// today. A hole (`uncovered`) is still reported as the Playbook's own.
//
// Measurement only: nothing the players' Bot runs reads it.

import {
    DECISION_CLASSES,
    decisionClassOfMove,
    type DecisionClass,
} from "../verdicts/coverage";
import type { Playbook } from "./consult";

/** The classes a comma list names, or a thrown error naming the wrong one. */
export function decisionClassesOfText(text: string): DecisionClass[] {
    const names = text
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean);
    if (names.length === 0) {
        throw new Error("the class list names no Decision Class");
    }
    return names.map((name) => {
        const known = DECISION_CLASSES.find((c) => c === name);
        if (!known) {
            throw new Error(
                `${name} is not a Decision Class (${DECISION_CLASSES.join(", ")})`
            );
        }
        return known;
    });
}

/** `playbook`, its proposal kept only when the proposed move is in
 *  `classes`. */
export function playbookInClasses(
    playbook: Playbook,
    classes: readonly DecisionClass[]
): Playbook {
    // Read through the prototype, so `uncovered` and `absence` stay live.
    return Object.assign(Object.create(playbook) as Playbook, {
        propose: (question: Parameters<Playbook["propose"]>[0]) => {
            const proposal = playbook.propose(question);
            const move = proposal && question.moves[proposal.index];
            return move && classes.includes(decisionClassOfMove(move))
                ? proposal
                : null;
        },
    });
}
