/**
 * Excess damage dealt to the creature's controller instead (CR 120.4a): how
 * one damage event divides between a permanent and the player who controls it.
 *
 * The division is made before replacement and prevention effects are applied
 * (CR 120.4b), so both parts go through the ordinary damage sinks afterwards.
 */

import { getEffectiveToughness } from "./layers";
import { isCreature, isPlaneswalker } from "./constants";
import { lethalDamageThreshold } from "./lethalDamage";
import { describeDamageSource } from "./replacements";
import type { CardInstanceState, GameState } from "./state";

export interface ExcessDamageSplit {
    /** Damage that stays on the permanent: lethal damage, or less. */
    kept: number;
    /** Damage dealt to the permanent's controller instead. */
    excess: number;
}

/**
 * CR 120.4a — the excess is what goes beyond lethal damage for a creature
 * (damage already marked on it counts; 1 is lethal from a deathtouch source)
 * and beyond its loyalty for a planeswalker. A permanent that is both has the
 * GREATER excess of the two, so it keeps the smaller amount.
 */
export function splitExcessDamage(
    state: GameState,
    recipient: CardInstanceState,
    amount: number,
    sourceInstanceId: string
): ExcessDamageSplit {
    let kept = amount;
    if (isCreature(recipient)) {
        const lethal = lethalDamageThreshold({
            effectiveToughness: getEffectiveToughness(state, recipient),
            damageMarked: recipient.damageMarked,
            sourceHasDeathtouch: describeDamageSource(
                state,
                sourceInstanceId
            ).staticAbilities.includes("deathtouch"),
        });
        kept = Math.min(kept, lethal);
    }
    if (isPlaneswalker(recipient)) {
        kept = Math.min(kept, recipient.counters?.loyalty ?? 0);
    }
    return { kept, excess: amount - kept };
}
