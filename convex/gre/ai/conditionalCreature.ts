// A CONDITIONAL creature: a creature card printed whose OWN static ability
// takes its Creature type away while a condition holds — a God's devotion
// gate ("As long as your devotion to red and green is less than seven,
// Xenagos isn't a creature"; CR 700.5 devotion, re-read at every layer-4
// derivation, CR 611.3a). On the battlefield below the threshold it is not a
// creature, and the condition can lapse at any moment.
//
// The evaluator needs the distinction for the same reason it needs the
// counter-clock one (issue #1970, `counterClockCreature.ts`): the body is REAL,
// only conditional. The non-creature reading of the permanent priced it at
// `base + MV` alone — no body, and none of its triggered or activated ability
// scripts (those ride only the CREATURE branch of `latentValue` for a card
// printed a creature, `carriesStandingAbilityWorth`). In hand the same card
// reads its discounted body PLUS its ability scripts, so casting a God read as
// throwing ~200 points away and the Bot passed instead (issue #11066).

import { tryGetDefinition } from "../../cards";
import { EFFECT_AFFECTS_SELF, type CardDefinition } from "../../cards/types";
import { isCreature } from "../constants";
import type { CardInstanceState } from "../state";

/** Whether `def` is printed a creature and carries a CONDITIONAL static that
 *  removes the Creature type from the card itself (CR 611.3a). An
 *  unconditional removal is not one: nothing could give the body back. */
export function declaresConditionalCreatureType(def: CardDefinition): boolean {
    if (!def.types.includes("Creature")) return false;
    const statics = def.staticEffects ?? [];
    for (let i = 0; i < statics.length; i++) {
        const effect = statics[i];
        if (
            effect.kind === "type-remove" &&
            effect.applies === EFFECT_AFFECTS_SELF &&
            effect.condition !== undefined &&
            effect.types.includes("Creature")
        ) {
            return true;
        }
    }
    return false;
}

/** Whether `perm` is a conditional creature whose condition holds right now:
 *  not a creature on the battlefield, its own gate the reason. */
export function isConditionalCreature(perm: CardInstanceState): boolean {
    if (perm.zone !== "battlefield" || isCreature(perm)) return false;
    const def = tryGetDefinition(String(perm.card.id ?? ""));
    return def != null && declaresConditionalCreatureType(def);
}
