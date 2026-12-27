// The canned run's answer to a discard pick (`scenarioGenerator.ts`,
// `analyseChoice`): shared by the catalogue smoke sweep and the generator's
// own unit tests, so both resolve a scenario the same way.

import {
    applyMayPaySubmit,
    applyNumberChoiceSubmit,
    applyPendingChoiceSubmit,
} from "../../gre/pendingChoiceSubmit";
import { resolveTopOfStack, type GameState } from "../../gre/state";
import {
    eachPlayerAnswerKey,
    type Scenario,
} from "../../gre/effects/scenarioGenerator";
import { unscopedBindingName } from "../../gre/effects/interpreter";

/** Whether the engine offers exactly `ids` — no more, no fewer — as the
 *  pending pick's candidates. */
function offersExactly(
    head: { readonly candidateIds?: readonly string[] },
    ids: readonly string[]
): boolean {
    const offered = head.candidateIds ?? [];
    return (
        offered.length === ids.length && ids.every((id) => offered.includes(id))
    );
}

/** Resolves the top of the stack with the scenario's chooser answering: each
 *  time the resolution suspends on a pick the scenario answers
 *  (`scenario.choiceAnswers`) or on a costless "you may"
 *  (`scenario.mayPayAnswers`) or on a variable mana payment
 *  (`scenario.variablePayments`, CR 107.3f), the answer goes through the real submit path,
 *  which re-validates it and resumes the resolution (CR 608.2d). A pick in a
 *  players `forEach` body asks under an iteration-scoped id, so its answer is
 *  read under the authored binding and the asking seat
 *  (`eachPlayerAnswerKey`). An answer bound to its candidates
 *  (`exactCandidates`) stands only when the engine offers exactly those, and
 *  one naming its chooser (`askedOf`) only when the engine asks that seat. A
 *  choice it does not answer stays pending, and the assertions read that
 *  state. */
export function resolveAnsweringChoices(
    state: GameState,
    scenario: Scenario
): void {
    resolveTopOfStack(state);
    const answered = new Set<string>();
    for (;;) {
        const head = state.pendingChoices?.[0];
        if (head === undefined) return;
        // One Op asked once per `forEach` iteration reuses its id on a new
        // step.
        const asked = `${head.choiceId}:${head.step}`;
        if (answered.has(asked)) return;
        if (head.kind === "may-pay") {
            const accept = scenario.mayPayAnswers?.[head.choiceId];
            if (accept === undefined) return;
            answered.add(asked);
            applyMayPaySubmit(state, { playerId: head.playerId, accept });
            continue;
        }
        if (head.kind === "number-pick") {
            const amount = scenario.variablePayments?.[head.choiceId];
            if (amount === undefined) return;
            answered.add(asked);
            applyNumberChoiceSubmit(state, { playerId: head.playerId, amount });
            continue;
        }
        const answer =
            scenario.choiceAnswers?.[head.choiceId] ??
            scenario.choiceAnswers?.[
                eachPlayerAnswerKey(
                    unscopedBindingName(head.choiceId),
                    head.playerId
                )
            ];
        if (answer === undefined) return;
        if (answer.askedOf !== undefined && answer.askedOf !== head.playerId)
            return;
        if (answer.exactCandidates && !offersExactly(head, answer.candidateIds))
            return;
        answered.add(asked);
        applyPendingChoiceSubmit(state, {
            playerId: head.playerId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: [...answer.picks],
        });
    }
}
