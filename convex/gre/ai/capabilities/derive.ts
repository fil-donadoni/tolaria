// The Capability derivator (ADR 0192, Decisions 1–3 and 7): a card definition
// in, the Capabilities it PROVIDES and REQUIRES out — read off its structured
// fields (types, Effect Script Ops, Trigger Heads), never off its name, its id
// or its Oracle text.
//
// ONE RULE PER ROW AND SIDE. A rule (`CapabilityRule`) reads one side of one
// Capability Registry row (`convex/cards/capabilityRegistry.ts`, the name
// authority) and answers two things: whether the card is tagged — on the
// requires side with what it asks, the zone it functions from and the zone it
// reads its provider in — and which of its shapes the rule could NOT read. An
// unread shape is named with the site it sits on and the reason, never guessed
// into a tag: a trigger whose filter is a closure (no Trigger Head) is
// reported, not counted.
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
import type {
    CapabilityAsk,
    CapabilityRelation,
    CapabilityRule,
    UnreadShape,
} from "./types";

export {
    CAPABILITY_RELATIONS,
    type CapabilityAsk,
    type CapabilityRelation,
    type CapabilityRule,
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
    /** What the card asks of each Capability in `requires`, same order. */
    readonly asks: readonly CapabilityAsk[];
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

let rulesOverride: readonly CapabilityRule[] | undefined;

/** The rules the derivator runs: `CAPABILITY_RULES`, unless a test has
 *  swapped others in (`withCapabilityRules`). */
export function capabilityRules(): readonly CapabilityRule[] {
    return rulesOverride ?? CAPABILITY_RULES;
}

let cache = new WeakMap<CardDefinition, DerivedCapabilities>();

/**
 * Runs `fn` with `rules` in place of the committed ones, then puts them back.
 * The seam a test reads a rule of its own through. Not for product code, and
 * always OUTSIDE `withAdmittedCapabilities`, which checks its rows against
 * the rules in force when it is entered.
 */
export function withCapabilityRules<T>(
    rules: readonly CapabilityRule[],
    fn: () => T
): T {
    const before = rulesOverride;
    rulesOverride = rules;
    cache = new WeakMap();
    try {
        return fn();
    } finally {
        rulesOverride = before;
        cache = new WeakMap();
    }
}

/** The Capabilities `def` provides and requires, and what could not be read. */
export function capabilitiesOf(def: CardDefinition): DerivedCapabilities {
    let derived = cache.get(def);
    if (!derived) {
        const provides: string[] = [];
        const requires: string[] = [];
        const asks: CapabilityAsk[] = [];
        const rules = capabilityRules();
        const unread: UnreadCapabilityShape[] = [];
        for (let r = 0; r < rules.length; r++) {
            const rule = rules[r];
            let shapes: readonly UnreadShape[];
            if (rule.relation === "provides") {
                const reading = rule.read(def);
                shapes = reading.unread;
                if (reading.fires && !provides.includes(rule.capability)) {
                    provides.push(rule.capability);
                }
            } else {
                const reading = rule.read(def);
                shapes = reading.unread;
                if (reading.fires && !requires.includes(rule.capability)) {
                    requires.push(rule.capability);
                    asks.push(reading.asks);
                }
            }
            for (let u = 0; u < shapes.length; u++) {
                const shape = shapes[u];
                unread.push({
                    capability: rule.capability,
                    relation: rule.relation,
                    ...shape,
                });
            }
        }
        derived = { provides, requires, asks, unread };
        cache.set(def, derived);
    }
    return derived;
}
