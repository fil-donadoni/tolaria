// combatPairKillTrigger — the body of "Whenever [this creature | enchanted
// creature] blocks or becomes blocked by a creature [matching a filter],
// destroy the other creature at end of combat." (CR 509.3b / 509.3d block
// pairs, CR 603.7a delayed destroy). Cockatrice, Thicket Basilisk, Abomination, Infernal
// Medusa, Infinite Authority.
//
// The card authors the trigger as a Trigger Descriptor on the
// `blocks-or-becomes-blocked` head with `perPair: true` (ADR 0182 §1): the
// head decides which pairs fire it, filter included. This module holds only
// the `resolve` body, which captures the OTHER creature of the pair into the
// end-of-combat destroy the card declares in its `delayedTriggers`.

import type {
    BlockersConfirmedEvent,
    GameEvent,
    SpellContext,
} from "../../types";

/** Which combatant of the pair the card owns: the source itself (Cockatrice),
 *  or the source Aura's host (CR 303.4b — Infinite Authority). */
export type CombatantScope = "self" | "enchanted";

export interface CombatPairKillArgs {
    /** Card definition id (used to look the delayed trigger up at fire time). */
    cardId: string;
    /** Local id of the card's end-of-combat delayed destroy. */
    delayedTriggerId: string;
    combatant: CombatantScope;
}

/** The id of the OTHER creature if the owned combatant is in this pair, else
 *  undefined. */
function opponentInPair(
    event: BlockersConfirmedEvent,
    ownId: string
): string | undefined {
    if (event.attackerId === ownId) return event.blockerId;
    if (event.blockerId === ownId) return event.attackerId;
    return undefined;
}

/** CR 603.7a — capture the OTHER creature in the pair and schedule the card's
 *  delayed end-of-combat destroy on it. */
export function combatPairKillResolve(
    args: CombatPairKillArgs
): (ctx: SpellContext, event: GameEvent) => void {
    return (ctx, event) => {
        if (event.type !== "BLOCKERS_CONFIRMED") return;
        // Re-derive the owned combatant at resolution from the source. For
        // "enchanted" the source is the aura; read its current host.
        const ownId =
            args.combatant === "self"
                ? ctx.sourceInstanceId
                : ctx.getAttachedToId();
        if (ownId === undefined) return;
        const opponentId = opponentInPair(event, ownId);
        if (opponentId === undefined) return;
        // Capture the owned combatant (the host, for an aura) in the
        // payload: the delayed-destroy stack item has no `triggerSourceId`,
        // so `getAttachedToId()` is unavailable when it resolves.
        ctx.scheduleDelayedTrigger(
            args.cardId,
            args.delayedTriggerId,
            "next-end-of-combat",
            { targetId: opponentId, ownId }
        );
    };
}
