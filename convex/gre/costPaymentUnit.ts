// CR 616.1 / 601.2h / 602.2b (ADR 0190) — a cost payment is a unit of work
// for the replacement-order seam.
//
// A permanent sacrificed as a cost, a card discarded as a cost, life paid or a
// counter put on as a cost meet their graveyard-bound, discard, life-change and
// counter-placed replacements like any other event, and the payer chooses
// which applies first (CR 616.1: the controller of the sacrificed permanent,
// the owner of the discarded card). A cost is paid in one go once every
// payment is chosen (CR 601.2h), so the engine cannot stop in the middle of
// it: the commit that pays it is probed on a clone first
// (`probeReplacementOrderChoices`), and an open choice suspends it BEFORE any
// of it is paid. The payment waits on the state the commit already keeps —
// the parked activation (`pendingActivation`), the parked cast
// (`pendingCast`) or the attack declaration's sacrifice tax
// (`combat.pendingAttackSacrifice`) — and `GameState.suspendedCostPayment`
// names the commit. The answer re-runs that commit (`resume: "cost"`), which
// reads the picks back, or suspends again on a CR 616.1f round they opened.
//
// A commit that pays an event-raising leg inline, with nothing kept to re-run
// it from (`activateAbilityOnState`'s immediate branch, the immediate cast
// branches in `game.ts`), parks instead whenever a choice is possible
// (`costReplacementChoicePossible`), so its payment reaches one of the commits
// above.
//
// A choice answer that pays a cost (a may-pay answer, CR 118.12; a land's
// entry pay choice, CR 614.12; Zur's Weirding's life at the draw step) is a
// unit too (`runChoiceAnswerCostUnit`): the answer, its payment and whatever
// it resumes are probed together. An open choice takes the answered choice off
// the queue, keeps it with the answer on `suspendedCostPayment`, and the
// replacement-order answer puts it back and re-submits the answer. A
// number-pick answer pays only mana, which raises no replacement event, and
// is not wrapped.
//
// A mana ability's own cost paid at a tap (CR 605.3b: Lotus Petal's
// sacrifice, Lion's Eye Diamond's discard, a counter put on) is paid inline
// by the tap mutations in `game.ts`, with nothing kept to re-run it from. At
// every tap site, a tap whose park owes a choice parks instead
// (`parkManaAbilityOwingCostChoice` in `game.ts`): the non-stack activation
// keeps `pendingActivation`, and its commit is the `activation` unit above.
// The payment the mana was for is re-tried after it: a parked cast and an
// activation set aside for the park (`fundedActivation`) by the commit's own
// tail, the attack mana tax by the resume. An auto-tap plan taps its other
// steps first, parks the owing one last and stops there.

import type {
    GameState,
    SuspendedChoiceAnswer,
    SuspendedCostPayment,
} from "./state";
import {
    rewriteReplacementChoicePossible,
    subjectReplacementChoicePossible,
} from "./replacements";
import {
    enqueueReplacementOrderChoices,
    isReplacementChoiceSessionOpen,
    probeReplacementOrderChoices,
    withReplacementChoiceSession,
} from "./replacementOrder";

/** CR 616.1e — could a cost payment owe its payer a replacement-order choice
 *  now? A sacrifice is graveyard-bound (and a destruction is not), a discard
 *  is a discard and a graveyard-bound event, a life payment a life change, a
 *  counter cost a counter placement: the rewrite and subject gates together
 *  over-approximate them all. */
export function costReplacementChoicePossible(state: GameState): boolean {
    return (
        rewriteReplacementChoicePossible(state) ||
        subjectReplacementChoicePossible(state)
    );
}

/** True while any pending choice is queued: another unit of work is
 *  suspended on it (a resolution on a may-pay window a mana ability is paid
 *  inside, a unit waiting on its replacement-order answers). A cost unit
 *  suspending here would queue its choices behind that head, and the head's
 *  answer would resume the other unit without this payment, or a live session
 *  closing here would clear the picks the other unit committed. */
function awaitsPendingChoice(state: GameState): boolean {
    return (state.pendingChoices?.length ?? 0) > 0;
}

/** Runs the cost-paying commit `pay` as a unit of work. Returns `pay`'s
 *  result, or `undefined` when the commit suspended on the replacement-order
 *  choices its probe found (nothing paid, `suspendedCostPayment` set).
 *
 *  Inside another unit (a resolution, a combat damage step, an activation
 *  whose deferred commit runs inside it) the payment belongs to that unit and
 *  is not probed again. While another unit waits on a pending choice, or
 *  when no choice is possible, `pay` runs without a session and keeps the
 *  conservative order (`orderReplacementCandidates`). */
export function runCostPaymentUnit<T>(
    state: GameState,
    suspension: Omit<SuspendedCostPayment, "priorityPlayerId">,
    pay: (s: GameState) => T
): T | undefined {
    if (isReplacementChoiceSessionOpen(state)) return pay(state);
    if (awaitsPendingChoice(state) || !costReplacementChoicePossible(state))
        return pay(state);
    const requests = probeReplacementOrderChoices(state, (probe) => {
        pay(probe);
    });
    if (requests.length > 0) {
        state.suspendedCostPayment = {
            ...suspension,
            priorityPlayerId: state.priorityPlayerId,
        };
        enqueueReplacementOrderChoices(state, requests, "cost");
        return undefined;
    }
    let result: T | undefined;
    withReplacementChoiceSession(state, false, () => {
        result = pay(state);
    });
    return result;
}

/** Runs a cost-paying choice answer as a unit of work. `submit` is the whole
 *  answer: it validates it against the queue head, pays, dequeues the head
 *  and resumes what the choice suspended (a resolution, a land's entry, the
 *  draw step). Returns false when the answer suspended on the
 *  replacement-order choices its probe found: nothing paid, the answered
 *  choice off the queue and kept on `suspendedCostPayment`.
 *
 *  Inside another unit the answer belongs to it. When any choice besides the
 *  answered head is queued, or no choice is possible, `submit` runs without
 *  a session and keeps the conservative order (`orderReplacementCandidates`). */
export function runChoiceAnswerCostUnit(
    state: GameState,
    playerId: string,
    answer: SuspendedChoiceAnswer,
    submit: (s: GameState) => void
): boolean {
    if (isReplacementChoiceSessionOpen(state)) {
        submit(state);
        return true;
    }
    const queue = state.pendingChoices ?? [];
    if (queue.length !== 1 || !costReplacementChoicePossible(state)) {
        submit(state);
        return true;
    }
    const requests = probeReplacementOrderChoices(state, submit);
    if (requests.length > 0) {
        state.suspendedCostPayment = {
            commit: "choice-answer",
            playerId,
            priorityPlayerId: state.priorityPlayerId,
            answer,
            answeredChoice: queue[0],
        };
        state.pendingChoices = [];
        enqueueReplacementOrderChoices(state, requests, "cost");
        return false;
    }
    withReplacementChoiceSession(state, false, () => submit(state));
    return true;
}

/** The commits a suspended payment can name, injected by the resume
 *  dispatcher so this module does not import the commit sites. */
export type CostPaymentCommits = {
    activation: (
        state: GameState,
        playerId: string,
        genericSpendOrder?: readonly string[]
    ) => void;
    cast: (
        state: GameState,
        playerId: string,
        genericSpendOrder?: readonly string[]
    ) => void;
    attackTax: (state: GameState) => void;
    choiceAnswer: (
        state: GameState,
        playerId: string,
        answer: SuspendedChoiceAnswer
    ) => void;
};

/** Resumes the cost payment `GameState.suspendedCostPayment` names once every
 *  replacement-order choice it raised is answered: priority goes back to the
 *  player who held it when the commit was entered, and the commit runs again
 *  from the state it kept, reading every pick back. */
export function resumeSuspendedCostPayment(
    state: GameState,
    commits: CostPaymentCommits
): void {
    const suspended = state.suspendedCostPayment;
    if (suspended === undefined) return;
    delete state.suspendedCostPayment;
    state.priorityPlayerId = suspended.priorityPlayerId;
    switch (suspended.commit) {
        case "activation":
            commits.activation(
                state,
                suspended.playerId,
                suspended.genericSpendOrder
            );
            return;
        case "cast":
            commits.cast(
                state,
                suspended.playerId,
                suspended.genericSpendOrder
            );
            return;
        case "attack-tax":
            commits.attackTax(state);
            return;
        case "choice-answer":
            // The answered choice goes back to the head of the queue (every
            // replacement-order choice the suspension raised is answered, so
            // the queue is empty) and the answer is submitted again.
            if (!suspended.answer || !suspended.answeredChoice) return;
            state.pendingChoices = [
                suspended.answeredChoice,
                ...(state.pendingChoices ?? []),
            ];
            commits.choiceAnswer(state, suspended.playerId, suspended.answer);
            return;
    }
}
