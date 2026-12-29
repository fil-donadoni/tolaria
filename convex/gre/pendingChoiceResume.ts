// The shared tail of every Pending Choice answer (CR 608.2, issue #4443):
// commit the answer onto the stack item, drop the answered head, and — once
// the queue is empty — resume the suspended resolution and hand priority on.
// Each submit handler used to carry its own copy of this sequence; they now
// return into the one below.

import { choiceStackItem } from "./choiceStackItem";
import {
    activatedAbilityOfItem,
    isResolutionSuspendedOnChoice,
    suspendedManaTriggerTapper,
    resolveTopOfStack,
    type GameState,
    type PendingChoice,
} from "./state";
import { drainAutoPasses } from "./phases";
import { checkStateBasedActions } from "./sba";

/** Mid-resolution choice (CR 608.2): write `answer` into the stack item's
 *  `collectedChoices` under the choice's `step:choiceId` key, so the next
 *  invocation of the resolve step reads it back. `extra` carries sibling keys
 *  (`order-top` / `look-distribute`'s second list). Throws when the head's
 *  stack item is gone. */
export function commitChoiceAnswer(
    state: GameState,
    head: PendingChoice,
    answer: string[],
    extra: Record<string, string[]> = {}
): void {
    const stackItem = choiceStackItem(state, head.stackItemId);
    if (!stackItem) throw new Error("Stack item not found");
    const key = `${head.step}:${head.choiceId}`;
    stackItem.collectedChoices = {
        ...(stackItem.collectedChoices ?? {}),
        [key]: answer,
        ...extra,
    };
}

/** Drop the answered head; an emptied queue is stored as `undefined`. */
export function dequeueHead(state: GameState, queue: PendingChoice[]): void {
    queue.shift();
    state.pendingChoices = queue.length > 0 ? queue : undefined;
}

/** The two steps of the epilogue that differ between the families that
 *  return into it. Both are kept per family exactly as each shipped — the
 *  registry changed the dispatch, never what a kind does on resume. */
export type ResumeOptions = {
    /** Hand priority to a `pendingTarget` the resumed resolution raised (a
     *  copy-retarget) rather than to the active player. */
    pendingTargetHandoff: boolean;
    /** Sweep state-based actions after the resumed resolution. */
    stateBasedActions: boolean;
};

/** Priority after a choice window closes with no further choice owed: to the
 *  next queued chooser, else (optionally) to the pending target's chooser,
 *  else back to the active player with the pass count reset (CR 117.3b). */
export function handPriorityOn(
    state: GameState,
    pendingTargetHandoff: boolean
): void {
    if ((state.pendingChoices?.length ?? 0) > 0) {
        state.priorityPlayerId = state.pendingChoices![0].playerId;
    } else if (pendingTargetHandoff && state.pendingTarget) {
        // Resolution requested a copy-retarget (CR 707.10c, Fork).
        state.priorityPlayerId = state.pendingTarget.playerId;
    } else {
        // Full resolution completed — priority returns to the active
        // player (CR 117.3d).
        state.priorityPlayerId = state.activePlayerId;
        state.passCount = 0;
        drainAutoPasses(state);
    }
}

/** Who activated the mana ability about to resume at the top of the stack — for
 *  a triggered one, who tapped the permanent that fired it — or null when the
 *  resuming object is anything else. */
function resolvingManaAbilityActivator(state: GameState): string | null {
    const tapper = suspendedManaTriggerTapper(state);
    // CR 601.2g / 602.2b — a cost being paid resumes with its payer, who need
    // not be the tapper (CR 702.132a, an assisting player).
    if (tapper !== null)
        return (
            state.pendingActivation?.playerId ??
            state.pendingCast?.playerId ??
            tapper
        );
    const top = state.stack[state.stack.length - 1];
    if (!top) return null;
    return activatedAbilityOfItem(top)?.useStack === false
        ? top.castById
        : null;
}

/** The resolve/priority epilogue. Call after {@link dequeueHead}: while
 *  another choice is still queued the resolution stays suspended on it;
 *  otherwise the top of the stack resumes and priority is handed on. */
export function resumeAfterChoice(
    state: GameState,
    options: ResumeOptions
): void {
    if ((state.pendingChoices?.length ?? 0) > 0) {
        state.priorityPlayerId = state.pendingChoices![0].playerId;
        return;
    }
    const activatorId = resolvingManaAbilityActivator(state);
    // CR 117.3c / 605.3b — an activated mana ability never used the stack, so
    // its activator still has priority and no pass is undone. Set before the
    // resolution: a trigger it puts on the stack moves priority itself.
    if (activatorId !== null) state.priorityPlayerId = activatorId;
    resolveTopOfStack(state);
    // CR 605.4a — and every other triggered mana ability whose choice is
    // answered too: none of them waits for a player to pass.
    while (
        (state.pendingChoices?.length ?? 0) === 0 &&
        suspendedManaTriggerTapper(state) !== null
    )
        if (resolveTopOfStack(state) === null) break;
    if (
        activatorId === null ||
        state.pendingTarget ||
        (state.pendingChoices?.length ?? 0) > 0
    )
        handPriorityOn(state, options.pendingTargetHandoff);
    if (options.stateBasedActions) sweepUnlessResolutionSuspended(state);
}

/** CR 704.3 — the SBA sweep a mutation runs after answering a choice. A
 *  resolution still parked on a further choice is not a priority window (CR
 *  608.2), so the sweep waits until it completes; the finalize paths that need
 *  a sweep mid-queue run their own. Nor is a payment still parked (CR 601.2h,
 *  CR 602.2b): the triggers the sweep would place wait for the spell or ability
 *  to be on the stack. */
export function sweepUnlessResolutionSuspended(state: GameState): void {
    if (state.pendingCast || state.pendingActivation) return;
    if (!isResolutionSuspendedOnChoice(state)) checkStateBasedActions(state);
}
