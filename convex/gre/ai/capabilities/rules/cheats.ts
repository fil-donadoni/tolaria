// The `cheat` family (ADR 0192 Amendment I, point 4) and the `trigger` rows
// whose enablers are cheats too. Both read ONE shape — a script that puts onto
// the battlefield a card it picked in hand, library or graveyard — split by
// what the script does with the card afterwards (ADR 0192, Decision 3: each
// side states what the enabler's own text checks).
//
// `cheat` — one rule, its variants WHAT by WHERE FROM (`CAPABILITY_FAMILIES`:
// creature, artifact or nonland permanent card, from hand, library or
// graveyard).
//
//   * ENABLER — a cheat whose card STAYS (Reanimate, Show and Tell, Natural
//     Order, Tinker): no later sacrifice, exile or return of it in the same
//     script. Its pick is read as the first variant of its zone whose card
//     types hold every nonland permanent type the pick lets through (Animate
//     Dead's creature card, Tinker's artifact card, Show and Tell's "artifact,
//     creature, enchantment, or land" a permanent). A pick of lands only is
//     `land-enters`'s; a cheat that takes its card away again is the
//     `trigger` family's. A ceiling on the pick (a mana-value bound) narrows
//     which cards; the card still asks for one (the bounded rows are the
//     draft Bot's, ADR 0192).
//   * PAYOFF — a card of the variant's kind (CR 110.4; a land has no mana
//     cost to cheat, CR 202.1b), with its mana value as the magnitude, that
//     stays in the zone the cheat reads it in: one with a triggered ability
//     functioning from the graveyard that moves the card itself out again
//     (Worldspine Wurm, Emrakul, the Aeons Torn) is never there when a
//     reanimation spell looks, and pays off no graveyard variant.
//
// `value-on-etb` — ENABLER: the card is put in and taken away again (Sneak
// Attack, Flash), or a permanent is exiled and returned by the same script (a
// flicker, CR 603.6a: it re-enters). PAYOFF: a permanent card with a
// triggered ability on its own arrival.
//
// `value-on-attack` — ENABLER: the card is put in for a moment and given
// haste (CR 702.10), so it attacks once before it goes — the Sneak Attack
// shape. PAYOFF: a creature card with a triggered ability on its own
// attack (CR 508.3a; annihilator, CR 702.86).
//
// `value-on-death` — ENABLER: the controller sacrifices its own other
// permanents (an outlet, a sacrifice cost, CR 701.21), or a cheat takes the
// card away again. PAYOFF: a permanent card with a triggered ability on
// its own death or departure to a graveyard (CR 603.6c).
//
// A trigger on the event a payoff reads that carries no Trigger Head keeps
// its subject in a closure: it is reported unread, never guessed.

import { familyVariantFilters } from "../../../../cards/capabilityRegistry";
import type {
    ExpandedCardDefinition,
    TriggeredAbility,
} from "../../../../cards/types";
import type {
    CapabilityAsk,
    CapabilityRule,
    FamilyMeetsReading,
    FamilyNeedsReading,
    RowRule,
    MeetsReading,
    NeedsReading,
    UnreadShape,
    VariantNeed,
} from "../types";
import {
    actsOnSource,
    filtersLands,
    hasType,
    hastedPlacement,
    manaValueOf,
    NONLAND_PERMANENT_TYPES,
    ownSacrificesOf,
    passesNonlandPermanent,
    passesType,
    placementsOf,
    removedAgain,
} from "./reads";
import { scriptedSitesOf, triggersOn, type ScriptedSite } from "./sites";
import { isEtbAbility } from "../../triggerHead";

/** One cheat a script performs: where the card comes from and what happens
 *  to it after. */
interface Cheat {
    readonly site: ScriptedSite;
    readonly from: CheatZone;
    readonly temporary: boolean;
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
                temporary: removedAgain(site, placement),
                hasted: hastedPlacement(site, placement),
                filter: placement.filter,
            });
        }
    }
    return out;
}

function isPermanentCard(def: ExpandedCardDefinition): boolean {
    return (
        hasType(def, "Land") ||
        NONLAND_PERMANENT_TYPES.some((t) => hasType(def, t))
    );
}

function fires(asks: CapabilityAsk | undefined): NeedsReading {
    return asks
        ? { fires: true, asks, unread: [] }
        : { fires: false, unread: [] };
}

/** Every trigger on `event` that carries no Trigger Head, unless `readable`
 *  says another structured field already tells what it fires on. */
function headlessOn(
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

function cheatMeets(def: ExpandedCardDefinition): FamilyMeetsReading {
    const variants = VARIANTS.filter(
        ([, { cardTypes, from }]) =>
            (cardTypes ?? []).some((type) => hasType(def, type)) &&
            (from ?? []).every((zone) => staysIn(def, zone))
    ).map(([variant]) => variant);
    return variants.length === 0
        ? { variants, unread: [] }
        : { variants, magnitude: manaValueOf(def), unread: [] };
}

/** The variant a cheat's pick is read as: the first of its zone whose card
 *  types hold every nonland permanent type the pick lets through. */
function variantOfCheat(cheat: Cheat): string | undefined {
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
    const cheats = cheatsOf(def);
    for (let i = 0; i < cheats.length; i++) {
        const cheat = cheats[i];
        if (cheat.temporary) continue;
        const variant = variantOfCheat(cheat);
        if (variant === undefined || found.has(variant)) continue;
        found.set(variant, { from: cheat.site.home, suppliedIn: cheat.from });
    }
    const needs: VariantNeed[] = VARIANTS.filter(([variant]) =>
        found.has(variant)
    ).map(([variant]) => ({ variant, asks: found.get(variant)! }));
    return { needs, unread: [] };
}

// --- value-on-etb -----------------------------------------------------------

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

function etbMeets(def: ExpandedCardDefinition): MeetsReading {
    if (!isPermanentCard(def)) return { fires: false, unread: [] };
    const unread = headlessOn(
        def,
        "PERMANENT_ENTERED",
        "a PERMANENT_ENTERED trigger with no Trigger Head: what enters is decided by a closure",
        isEtbAbility
    );
    return {
        fires: (def.triggeredAbilities ?? []).some(onOwnArrival),
        unread,
    };
}

function etbNeeds(def: ExpandedCardDefinition): NeedsReading {
    const cheat = cheatsOf(def).find((c) => c.temporary);
    if (cheat) {
        return fires({ from: cheat.site.home, suppliedIn: cheat.from });
    }
    const siteList = scriptedSitesOf(def);
    for (let siteAt = 0; siteAt < siteList.length; siteAt++) {
        const site = siteList[siteAt];
        if (placementsOf(site).some((p) => p.flickered)) {
            return fires({ from: site.home, suppliedIn: "battlefield" });
        }
    }
    return fires(undefined);
}

// --- value-on-attack --------------------------------------------------------

function onOwnAttack(ability: TriggeredAbility): boolean {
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

function attackMeets(def: ExpandedCardDefinition): MeetsReading {
    if (!hasType(def, "Creature")) return { fires: false, unread: [] };
    return {
        fires: (def.triggeredAbilities ?? []).some(onOwnAttack),
        unread: headlessOn(
            def,
            "ATTACKERS_DECLARED",
            "an ATTACKERS_DECLARED trigger with no Trigger Head: who attacks is decided by a closure"
        ),
    };
}

function attackNeeds(def: ExpandedCardDefinition): NeedsReading {
    const cheat = cheatsOf(def).find((c) => c.temporary && c.hasted);
    return fires(cheat && { from: cheat.site.home, suppliedIn: cheat.from });
}

// --- value-on-death ---------------------------------------------------------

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

function deathMeets(def: ExpandedCardDefinition): MeetsReading {
    if (!isPermanentCard(def)) return { fires: false, unread: [] };
    return {
        fires: (def.triggeredAbilities ?? []).some(onOwnDeath),
        unread: headlessOn(
            def,
            "CREATURE_DIED",
            "a CREATURE_DIED trigger with no Trigger Head: who died is decided by a closure"
        ),
    };
}

function deathNeeds(def: ExpandedCardDefinition): NeedsReading {
    const sacrifice = ownSacrificesOf(def, scriptedSitesOf(def)).find(
        (s) => !filtersLands(s.filter)
    );
    if (sacrifice) {
        return fires({ from: sacrifice.home, suppliedIn: "battlefield" });
    }
    const cheat = cheatsOf(def).find((c) => c.temporary);
    return fires(cheat && { from: cheat.site.home, suppliedIn: cheat.from });
}

export const CHEAT_RULES: readonly CapabilityRule[] = [
    { family: FAMILY, role: "meets", read: cheatMeets },
    { family: FAMILY, role: "needs", read: cheatNeeds },
];

export const VALUE_ON_ETB_RULES: readonly RowRule[] = [
    { capability: "value-on-etb", role: "meets", read: etbMeets },
    { capability: "value-on-etb", role: "needs", read: etbNeeds },
];

export const VALUE_ON_ATTACK_RULES: readonly RowRule[] = [
    {
        capability: "value-on-attack",
        role: "meets",
        read: attackMeets,
    },
    {
        capability: "value-on-attack",
        role: "needs",
        read: attackNeeds,
    },
];

export const VALUE_ON_DEATH_RULES: readonly RowRule[] = [
    { capability: "value-on-death", role: "meets", read: deathMeets },
    { capability: "value-on-death", role: "needs", read: deathNeeds },
];
