// The Capability derivator (ADR 0192, Decisions 1–3 and 7): a card definition
// in, the Capabilities it MEETS and NEEDS out — read off its structured
// fields (types, Effect Script Ops, Trigger Heads), never off its name, its id
// or its Oracle text.
//
// ONE RULE PER FAMILY AND ROLE (ADR 0192 Amendment I, point 4). A rule
// (`CapabilityRule`) reads one role of one family of `CAPABILITY_FAMILIES`
// (`convex/cards/capabilityRegistry.ts`, the name authority) — the card that
// needs the other side, or the card that meets it; `ruleSide` names the
// enabler or payoff side that is — and answers two things: which of the
// family's variants the card is tagged with — a needing card with what it
// asks, the zone it functions from and the zone it reads the meeting card in
// — and which of its shapes the rule could NOT read. A tag is a GOAL KEY: the
// family, or `<family>.<variant>` (`capabilityGoalKey`). An unread shape is
// named with the site it sits on and the reason, never guessed into a tag: a
// trigger whose filter is a closure (no Trigger Head) is reported, not
// counted.
//
// Rules live under `rules/`, one family (or one cluster sharing a reading) to
// a file, and are listed in `CAPABILITY_RULES` in family order. A family whose
// rule is not yet rewritten runs the readings of the registry rows it
// replaces, each wrapped as one variant (`rules/wrap.ts`). Every family has a
// rule for both roles; a bounded registry row (`reanimatable-mv-2` and its
// kin) is retired from derivation and stays the draft Bot's (ADR 0192,
// Decision 3) (`__tests__/ruleCoverage.bot.test.ts`). A goal with no rule
// cannot be admitted into the Generated Vector (`admitted.ts`).
//
// A MAGNITUDE rides beside a met goal whose family declares one
// (`CapabilityFamily.magnitude`): the meeting card's mana value, its strength in play, the tokens it
// makes. The rule reads it; the goal states the fact and the magnitude how
// much, and no rule compares either with a number (`__tests__/
// ruleSource.bot.test.ts`). An enabler's QUANTITIES ride the same way where
// its family reads them (`CapabilityFamily.quantities`, Amendment I, point
// 6): the cards it moves, whether they are chosen, whether it acts again.
//
// Computed once per definition OBJECT and kept, as the card's Op profile is
// (`generatedVector/profile.ts`): a definition does not change between two
// positions, and a test that swaps one in gets a reading of what it swapped
// in.

import {
    CAPABILITY_GOALS,
    capabilityGoal,
    capabilityGoalKey,
    familyGoals,
    goalMeetingSide,
    goalNeedingSide,
} from "../../../cards/capabilityRegistry";
import type { ExpandedCardDefinition } from "../../../cards/types";
import { AGGRO_RULES } from "./rules/aggro";
import { ARTIFACT_COUNT_RULES } from "./rules/artifacts";
import { GO_WIDE_RULES, SACRIFICE_FODDER_RULES } from "./rules/bodies";
import { CHEAT_RULES, TRIGGER_RULES } from "./rules/cheats";
import { DIRECT_DAMAGE_RULES } from "./rules/directDamage";
import { DISCARD_RULES } from "./rules/graveyardFuel";
import { HATE_RULES } from "./rules/hate";
import { IN_GRAVEYARD_RULES } from "./rules/inGraveyard";
import { LAND_ENTERS_RULES } from "./rules/landEnters";
import { MASS_REMOVAL_RULES } from "./rules/massRemoval";
import { RAMP_RULES } from "./rules/ramp";
import { REMOVAL_RULES } from "./rules/removal";
import { imperativeBodiesOf } from "./rules/sites";
import { CHEAP_SPELL_RULES, SPELLS_CAST_RULES } from "./rules/spells";
import { wrappedFamilyRules } from "./rules/wrap";
import {
    HATE_ROLE,
    ruleSide,
    type CapabilityAsk,
    type CapabilityReadingRole,
    type CapabilityRelation,
    type CapabilityRule,
    type EnablerQuantities,
    type HateRule,
    type SupplyZone,
    type UnreadShape,
} from "./types";

export { HATE_RULES } from "./rules/hate";
export {
    CAPABILITY_RELATIONS,
    HATE_ROLE,
    ruleGoalsOn,
    ruleSide,
    type CapabilityAsk,
    type CapabilityReadingRole,
    type CapabilityRelation,
    type CapabilityRole,
    type CapabilityRule,
    type EnablerQuantities,
    type HateRule,
    type UnreadShape,
} from "./types";

/** An unread shape, with the rule that reported it: its family and the side
 *  that rule reads (`ruleSide`), or the hate role. Which variant it hides is
 *  what could not be read. */
export interface UnreadCapabilityShape extends UnreadShape {
    readonly family: string;
    readonly relation: CapabilityReadingRole;
}

/** Everything the derivator reads off one definition. Both lists hold goal
 *  keys (`capabilityGoalKey`), in `CAPABILITY_RULES` order, variants in the
 *  order the rule reads them; a goal appears at most once in each. */
export interface DerivedCapabilities {
    /** The goals the card MEETS for a deck-mate that needs them — on the
     *  side its family is not stated on (`goalMeetingSide`). */
    readonly meets: readonly string[];
    /** The magnitude of each Capability in `meets`, same order; null for a
     *  row that declares none. */
    readonly magnitudes: readonly (number | null)[];
    /** Where the card supplies each Capability in `meets` from, same order;
     *  null for a row read by zone alone (`MeetsReading.worksFrom`). */
    readonly homes: readonly (SupplyZone | null)[];
    /** How much the card gives each Capability in `meets`, same order; null
     *  for a goal whose family reads no quantities
     *  (`CapabilityFamily.quantities`). */
    readonly quantities: readonly (EnablerQuantities | null)[];
    /** The Capabilities the card NEEDS from its deck-mates — on the side its
     *  row is stated on (`needingSide`). */
    readonly needs: readonly string[];
    /** What the card asks of each Capability in `needs`, same order. */
    readonly asks: readonly CapabilityAsk[];
    /** The goals the card DENIES to the other deck (the hate role, ADR 0192
     *  Amendment I, point 5), in `HATE_RULES` order. */
    readonly hates: readonly string[];
    readonly unread: readonly UnreadCapabilityShape[];
    /** The card's bodies NO rule can read — an imperative closure with no
     *  Effect Script beside it — named once for the card, not once per
     *  rule. */
    readonly opaque: readonly UnreadShape[];
}

/** Every rule the derivator runs, in family order (`CAPABILITY_FAMILIES`). */
export const CAPABILITY_RULES: readonly CapabilityRule[] = [
    ...IN_GRAVEYARD_RULES,
    ...CHEAT_RULES,
    ...TRIGGER_RULES,
    ...DISCARD_RULES,
    ...wrappedFamilyRules("land-enters", LAND_ENTERS_RULES),
    ...RAMP_RULES,
    ...SPELLS_CAST_RULES,
    ...ARTIFACT_COUNT_RULES,
    ...wrappedFamilyRules("cheap-spell", CHEAP_SPELL_RULES),
    ...wrappedFamilyRules("go-wide", GO_WIDE_RULES),
    ...wrappedFamilyRules("sacrifice-fodder", SACRIFICE_FODDER_RULES),
    ...REMOVAL_RULES,
    ...DIRECT_DAMAGE_RULES,
    ...MASS_REMOVAL_RULES,
    ...AGGRO_RULES,
];

/** The key of one side of a goal: `<goal>.<enabler|payoff>` — the question a
 *  Capability Sample asks, and the item a Generated Vector column carries for
 *  it. */
export function capabilityRuleKey(
    goal: string,
    relation: CapabilityRelation
): string {
    return `${goal}.${relation}`;
}

/** The item a met goal's magnitude is counted under, on the side that meets
 *  it — `cheat.creature-from-graveyard.payoff.strength` — or null for a
 *  goal whose family declares none (`CapabilityFamily.magnitude`). A column
 *  of its own in the `cap` family, beside the goal's unit count. */
export function capabilityMagnitudeKey(goal: string): string | null {
    const magnitude = capabilityGoal(goal)?.family.magnitude ?? null;
    return magnitude === null
        ? null
        : `${capabilityRuleKey(goal, goalMeetingSide(goal))}.${magnitude}`;
}

/** The items a met goal's enabler quantities are counted under, on the
 *  side that meets it — `in-graveyard.land.enabler.cards` — one per quantity
 *  its family reads (`CapabilityFamily.quantities`), in declaration order;
 *  empty for a family that reads none. Columns of their own in the `cap`
 *  family, beside the goal's unit count. */
export function capabilityQuantityKeys(goal: string): readonly string[] {
    let keys = QUANTITY_KEYS.get(goal);
    if (keys === undefined) {
        const quantities = capabilityGoal(goal)?.family.quantities ?? [];
        const side = capabilityRuleKey(goal, goalMeetingSide(goal));
        keys = quantities.map((quantity) => `${side}.${quantity}`);
        QUANTITY_KEYS.set(goal, keys);
    }
    return keys;
}

const QUANTITY_KEYS = new Map<string, readonly string[]>();

/** Every key a rule of `rules` can tag: each goal of its family, on the side
 *  the rule reads — in rule order. */
export function capabilityRuleKeys(
    rules: readonly CapabilityRule[] = capabilityRules()
): string[] {
    const out: string[] = [];
    for (let r = 0; r < rules.length; r++) {
        const rule = rules[r];
        const side = ruleSide(rule);
        const goals = familyGoalKeys(rule.family);
        for (let g = 0; g < goals.length; g++) {
            const key = capabilityRuleKey(goals[g], side);
            if (!out.includes(key)) out.push(key);
        }
    }
    return out;
}

/** Every key a hate rule can tag: each goal of its family, as
 *  `<goal>.hate` — in `HATE_RULES` order. */
export function capabilityHateKeys(
    rules: readonly HateRule[] = hateRules()
): string[] {
    return rules.flatMap((rule) =>
        familyGoalKeys(rule.family).map((goal) => `${goal}.${HATE_ROLE}`)
    );
}

/** The goal keys of `family`, in declaration order. */
export function familyGoalKeys(family: string): string[] {
    return familyGoals(family).map((goal) => goal.key);
}

let rulesOverride: readonly CapabilityRule[] | undefined;
let hateOverride: readonly HateRule[] | undefined;

/** The rules the derivator runs: `CAPABILITY_RULES`, unless a test has
 *  swapped others in (`withCapabilityRules`). */
export function capabilityRules(): readonly CapabilityRule[] {
    return rulesOverride ?? CAPABILITY_RULES;
}

/** The hate rules the derivator runs: `HATE_RULES`, unless a test has
 *  swapped others in (`withCapabilityRules`). */
export function hateRules(): readonly HateRule[] {
    return hateOverride ?? HATE_RULES;
}

let cache = new WeakMap<ExpandedCardDefinition, DerivedCapabilities>();

/**
 * Runs `fn` with `rules` in place of the committed ones, and `hate` in place
 * of the hate rules (none unless given), then puts them back.
 * The seam a test reads a rule of its own through. Not for product code, and
 * always OUTSIDE `withAdmittedCapabilities`, which checks its rows against
 * the rules in force when it is entered.
 */
export function withCapabilityRules<T>(
    rules: readonly CapabilityRule[],
    fn: () => T,
    hate: readonly HateRule[] = []
): T {
    const before = rulesOverride;
    const hateBefore = hateOverride;
    rulesOverride = rules;
    hateOverride = hate;
    cache = new WeakMap();
    try {
        return fn();
    } finally {
        rulesOverride = before;
        hateOverride = hateBefore;
        cache = new WeakMap();
    }
}

/** The Capabilities `def` meets and needs, and what could not be read. */
export function capabilitiesOf(
    def: ExpandedCardDefinition
): DerivedCapabilities {
    let derived = cache.get(def);
    if (!derived) {
        const meets: string[] = [];
        const magnitudes: (number | null)[] = [];
        const homes: (SupplyZone | null)[] = [];
        const quantities: (EnablerQuantities | null)[] = [];
        const needs: string[] = [];
        const asks: CapabilityAsk[] = [];
        const rules = capabilityRules();
        const unread: UnreadCapabilityShape[] = [];
        for (let r = 0; r < rules.length; r++) {
            const rule = rules[r];
            let shapes: readonly UnreadShape[];
            if (rule.role === "meets") {
                const reading = rule.read(def);
                shapes = reading.unread;
                for (let v = 0; v < reading.variants.length; v++) {
                    const goal = capabilityGoalKey(
                        rule.family,
                        reading.variants[v]
                    );
                    if (meets.includes(goal)) continue;
                    meets.push(goal);
                    magnitudes.push(reading.magnitude ?? null);
                    homes.push(reading.worksFrom ?? null);
                    quantities.push(reading.quantities?.[v] ?? null);
                }
            } else {
                const reading = rule.read(def);
                shapes = reading.unread;
                for (let n = 0; n < reading.needs.length; n++) {
                    const need = reading.needs[n];
                    const goal = capabilityGoalKey(rule.family, need.variant);
                    if (needs.includes(goal)) continue;
                    needs.push(goal);
                    asks.push(need.asks);
                }
            }
            for (let u = 0; u < shapes.length; u++) {
                const shape = shapes[u];
                unread.push({
                    family: rule.family,
                    relation: ruleSide(rule),
                    ...shape,
                });
            }
        }
        const hates: string[] = [];
        const hating = hateRules();
        for (let r = 0; r < hating.length; r++) {
            const rule = hating[r];
            const reading = rule.read(def);
            for (let v = 0; v < reading.variants.length; v++) {
                hates.push(capabilityGoalKey(rule.family, reading.variants[v]));
            }
            for (let u = 0; u < reading.unread.length; u++) {
                unread.push({
                    family: rule.family,
                    relation: HATE_ROLE,
                    ...reading.unread[u],
                });
            }
        }
        derived = {
            meets,
            magnitudes,
            homes,
            quantities,
            needs,
            asks,
            hates,
            unread,
            opaque: imperativeBodiesOf(def),
        };
        cache.set(def, derived);
    }
    return derived;
}

/** What `derived` tags, on its sides — enabler and payoff, each in goal
 *  order (`CAPABILITY_GOALS`): the form the generated file, the samples and
 *  the layer speak. */
export function derivedSides(derived: DerivedCapabilities): {
    enabler: string[];
    payoff: string[];
} {
    const out = { enabler: [] as string[], payoff: [] as string[] };
    for (let i = 0; i < derived.meets.length; i++) {
        const goal = derived.meets[i];
        out[goalMeetingSide(goal)].push(goal);
    }
    for (let i = 0; i < derived.needs.length; i++) {
        const goal = derived.needs[i];
        const side = out[goalNeedingSide(goal)];
        if (!side.includes(goal)) side.push(goal);
    }
    out.enabler.sort(byGoalOrder);
    out.payoff.sort(byGoalOrder);
    return out;
}

/** Declaration order of two goal keys. */
function byGoalOrder(a: string, b: string): number {
    return GOAL_ORDER.get(a)! - GOAL_ORDER.get(b)!;
}

const GOAL_ORDER: ReadonlyMap<string, number> = new Map(
    CAPABILITY_GOALS.map((goal, i) => [goal.key, i] as const)
);
