// A SCHEDULED draw — the cards a delayed trigger will draw for a player
// (issue #11094).
//
// "Draw a card at the beginning of the next turn's upkeep" is a delayed
// triggered ability created while its spell resolves (CR 603.7a): the spell
// leaves its caster's hand now and the card it draws arrives a turn later
// (CR 121.1). Read at a leaf in between, the evaluator sees only the half
// that already happened — one card fewer in hand — and prices the cantrip as
// a card thrown away, so a search that cannot reach the next upkeep prefers
// holding it forever.
//
// This module is the state read, the draw-side twin of
// `pendingBattlefieldReturns` (`pendingReturn.ts`): how many cards the
// queued delayed triggers will draw for each player. It keys on the SHAPE,
// never on a card, and fails closed in every clause so an unread shape keeps
// today's price:
//
//   * only a phase-boundary timing (`PHASE_BOUNDARY_TIMINGS`) — one that fires
//     at the next such boundary whatever happens on the board;
//   * only a body-level `draw` (not one under an `if`, a `forEach` or a
//     choice), with a literal count;
//   * only a `draw` naming the trigger's controller or that controller's
//     opponent — the two players a two-seat leaf can resolve without a
//     target slot.
//
// The body is the instance's inline Effect Script (the `delayedTrigger` Op,
// ADR 0048) or, for a template-path instance, its card definition's
// `delayedTriggers[triggerId].effects`. A rebound or warp marker instance runs
// no body and is never read.

import { tryGetDefinition } from "../../cards";
import type { EffectOp } from "../../cards/types";
import type { DelayedTriggerInstance, GameState } from "../state";
import { PHASE_BOUNDARY_TIMINGS } from "./pendingReturn";

/** The Effect Script a queued delayed trigger runs when it fires, or
 *  `undefined` when it runs none the evaluator can read. */
function delayedBody(
    trigger: DelayedTriggerInstance
): readonly EffectOp[] | undefined {
    if (
        trigger.reboundCardInstanceId !== undefined ||
        trigger.warpCardInstanceId !== undefined
    )
        return undefined;
    if (trigger.effects) return trigger.effects;
    const def = tryGetDefinition(trigger.sourceCardId);
    return def?.delayedTriggers?.find((t) => t.id === trigger.triggerId)
        ?.effects;
}

/** CR 603.7a / 121.1 — how many cards the delayed triggers queued on
 *  `state` will draw for `playerId` when they fire. Zero when none is
 *  queued, so a position with no scheduled draw reads exactly as before. */
export function pendingDrawCount(state: GameState, playerId: string): number {
    const triggerList = state.delayedTriggers ?? [];
    let total = 0;
    for (let i = 0; i < triggerList.length; i++) {
        const trigger = triggerList[i];
        if (!PHASE_BOUNDARY_TIMINGS.has(trigger.timing)) continue;
        const body = delayedBody(trigger);
        if (!body) continue;
        for (let j = 0; j < body.length; j++) {
            const op = body[j];
            if (op.op !== "draw" || typeof op.count !== "number") continue;
            const drawer =
                op.player === "controller"
                    ? trigger.controller
                    : op.player === "opponent"
                      ? state.players.find((p) => p.id !== trigger.controller)
                            ?.id
                      : undefined;
            if (drawer === playerId && op.count > 0) total += op.count;
        }
    }
    return total;
}
