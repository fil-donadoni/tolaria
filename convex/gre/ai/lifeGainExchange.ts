/**
 * "Is this activated ability a life-gain EXCHANGE?" — a static property of an
 * Effect Script, read by the search's below-the-root sacrifice prune
 * (issue #11093).
 *
 * The shape: the ability's cost gives up a permanent (CR 701.21a — the
 * sacrifice is a cost, CR 118.1) and its WHOLE script is a life gain for its
 * controller (CR 119.3), "Sacrifice a Beast: You gain 4 life". Such an
 * activation trades a standing body for a few points of life; it creates no
 * card, no mana and no damage, and the body it spends is worth more standing.
 * The search still opens its variants (one per victim) at every node below a
 * cast, where a creature that can sacrifice ITSELF offers the outlet in every
 * window of its subtree and drags the cast edge under `pass`.
 *
 * The sibling of `abilityIsDrainExchange`, which needs BOTH legs: a lone gain
 * moves nothing on the opponent's side, so it is read here, on its own.
 *
 * FAILS CLOSED, like `abilityIsDrainExchange`: answers `true` only for a
 * script it can positively read. An imperative `resolve()`, a mode, a mana
 * rider, a structural construct, an unknown Op, a gain aimed anywhere but the
 * controller, or any extra Op answers `false` and leaves the line searchable.
 *
 * Bot decision quality only; engine legality is untouched.
 */

import type { ActivatedAbility, EffectOp } from "../../cards/types";

function opIsControllerGain(op: EffectOp): boolean {
    return op.op === "gainLife" && op.player === "controller";
}

/** True only when the ability's whole script makes its controller gain life. */
export function abilityIsLifeGainExchange(ability: ActivatedAbility): boolean {
    if (ability.resolve || ability.resolveSteps || ability.effect) return false;
    if (
        ability.manaProduced ||
        ability.manaAmount ||
        ability.manaChoices ||
        ability.getManaChoices
    ) {
        return false;
    }
    if (ability.modes && ability.modes.length > 0) return false;
    const effects = ability.effects;
    if (!effects || effects.length === 0) return false;
    return effects.every(opIsControllerGain);
}
