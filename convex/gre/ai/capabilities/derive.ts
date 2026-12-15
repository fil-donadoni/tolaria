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
// Rules live under `rules/`, one row (or one cluster sharing a reading) to a
// file, and are listed in `CAPABILITY_RULES` in registry order. Every
// UNBOUNDED registry row has a rule on both sides; a bounded row
// (`reanimatable-mv-2` and its kin) stays the draft Bot's (ADR 0192,
// Decision 3) and derives nothing (`__tests__/ruleCoverage.bot.test.ts`). A row
// with no rule cannot be admitted into the Generated Vector (`admitted.ts`).
//
// A MAGNITUDE rides beside a provided row that declares one
// (`CapabilityRow.magnitude`): the provider's mana value, the tokens it
// makes. The rule reads it; the row states the fact and the magnitude how
// much, and no rule compares either with a number (`__tests__/
// ruleSource.bot.test.ts`).
//
// Computed once per definition OBJECT and kept, as the card's Op profile is
// (`generatedVector/profile.ts`): a definition does not change between two
// positions, and a test that swaps one in gets a reading of what it swapped
// in.

import { CAPABILITY_REGISTRY } from "../../../cards/capabilityRegistry";
import type { ExpandedCardDefinition } from "../../../cards/types";
import { BIG_ARTIFACT_RULES, CHEAP_ARTIFACT_RULES } from "./rules/artifacts";
import { GO_WIDE_RULES, SACRIFICE_FODDER_RULES } from "./rules/bodies";
import {
    CHEAT_TARGET_RULES,
    VALUE_ON_ATTACK_RULES,
    VALUE_ON_DEATH_RULES,
    VALUE_ON_ETB_RULES,
} from "./rules/cheats";
import { DISCARD_OUTLET_RULES, SELF_MILLS_RULES } from "./rules/graveyardFuel";
import { LAND_ENTERS_RULES } from "./rules/landEnters";
import { LANDS_IN_GRAVEYARD_RULES } from "./rules/landsInGraveyard";
import { REANIMATABLE_RULES } from "./rules/reanimatable";
import { imperativeBodiesOf } from "./rules/sites";
import { CHEAP_SPELL_RULES, VALUE_ON_CAST_RULES } from "./rules/spells";
import type {
    CapabilityAsk,
    CapabilityRelation,
    CapabilityRule,
    SupplyZone,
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
    /** The magnitude of each Capability in `provides`, same order; null for a
     *  row that declares none. */
    readonly magnitudes: readonly (number | null)[];
    /** Where the card supplies each Capability in `provides` from, same order;
     *  null for a row read by zone alone (`ProvidesReading.worksFrom`). */
    readonly homes: readonly (SupplyZone | null)[];
    readonly requires: readonly string[];
    /** What the card asks of each Capability in `requires`, same order. */
    readonly asks: readonly CapabilityAsk[];
    readonly unread: readonly UnreadCapabilityShape[];
    /** The card's bodies NO rule can read — an imperative closure with no
     *  Effect Script beside it — named once for the card, not once per
     *  rule. */
    readonly opaque: readonly UnreadShape[];
}

/** Every rule the derivator runs, in registry order. */
export const CAPABILITY_RULES: readonly CapabilityRule[] = [
    ...REANIMATABLE_RULES,
    ...SELF_MILLS_RULES,
    ...DISCARD_OUTLET_RULES,
    ...CHEAT_TARGET_RULES,
    ...VALUE_ON_ETB_RULES,
    ...VALUE_ON_ATTACK_RULES,
    ...VALUE_ON_DEATH_RULES,
    ...VALUE_ON_CAST_RULES,
    ...CHEAP_ARTIFACT_RULES,
    ...BIG_ARTIFACT_RULES,
    ...CHEAP_SPELL_RULES,
    ...GO_WIDE_RULES,
    ...SACRIFICE_FODDER_RULES,
    ...LAND_ENTERS_RULES,
    ...LANDS_IN_GRAVEYARD_RULES,
];

/** The key of one rule: `<capability>.<relation>` — also the item a
 *  Generated Vector column carries for it. */
export function capabilityRuleKey(
    capability: string,
    relation: CapabilityRelation
): string {
    return `${capability}.${relation}`;
}

/** The registry's declared magnitude per row, read once. */
const MAGNITUDE_OF: ReadonlyMap<string, string> = new Map(
    CAPABILITY_REGISTRY.flatMap((row) =>
        row.magnitude === null ? [] : [[row.id, row.magnitude] as const]
    )
);

/** The item a provided row's magnitude is counted under —
 *  `reanimatable.provides.mana-value` — or null for a row that declares none
 *  (`CapabilityRow.magnitude`). A column of its own in the `cap` family,
 *  beside the row's unit count. */
export function capabilityMagnitudeKey(capability: string): string | null {
    const magnitude = MAGNITUDE_OF.get(capability);
    return magnitude === undefined
        ? null
        : `${capabilityRuleKey(capability, "provides")}.${magnitude}`;
}

let rulesOverride: readonly CapabilityRule[] | undefined;

/** The rules the derivator runs: `CAPABILITY_RULES`, unless a test has
 *  swapped others in (`withCapabilityRules`). */
export function capabilityRules(): readonly CapabilityRule[] {
    return rulesOverride ?? CAPABILITY_RULES;
}

let cache = new WeakMap<ExpandedCardDefinition, DerivedCapabilities>();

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
export function capabilitiesOf(
    def: ExpandedCardDefinition
): DerivedCapabilities {
    let derived = cache.get(def);
    if (!derived) {
        const provides: string[] = [];
        const magnitudes: (number | null)[] = [];
        const homes: (SupplyZone | null)[] = [];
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
                    magnitudes.push(reading.magnitude ?? null);
                    homes.push(reading.worksFrom ?? null);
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
        derived = {
            provides,
            magnitudes,
            homes,
            requires,
            asks,
            unread,
            opaque: imperativeBodiesOf(def),
        };
        cache.set(def, derived);
    }
    return derived;
}
