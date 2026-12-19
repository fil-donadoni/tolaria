// The one pricing of a standing mana source (issue #12189): the `mana` term
// (`manaSourceTermFor`, `evaluate.ts`) credits each source on the battlefield
// through `standingManaSourceWeight`, and the hand face of a non-creature mana
// source (`latentValue`, `cardValue.ts`) reads the same weight for the source
// it will become — a ramp is worth in hand what the board term credits it.
//
// What the hand reading may price is fail-closed: a mana ability whose output
// is renewable, unrestricted and fixed by its own definition. Everything else
// stays an unread clause of the Complete Script test (`ability:mana`), so its
// card keeps the Latent Floor.

import type { ActivatedAbility, CardDefinition } from "../../cards/types";
import { isManaAbilityDefinition } from "../constants";
import type { EvalWeights } from "./evalWeights";

/** The weights the `mana` term prices a standing source with. */
export type ManaSourceWeights = Pick<
    EvalWeights,
    "manaWeight" | "tappedManaWeight"
>;

/** What `def` becomes as a mana source once in play, as the hand reading
 *  prices it: how many sources it adds, and whether it enters tapped. */
export type ManaSourceShape = {
    readonly sources: number;
    readonly entersTapped: boolean;
};

/** The `mana` term's credit for ONE standing source: `manaWeight` untapped,
 *  `tappedManaWeight` tapped — a tapped source untaps in its controller's
 *  next untap step (CR 502.3), so it keeps most of its worth. */
export function standingManaSourceWeight(
    tapped: boolean,
    weights: ManaSourceWeights
): number {
    return tapped ? weights.tappedManaWeight : weights.manaWeight;
}

/** The keys of an activated mana ability the hand reading understands: an
 *  output fixed by the definition (`manaProduced` / `manaChoices`), and a
 *  pain rider the `mana` term does not price on the battlefield either. Any
 *  other key — a spend restriction (CR 106.6), a board-dependent amount or
 *  colour, a counter-scaled choice, an imperative body, an activation
 *  condition — is one it cannot read. */
const READ_MANA_ABILITY_KEYS: ReadonlySet<string> = new Set([
    "id",
    "oracleText",
    "cost",
    "useStack",
    "manaProduced",
    "manaChoices",
    "dealsDamageToControllerOnColoredTap",
]);

/** The cost legs of a renewable source: `{T}` and mana (a Signet's filter).
 *  A sacrifice, a counter or a life payment spends something each use, so
 *  the source is not the one the `mana` term's weight prices. */
const READ_MANA_COST_KEYS: ReadonlySet<string> = new Set(["tap", "mana"]);

/** True when the hand reading prices activated `ability` as a standing
 *  source (CR 605.1a): a mana ability whose every key and cost leg is one
 *  {@link READ_MANA_ABILITY_KEYS} / {@link READ_MANA_COST_KEYS} admits. */
export function pricesActivatedManaAbility(ability: ActivatedAbility): boolean {
    if (!isManaAbilityDefinition(ability)) return false;
    const keys = Object.keys(ability);
    for (let i = 0; i < keys.length; i++) {
        if (!READ_MANA_ABILITY_KEYS.has(keys[i])) return false;
    }
    const costKeys = Object.keys(ability.cost ?? {});
    for (let i = 0; i < costKeys.length; i++) {
        if (!READ_MANA_COST_KEYS.has(costKeys[i])) return false;
    }
    return ability.cost?.tap === true;
}

/** The {@link ManaSourceShape} of `def`'s priced mana abilities, or
 *  `undefined` when it has none: any priced activated ability makes the
 *  permanent ONE source (the `mana` term counts a permanent once, whatever it
 *  taps for). A triggered mana ability (CR 605.1b — an aura's rider on its
 *  land) is never priced: on the battlefield no term credits its extra mana
 *  as a source, so a hand worth for it would make casting it a loss. The
 *  caller decides the class the reading applies to (a non-creature, non-land
 *  permanent). */
export function manaSourceShapeOf(
    def: Pick<CardDefinition, "activatedAbilities" | "entersTapped">
): ManaSourceShape | undefined {
    return (def.activatedAbilities ?? []).some(pricesActivatedManaAbility)
        ? { sources: 1, entersTapped: def.entersTapped === true }
        : undefined;
}

/** The standing worth `shape` brings once in play, at `weights`: each source
 *  at the `mana` term's credit for it as it enters. */
export function manaSourceShapeWorth(
    shape: ManaSourceShape,
    weights: ManaSourceWeights
): number {
    return (
        shape.sources * standingManaSourceWeight(shape.entersTapped, weights)
    );
}
