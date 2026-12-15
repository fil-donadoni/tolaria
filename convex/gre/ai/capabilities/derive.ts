// The Capability derivator (ADR 0192, Decisions 1–3 and 7): a card definition
// in, the Capabilities it PROVIDES and REQUIRES out — read off its structured
// fields (types, Effect Script Ops, Trigger Heads), never off its name, its id
// or its Oracle text.
//
// ONE RULE PER ROW AND SIDE. A rule (`CapabilityRule`) reads one side of one
// Capability Registry row (`convex/cards/capabilityRegistry.ts`, the name
// authority) and answers two things: whether the card is tagged, and which of
// its shapes the rule could NOT read. An unread shape is named with the site
// it sits on and the reason, never guessed into a tag: a trigger whose filter
// is a closure (no Trigger Head) is reported, not counted.
//
// Rules live one row to a file beside this one (`landEnters.ts`) and are
// listed in `CAPABILITY_RULES`; a row with no rule derives nothing and cannot
// be admitted into the Generated Vector (`admitted.ts`).
//
// Computed once per definition OBJECT and kept, as the card's Op profile is
// (`generatedVector/profile.ts`): a definition does not change between two
// positions, and a test that swaps one in gets a reading of what it swapped
// in.

import type { CardDefinition } from "../../../cards/types";
import { LAND_ENTERS_RULES } from "./landEnters";
import type { CapabilityRelation, CapabilityRule, UnreadShape } from "./types";

export {
    CAPABILITY_RELATIONS,
    type CapabilityRelation,
    type CapabilityRule,
    type RuleReading,
    type UnreadShape,
} from "./types";

/** An unread shape, with the rule that reported it. */
export interface UnreadCapabilityShape extends UnreadShape {
    readonly capability: string;
    readonly relation: CapabilityRelation;
}

/** Everything the derivator reads off one definition. Both lists are in
 *  `CAPABILITY_RULES` order; a Capability appears at most once in each. */
export interface DerivedCapabilities {
    readonly provides: readonly string[];
    readonly requires: readonly string[];
    readonly unread: readonly UnreadCapabilityShape[];
}

/** Every rule the derivator runs, in a fixed order. */
export const CAPABILITY_RULES: readonly CapabilityRule[] = [
    ...LAND_ENTERS_RULES,
];

/** The key of one rule: `<capability>.<relation>` — also the item a
 *  Generated Vector column carries for it. */
export function capabilityRuleKey(
    capability: string,
    relation: CapabilityRelation
): string {
    return `${capability}.${relation}`;
}

const cache = new WeakMap<CardDefinition, DerivedCapabilities>();

/** The Capabilities `def` provides and requires, and what could not be read. */
export function capabilitiesOf(def: CardDefinition): DerivedCapabilities {
    let derived = cache.get(def);
    if (!derived) {
        const provides: string[] = [];
        const requires: string[] = [];
        const unread: UnreadCapabilityShape[] = [];
        for (let r = 0; r < CAPABILITY_RULES.length; r++) {
            const rule = CAPABILITY_RULES[r];
            const reading = rule.read(def);
            if (reading.fires) {
                const into = rule.relation === "provides" ? provides : requires;
                if (!into.includes(rule.capability)) into.push(rule.capability);
            }
            for (let u = 0; u < reading.unread.length; u++) {
                const shape = reading.unread[u];
                unread.push({
                    capability: rule.capability,
                    relation: rule.relation,
                    ...shape,
                });
            }
        }
        derived = { provides, requires, unread };
        cache.set(def, derived);
    }
    return derived;
}
