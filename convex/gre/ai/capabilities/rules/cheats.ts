// The `cheat` and `trigger` families (ADR 0192 Amendment I, point 4). Both
// read ONE shape — a script that puts onto the battlefield a card it picked
// in hand, library or graveyard, or found there by a walk or a reveal (every
// creature card of a graveyard, exiled from it first or not: Living End) — split by what the script does with the
// card afterwards (ADR 0192, Decision 3: each side states what the enabler's
// own text checks).
//
// `cheat` — one rule, its variants WHAT by WHERE FROM (`CAPABILITY_FAMILIES`:
// creature, artifact or nonland permanent card, from hand, library or
// graveyard).
//
//   * ENABLER — a card put onto the battlefield with its mana cost unpaid
//     (Reanimate, Show and Tell, Natural Order, Tinker), whatever the same
//     script does to it after: sacrificed or exiled at end of turn, or at
//     once (Sneak Attack, Goryo's Vengeance, Flash), by the owner's ruling of
//     2026-12-17. Its pick is read as the first variant of its zone whose card
//     types hold every nonland permanent type the pick lets through (Animate
//     Dead's creature card, Tinker's artifact card, Show and Tell's "artifact,
//     creature, enchantment, or land" a permanent). A pick of lands only is
//     `land-enters`'s; a cheat that takes its card away again also enables
//     the `trigger` family. A ceiling on the pick (a mana-value bound) has to
//     be above the mana its controller could pay by then, else the card is
//     tutored at its price, not cheated over the top (Goblin Engineer, Green
//     Sun's Zenith against Unearth), by the owner's rulings of 2026-12-17.
//   * PAYOFF — a card of the variant's kind (CR 110.4; a land has no mana
//     cost to cheat, CR 202.1b) that is strong once in play, or that cannot
//     be read whole (`strengthInPlay`), that costs more than the cheapest
//     cheat, with its strength as the magnitude,
//     and that stays in the zone the cheat reads it in: one with a trigger
//     functioning from the graveyard that moves the card itself out again
//     (Worldspine Wurm, Emrakul, the Aeons Torn) is never there when a
//     reanimation spell looks, and pays off no graveyard variant.
//
// `trigger` — one rule, each variant a filter on the EVENT a permanent's own
// trigger pays on. The payoff is read off the Trigger Head on the card's own
// event, or off a keyword that is one (undying, persist); a written trigger
// on that event with no head keeps its subject in a closure: it is reported
// unread, never guessed.
//
//   * `enters` — ENABLER: the card is put in and taken away again (Sneak
//     Attack, Flash), or a permanent is exiled and returned by the same script
//     (a flicker, CR 603.6a: it re-enters). PAYOFF: a permanent card with a
//     triggered ability on its own arrival.
//   * `attacks` — ENABLER: the card is put in for a moment and given
//     haste (CR 702.10), so it attacks once before it goes — the Sneak
//     Attack shape. PAYOFF: a creature card with a triggered ability on its
//     own attack (CR 508.3a; annihilator, CR 702.86).
//   * `leaves` — ENABLER: every `dies` enabler, and a cheat that takes its
//     card away again by any means, a flicker, or a bounce of its
//     controller's own permanent (CR 603.6c: it leaves the battlefield).
//     PAYOFF: a permanent card with a triggered ability on its own departure
//     to any zone.
//   * `dies` — ENABLER: the controller sacrifices its own other permanents
//     (an outlet, a sacrifice cost, CR 701.21), or a cheat takes the card
//     away again into a graveyard (a sacrifice at end of turn). A flicker, an
//     exile or a bounce only make it leave (CR 700.4: it dies only into a
//     graveyard). PAYOFF: a permanent card with a triggered ability on its
//     own death or departure to a graveyard (CR 603.6c) — a trigger on its
//     departure to any zone among them.

import {
    CHEAPEST_CHEAT_MANA_VALUE,
    familyVariantFilters,
    type CapabilityVariantFilter,
} from "../../../../cards/capabilityRegistry";
import { liveKeywordTriggerInstances } from "../../../../cards/abilities/liveKeywordTriggers";
import type {
    ExpandedCardDefinition,
    ManaCost,
    TriggeredAbility,
} from "../../../../cards/types";
import type {
    CapabilityAsk,
    CapabilityRule,
    FamilyMeetsReading,
    FamilyNeedsReading,
    UnreadShape,
    VariantNeed,
} from "../types";
import {
    actsOnSource,
    asList,
    bouncesOwnPermanent,
    fields,
    filtersLands,
    freeCastsOf,
    graveyardGuises,
    hasType,
    hastedPlacement,
    linkedReturnsOf,
    manaValueOf,
    NONLAND_PERMANENT_TYPES,
    OPPONENTS_CARD,
    ownSacrificesOf,
    passesNonlandPermanent,
    passesType,
    placementsOf,
    removalOf,
    type Removal,
} from "./reads";
import { scriptedSitesOf, triggersOn, type ScriptedSite } from "./sites";
import { strengthInPlay } from "./strength";
import { isEtbAbility } from "../../triggerHead";

/** One cheat a script performs: where the card comes from and what happens
 *  to it after. */
interface Cheat {
    readonly site: ScriptedSite;
    readonly from: CheatZone;
    /** How the script takes the card away again; null when it stays. */
    readonly removal: Removal | null;
    readonly hasted: boolean;
    readonly filter: unknown;
}

/** The zones a cheat takes its card from. */
type CheatZone = "hand" | "library" | "graveyard";

/** Every zone a cheat takes its card from. */
const CHEAT_ZONES: readonly CheatZone[] = ["hand", "library", "graveyard"];

/** Every pick from hand, library or graveyard a site puts onto the
 *  battlefield, when a nonland permanent can pass the pick and it is no pick
 *  of lands only. */
function cheatsOf(def: ExpandedCardDefinition): Cheat[] {
    const out: Cheat[] = [];
    const siteList = scriptedSitesOf(def);
    for (let siteAt = 0; siteAt < siteList.length; siteAt++) {
        const site = siteList[siteAt];
        const placementList = placementsOf(site);
        for (
            let placementAt = 0;
            placementAt < placementList.length;
            placementAt++
        ) {
            const placement = placementList[placementAt];
            const from = CHEAT_ZONES.find((zone) => zone === placement.from);
            if (from === undefined) continue;
            if (!passesNonlandPermanent(placement.filter)) continue;
            if (filtersLands(placement.filter)) continue;
            out.push({
                site,
                from,
                removal: removalOf(site, placement),
                hasted: hastedPlacement(site, placement),
                filter: placement.filter,
            });
        }
    }
    // A card an ability of its own exiled first (Emperor of Bones).
    const linked = linkedReturnsOf(siteList);
    for (let i = 0; i < linked.length; i++) {
        const { site, filter, refs } = linked[i];
        const from = CHEAT_ZONES.find((zone) => zone === linked[i].from);
        if (from === undefined || !passesNonlandPermanent(filter)) continue;
        if (!putsLinkedIn(site) || filtersLands(filter)) continue;
        const placement = { from, filter, refs, flickered: false };
        out.push({
            site,
            from,
            removal: removalOf(site, placement),
            hasted: hastedPlacement(site, placement),
            filter,
        });
    }
    return out;
}

/** The zone a free cast is read from: where its card was picked, an
 *  opponent's card as one off a library (ADR 0192, Amendment V). */
function freeCastZone(from: string | undefined): CheatZone | undefined {
    if (from === OPPONENTS_CARD) return "library";
    return CHEAT_ZONES.find((zone) => zone === from);
}

/** Every card a site casts or plays without paying its mana cost (CR 118.9),
 *  from hand, library or graveyard, when a nonland permanent can pass the
 *  pick and it is no pick of lands only. The card stays: nothing in the
 *  cast takes it away again. */
function freeCheatsOf(def: ExpandedCardDefinition): Cheat[] {
    const out: Cheat[] = [];
    const siteList = scriptedSitesOf(def);
    for (let siteAt = 0; siteAt < siteList.length; siteAt++) {
        const site = siteList[siteAt];
        const casts = freeCastsOf(site, siteList);
        for (let i = 0; i < casts.length; i++) {
            const from = freeCastZone(casts[i].from);
            const { filter } = casts[i];
            if (from === undefined || !passesNonlandPermanent(filter)) continue;
            if (filtersLands(filter)) continue;
            out.push({ site, from, removal: null, hasted: false, filter });
        }
    }
    // A permission of the permanent's to cast spells from hand without paying
    // their mana costs (CR 118.9, 601.3): Aluren, Dracogenesis.
    (def.staticEffects ?? []).forEach((effect, i) => {
        if (effect.kind !== "cast-permission") return;
        if (effect.withoutPayingManaCost !== true) return;
        const { filter } = effect;
        if (!passesNonlandPermanent(filter) || filtersLands(filter)) return;
        const site: ScriptedSite = {
            site: `staticEffects[${i}]`,
            ops: [],
            targets: [],
            targetsByOp: new Map(),
            home: "battlefield",
            suppliesFrom: "battlefield",
        };
        out.push({ site, from: "hand", removal: null, hasted: false, filter });
    });
    return out;
}

/** Whether a site puts a card exiled with its source onto the battlefield. */
function putsLinkedIn(site: ScriptedSite): boolean {
    return site.ops
        .map(fields)
        .some(
            (f) =>
                f.op === "moveZone" &&
                f.to === "battlefield" &&
                fields(f.target).exiledWithSource === true
        );
}

/** The highest mana value a pick lets through: a number its text fixes, `"X"`
 *  for the X its spell or ability paid, or null when nothing bounds it, or
 *  only what happens in play does (the card sacrificed, a power, counters). */
function ceilingOf(filter: unknown): number | "X" | null {
    const f = fields(filter);
    const { manaValueAtMost, manaValueEquals, manaCostEquals } = f;
    const bounds = [manaValueAtMost, manaValueEquals, fields(f.mvFilter).max];
    for (let i = 0; i < bounds.length; i++) {
        const bound = bounds[i];
        if (typeof bound === "number") return bound;
        if (bound === "X" || fields(bound).X === true) return "X";
    }
    if (manaCostEquals === undefined) return null;
    const costs = asList(manaCostEquals as ManaCost | readonly ManaCost[]);
    return Math.max(...costs.map((cost) => manaValueOf({ manaCost: cost })));
}

/** The mana the card's controller can pay by the time `site` does its work,
 *  one land a turn: what the card costs, or the ability if it costs more, and
 *  one more for a turn gone by — a creature that taps for its ability
 *  (CR 302.6), a trigger on anything but the card's arrival. */
function manaByThen(def: ExpandedCardDefinition, site: ScriptedSite): number {
    const own = manaValueOf(def);
    const abilities = def.activatedAbilities ?? [];
    const at = abilities.findIndex(
        (_, i) => site.site === `activatedAbilities[${i}]`
    );
    if (at >= 0) {
        const { mana, tap } = abilities[at].cost;
        const waits = tap === true && hasType(def, "Creature") ? 1 : 0;
        return Math.max(own + waits, manaValueOf({ manaCost: mana }));
    }
    return site.head !== undefined && site.home === "battlefield"
        ? own + 1
        : own;
}

/** Whether a cheat finds no more than its controller could pay for at that
 *  point of the game — up to the X paid for it (Green Sun's Zenith), or up to
 *  a mana value within reach by then (Goblin Engineer): it tutors the card,
 *  it does not go over the top. The owner's rulings of 2026-12-17. */
function onlyTutors(def: ExpandedCardDefinition, cheat: Cheat): boolean {
    const ceiling = ceilingOf(cheat.filter);
    if (ceiling === null) return false;
    return ceiling === "X" || ceiling <= manaByThen(def, cheat.site);
}

function isPermanentCard(def: ExpandedCardDefinition): boolean {
    return (
        hasType(def, "Land") ||
        NONLAND_PERMANENT_TYPES.some((t) => hasType(def, t))
    );
}

/** Every trigger on `event` that carries no Trigger Head, unless `readable`
 *  says another structured field already tells what it fires on. */
export function headlessOn(
    def: ExpandedCardDefinition,
    event: string,
    reason: string,
    readable: (ability: TriggeredAbility) => boolean = () => false
): UnreadShape[] {
    const out: UnreadShape[] = [];
    (def.triggeredAbilities ?? []).forEach((ability, i) => {
        if (ability.head || ability.headless || !triggersOn(ability, event)) {
            return;
        }
        if (readable(ability)) return;
        out.push({ site: `triggeredAbilities[${i}]`, reason });
    });
    return out;
}

// --- cheat -----------------------------------------------------------------

const FAMILY = "cheat";

/** The family's variants, as the registry declares them: id and filter. */
const VARIANTS = familyVariantFilters(FAMILY);

/** Ops that take the card they act on out of its graveyard. */
const LEAVING_OPS: ReadonlySet<string> = new Set([
    "moveZone",
    "exile",
    "exileSelf",
    "shuffleSelfIntoLibrary",
    "returnSelfToHand",
]);

/** Whether a triggered ability of the card, functioning from its graveyard,
 *  moves the card itself out again. */
function leavesGraveyardByItself(def: ExpandedCardDefinition): boolean {
    const sites = scriptedSitesOf(def);
    return (def.triggeredAbilities ?? []).some((ability, i) => {
        if (ability.zone !== "graveyard") return false;
        const site = sites.find((s) => s.site === `triggeredAbilities[${i}]`);
        return (site?.ops ?? []).some(
            (op) =>
                LEAVING_OPS.has(op.op) &&
                (op.op === "exileSelf" ||
                    op.op === "shuffleSelfIntoLibrary" ||
                    op.op === "returnSelfToHand" ||
                    actsOnSource(op))
        );
    });
}

/** Whether the card stays in `zone` once it is there: a card that shuffles
 *  itself away from anywhere, or leaves its graveyard by its own trigger,
 *  is gone before a reanimation looks. */
function staysIn(def: ExpandedCardDefinition, zone: CheatZone): boolean {
    if (zone !== "graveyard") return true;
    return !def.shuffleFromAnywhere && !leavesGraveyardByItself(def);
}

/** Whether casting the card costs no more than cheating it in would: it has a
 *  mana cost (CR 202.1b: one with none cannot be paid for) and a low one. */
function savesNothing(def: ExpandedCardDefinition): boolean {
    return (
        def.manaCost !== undefined &&
        manaValueOf(def) <= CHEAPEST_CHEAT_MANA_VALUE
    );
}

function cheatMeets(def: ExpandedCardDefinition): FamilyMeetsReading {
    const variants = VARIANTS.filter(
        ([, { cardTypes, from }]) =>
            (cardTypes ?? []).some((type) => hasType(def, type)) &&
            (from ?? []).every((zone) => staysIn(def, zone))
    ).map(([variant]) => variant);
    if (variants.length === 0 || savesNothing(def)) {
        return { variants: [], unread: [] };
    }
    const { points, whole } = strengthInPlay(def);
    if (whole && points <= 1) return { variants: [], unread: [] };
    // A card not read whole is taken for the reference body at least. In
    // whole reference bodies: a stored vector counts in safe integers.
    const magnitude = Math.max(1, Math.round(points));
    return { variants, magnitude, unread: [] };
}

/** The variant a cheat's pick is read as: the first of its zone whose card
 *  types hold every nonland permanent type the pick lets through. */
function variantOfCheat(
    cheat: Pick<Cheat, "from" | "filter">
): string | undefined {
    const passing = NONLAND_PERMANENT_TYPES.filter((type) =>
        passesType(cheat.filter, type)
    );
    return VARIANTS.find(
        ([, { cardTypes, from }]) =>
            (from ?? []).includes(cheat.from) &&
            passing.every((type) => (cardTypes ?? []).includes(type))
    )?.[0];
}

function cheatNeeds(def: ExpandedCardDefinition): FamilyNeedsReading {
    const found = new Map<string, CapabilityAsk>();
    // A card cast for free is cheated as one put in (CR 118.9): its whole
    // cost is saved. A free cast of a card in the game's other zones, or of a
    // card cheaper than what was paid (cascade, CR 702.85a), is not read.
    const cheats = [...cheatsOf(def), ...freeCheatsOf(def)];
    for (let i = 0; i < cheats.length; i++) {
        const cheat = cheats[i];
        // A card taken away again is cheated all the same (Sneak Attack,
        // Flash): the owner's ruling of 2026-12-17.
        if (onlyTutors(def, cheat)) continue;
        const variant = variantOfCheat(cheat);
        if (variant === undefined || found.has(variant)) continue;
        found.set(variant, { from: cheat.site.home, suppliedIn: cheat.from });
    }
    // A creature card in a graveyard it enters as a copy of (CR 707.2): its
    // body for the price of this one (Superior Spider-Man).
    const guises = graveyardGuises(def);
    for (let i = 0; i < guises.length; i++) {
        const copied = { from: "graveyard", filter: guises[i] } as const;
        if (!passesNonlandPermanent(copied.filter)) continue;
        if (filtersLands(copied.filter)) continue;
        const variant = variantOfCheat(copied);
        if (variant === undefined || found.has(variant)) continue;
        found.set(variant, { from: "hand", suppliedIn: "graveyard" });
    }
    const needs: VariantNeed[] = VARIANTS.filter(([variant]) =>
        found.has(variant)
    ).map(([variant]) => ({ variant, asks: found.get(variant)! }));
    return { needs, unread: [] };
}

export const CHEAT_RULES: readonly CapabilityRule[] = [
    { family: FAMILY, role: "meets", read: cheatMeets },
    { family: FAMILY, role: "needs", read: cheatNeeds },
];

// --- trigger ---------------------------------------------------------------

const TRIGGER_FAMILY = "trigger";

/** The events the `trigger` family's variants pay on. */
export type TriggerEvent = NonNullable<CapabilityVariantFilter["event"]>;

/** How one event is read: the payoff off the card's own Trigger Heads, the
 *  enabler off its scripts. */
interface EventReading {
    /** Whether the card can pay on the event at all (its types). */
    readonly card: (def: ExpandedCardDefinition) => boolean;
    /** Whether one triggered ability's head fires on the card's own event. */
    readonly own: (ability: TriggeredAbility) => boolean;
    /** A trigger on the event the head would read, as the engine names it. */
    readonly engineEvent: string;
    readonly unreadReason: string;
    /** Another structured field that already tells what a headless trigger
     *  fires on. */
    readonly readable?: (ability: TriggeredAbility) => boolean;
    readonly enabler: (def: ExpandedCardDefinition) => CapabilityAsk | null;
}

/** CR 603.6a — heads that fire on the card's own arrival. */
const ARRIVAL_KINDS: ReadonlySet<string> = new Set([
    "enters-or-leaves",
    "enters-or-sacrificed",
    "enters-or-attacks",
    "enters-or-upkeep",
]);

function onOwnArrival(ability: TriggeredAbility): boolean {
    const head = ability.head;
    if (!head) return isEtbAbility(ability);
    if (head.kind === "entered") return head.scope === "self" || !!head.orSelf;
    return ARRIVAL_KINDS.has(head.kind);
}

export function onOwnAttack(ability: TriggeredAbility): boolean {
    const head = ability.head;
    if (!head) return false;
    const self =
        !("scope" in head) || head.scope === undefined || head.scope === "self";
    switch (head.kind) {
        case "attacks":
        case "attacks-unblocked":
        case "attacks-or-blocks":
            return self;
        case "enters-or-attacks":
            return true;
        default:
            return false;
    }
}

/** CR 603.6c — a head on the card's own departure to ANY zone. */
function onOwnDeparture(ability: TriggeredAbility): boolean {
    const head = ability.head;
    if (!head) return false;
    switch (head.kind) {
        case "left":
            return head.scope === "self" && head.toZone === undefined;
        case "enters-or-leaves":
            return true;
        default:
            return false;
    }
}

/** CR 700.4 — a head on the card's own death, or its departure to a
 *  graveyard (any zone included). */
function onOwnDeath(ability: TriggeredAbility): boolean {
    const head = ability.head;
    if (!head) return false;
    switch (head.kind) {
        case "died":
            return head.scope === "self" || !!head.orSelf;
        case "left":
            return (
                head.scope === "self" &&
                (head.toZone === undefined ||
                    head.toZone.includes("graveyard" as never))
            );
        case "left-to-graveyard":
            return head.scope === "self";
        case "enters-or-leaves":
        case "enters-or-sacrificed":
            return true;
        default:
            return false;
    }
}

/** The first cheat that takes its card away again, by `removal` or (absent)
 *  any means, and is hasted when `hasted` asks it. */
function temporaryCheat(
    def: ExpandedCardDefinition,
    removal?: Removal,
    hasted = false
): CapabilityAsk | null {
    const cheat = cheatsOf(def).find(
        (c) =>
            c.removal !== null &&
            (removal === undefined || c.removal === removal) &&
            (!hasted || c.hasted)
    );
    return cheat ? { from: cheat.site.home, suppliedIn: cheat.from } : null;
}

/** The first site that exiles and returns its controller's own permanent. */
function flicker(def: ExpandedCardDefinition): CapabilityAsk | null {
    const site = scriptedSitesOf(def).find((s) =>
        placementsOf(s).some((p) => p.flickered)
    );
    return site ? { from: site.home, suppliedIn: "battlefield" } : null;
}

/** The first site that bounces its controller's own permanent. */
function bounce(def: ExpandedCardDefinition): CapabilityAsk | null {
    const site = scriptedSitesOf(def).find(bouncesOwnPermanent);
    return site ? { from: site.home, suppliedIn: "battlefield" } : null;
}

function diesEnabler(def: ExpandedCardDefinition): CapabilityAsk | null {
    const sacrifice = ownSacrificesOf(def, scriptedSitesOf(def)).find(
        (s) => !filtersLands(s.filter)
    );
    if (sacrifice) return { from: sacrifice.home, suppliedIn: "battlefield" };
    return temporaryCheat(def, "dies");
}

const EVENTS: Record<TriggerEvent, EventReading> = {
    enters: {
        card: isPermanentCard,
        own: onOwnArrival,
        engineEvent: "PERMANENT_ENTERED",
        unreadReason:
            "a PERMANENT_ENTERED trigger with no Trigger Head: what enters is decided by a closure",
        readable: isEtbAbility,
        enabler: (def) => temporaryCheat(def) ?? flicker(def),
    },
    attacks: {
        card: (def) => hasType(def, "Creature"),
        own: onOwnAttack,
        engineEvent: "ATTACKERS_DECLARED",
        unreadReason:
            "an ATTACKERS_DECLARED trigger with no Trigger Head: who attacks is decided by a closure",
        enabler: (def) => temporaryCheat(def, undefined, true),
    },
    leaves: {
        card: isPermanentCard,
        own: onOwnDeparture,
        engineEvent: "PERMANENT_LEFT",
        unreadReason:
            "a PERMANENT_LEFT trigger with no Trigger Head: what leaves is decided by a closure",
        enabler: (def) =>
            diesEnabler(def) ??
            temporaryCheat(def) ??
            flicker(def) ??
            bounce(def),
    },
    dies: {
        card: isPermanentCard,
        own: onOwnDeath,
        engineEvent: "CREATURE_DIED",
        unreadReason:
            "a CREATURE_DIED trigger with no Trigger Head: who died is decided by a closure",
        enabler: diesEnabler,
    },
};

/** The family's variants, as the registry declares them, each with the
 *  reading of its event. */
const TRIGGER_VARIANTS: readonly (readonly [
    string,
    EventReading,
    TriggerEvent,
])[] = familyVariantFilters(TRIGGER_FAMILY).map(([variant, filter]) => {
    if (filter.event === undefined) {
        throw new Error(
            `capability rules: trigger variant ${variant} names no event`
        );
    }
    return [variant, EVENTS[filter.event], filter.event] as const;
});

/** Whether a keyword alone declares a trigger on `event` (undying,
 *  CR 702.93a; persist, CR 702.79a; training, CR 702.149a): the engine derives
 *  it from the live keyword list, with no Trigger Head. A keyword's trigger is
 *  always its own permanent's, so the engine event and the zone its factory
 *  was given say which one it pays on. */
export function keywordTriggersOn(
    def: ExpandedCardDefinition,
    event: TriggerEvent
): boolean {
    return liveKeywordTriggerInstances(def.staticAbilities).some((ability) => {
        const toZone = ability.factoryHead?.toZone;
        switch (event) {
            case "enters":
                return triggersOn(ability, "PERMANENT_ENTERED");
            case "attacks":
                return triggersOn(ability, "ATTACKERS_DECLARED");
            case "leaves":
                return (
                    triggersOn(ability, "PERMANENT_LEFT") &&
                    toZone === undefined
                );
            case "dies":
                return (
                    triggersOn(ability, "CREATURE_DIED") ||
                    (triggersOn(ability, "PERMANENT_LEFT") &&
                        (toZone === undefined || toZone === "graveyard"))
                );
        }
    });
}

function triggerMeets(def: ExpandedCardDefinition): FamilyMeetsReading {
    const variants: string[] = [];
    const unread: UnreadShape[] = [];
    for (let i = 0; i < TRIGGER_VARIANTS.length; i++) {
        const [variant, event, name] = TRIGGER_VARIANTS[i];
        if (!event.card(def)) continue;
        unread.push(
            ...headlessOn(
                def,
                event.engineEvent,
                event.unreadReason,
                event.readable
            )
        );
        if (
            (def.triggeredAbilities ?? []).some(event.own) ||
            keywordTriggersOn(def, name)
        ) {
            variants.push(variant);
        }
    }
    return { variants, unread };
}

function triggerNeeds(def: ExpandedCardDefinition): FamilyNeedsReading {
    const needs: VariantNeed[] = [];
    for (let i = 0; i < TRIGGER_VARIANTS.length; i++) {
        const [variant, event] = TRIGGER_VARIANTS[i];
        const asks = event.enabler(def);
        if (asks !== null) needs.push({ variant, asks });
    }
    return { needs, unread: [] };
}

export const TRIGGER_RULES: readonly CapabilityRule[] = [
    { family: TRIGGER_FAMILY, role: "meets", read: triggerMeets },
    { family: TRIGGER_FAMILY, role: "needs", read: triggerNeeds },
];
