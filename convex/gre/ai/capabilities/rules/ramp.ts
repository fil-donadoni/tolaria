// `ramp` (ADR 0192 Amendment I, point 4): more mana than the land drops give.
// Its enabler states the goal, as a cheat's does: a mana creature asks for
// something to cast with the mana it adds.
//
// ENABLER — a card that keeps giving more mana than the land drops do:
//
// - a permanent that is not a land with a mana ability that works on the
//   battlefield (CR 605.1a: a creature, an artifact), or a triggered mana
//   ability (CR 605.1b: an Aura that makes a land tap for more), never one
//   that spends the card itself to add its mana (CR 602.1a: a cost that
//   sacrifices or exiles it — Lotus Petal) nor one that works from hand
//   (Simian Spirit Guide). A land is a land drop: CR 305.2 caps those;
//
// - an enabler of `land-enters` that nets a land: one more land drop, or a
//   land card put onto the battlefield. A land that pays for its own entry
//   by sacrificing itself (a fetch land) nets none.
//
// A spell that adds mana once and is gone (a ritual) gives no more mana than
// the turn it is cast: no enabler. It asks for a payoff in hand, to cast.
//
// PAYOFF — a nonland card of mana value `RAMP_PAYOFF_MANA_VALUE` or more,
// the mana value its magnitude (CR 202.3).

import { RAMP_PAYOFF_MANA_VALUE } from "../../../../cards/capabilityRegistry";
import type {
    ActivatedAbility,
    ExpandedCardDefinition,
} from "../../../../cards/types";
import {
    functionsOnBattlefield,
    isManaAbilityForRules,
} from "../../../constants";
import type {
    CapabilityRule,
    FamilyMeetsReading,
    FamilyNeedsReading,
    NeedHome,
} from "../types";
import { LAND_ENTERS_RULES } from "./landEnters";
import { costSpendsItself, hasType, manaValueOf } from "./reads";

const FAMILY = "ramp";

/** The reading of what makes a land enter, the `land-enters` enabler's. */
const LAND_ENTERS_MEETS = LAND_ENTERS_RULES.find(
    (rule) => rule.role === "meets"
)!;

/** Whether an activated mana ability keeps adding mana from the battlefield:
 *  it works there, and its cost does not spend the card itself. */
function lastingManaAbility(ability: ActivatedAbility): boolean {
    return (
        isManaAbilityForRules(ability) &&
        functionsOnBattlefield(ability) &&
        ability.cost.sacrifice !== true &&
        ability.cost.exileThis !== true
    );
}

/** Whether a nonland permanent adds mana of its own while it stays: a mana
 *  ability, activated or triggered (CR 605.1). */
function addsManaInPlay(def: ExpandedCardDefinition): boolean {
    if (hasType(def, "Land")) return false;
    return (
        (def.activatedAbilities ?? []).some(lastingManaAbility) ||
        (def.triggeredAbilities ?? []).some(
            (ability) => ability.manaAbility === true
        )
    );
}

/** Where a card that makes a land enter does it from — or null when it
 *  makes none enter, or is a land that spends itself to (it nets none). */
function netsLandFrom(def: ExpandedCardDefinition): NeedHome | null {
    const reading = LAND_ENTERS_MEETS.read(def);
    if (!reading.fires) return null;
    if (hasType(def, "Land") && costSpendsItself(def)) return null;
    return reading.worksFrom === "battlefield" ? "battlefield" : "hand";
}

function readNeeds(def: ExpandedCardDefinition): FamilyNeedsReading {
    const from: NeedHome | null = addsManaInPlay(def)
        ? "battlefield"
        : netsLandFrom(def);
    return from === null
        ? { needs: [], unread: [] }
        : {
              needs: [{ variant: null, asks: { from, suppliedIn: "hand" } }],
              unread: [],
          };
}

function readMeets(def: ExpandedCardDefinition): FamilyMeetsReading {
    const manaValue = manaValueOf(def);
    if (hasType(def, "Land") || manaValue < RAMP_PAYOFF_MANA_VALUE) {
        return { variants: [], unread: [] };
    }
    return { variants: [null], magnitude: manaValue, unread: [] };
}

export const RAMP_RULES: readonly CapabilityRule[] = [
    { family: FAMILY, role: "meets", read: readMeets },
    { family: FAMILY, role: "needs", read: readNeeds },
];
