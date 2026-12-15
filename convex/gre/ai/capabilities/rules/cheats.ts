// The Cheat into play cluster (Capability Registry): `cheat-target`,
// `value-on-etb`, `value-on-attack` and `value-on-death`. Their requirers are
// read off ONE shape — a script that puts onto the battlefield a card it
// picked in hand or library — split by what the script does with the card
// afterwards (ADR 0192, Decision 3: each side states what the requirer's own
// text checks).
//
// `cheat-target` — REQUIRES: the card stays (Show and Tell, Natural Order):
// no later sacrifice, exile or return of it in the same script, and a pick a
// nonland permanent passes. A pick of lands only is `land-enters`'s; of
// artifacts only, `big-artifact`'s. PROVIDES: a nonland permanent card (CR
// 110.4) — a land has no mana cost to cheat (CR 202.1b) — with its mana value
// as the magnitude.
//
// `value-on-etb` — REQUIRES: the card is put in and taken away again (Sneak
// Attack, Flash), or a permanent is exiled and returned by the same script (a
// flicker, CR 603.6a: it re-enters). PROVIDES: a permanent card with a
// triggered ability on its own arrival.
//
// `value-on-attack` — REQUIRES: the card is put in for a moment and given
// haste (CR 702.10), so it attacks once before it goes — the Sneak Attack
// shape. PROVIDES: a creature card with a triggered ability on its own
// attack (CR 508.3a; annihilator, CR 702.86).
//
// `value-on-death` — REQUIRES: the controller sacrifices its own other
// permanents (an outlet, a sacrifice cost, CR 701.21), or a cheat takes the
// card away again. PROVIDES: a permanent card with a triggered ability on
// its own death or departure to a graveyard (CR 603.6c).
//
// A trigger on the event a provider reads that carries no Trigger Head keeps
// its subject in a closure: it is reported unread, never guessed.

import type {
    ExpandedCardDefinition,
    TriggeredAbility,
} from "../../../../cards/types";
import type {
    CapabilityAsk,
    CapabilityRule,
    ProvidesReading,
    RequiresReading,
    SupplyZone,
    UnreadShape,
} from "../types";
import {
    filtersLands,
    hasType,
    hastedPlacement,
    manaValueOf,
    NONLAND_PERMANENT_TYPES,
    onlyType,
    ownSacrificesOf,
    passesNonlandPermanent,
    placementsOf,
    removedAgain,
} from "./reads";
import { scriptedSitesOf, triggersOn, type ScriptedSite } from "./sites";
import { isEtbAbility } from "../../triggerHead";

/** One cheat a script performs: where the card comes from and what happens
 *  to it after. */
interface Cheat {
    readonly site: ScriptedSite;
    readonly from: SupplyZone;
    readonly temporary: boolean;
    readonly hasted: boolean;
    readonly filter: unknown;
}

/** Every pick from hand or library a site puts onto the battlefield, when a
 *  nonland permanent can pass the pick. */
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
            if (placement.from !== "hand" && placement.from !== "library") {
                continue;
            }
            if (!passesNonlandPermanent(placement.filter)) continue;
            if (filtersLands(placement.filter)) continue;
            out.push({
                site,
                from: placement.from,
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

function fires(asks: CapabilityAsk | undefined): RequiresReading {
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

// --- cheat-target -----------------------------------------------------------

function cheatTargetProvides(def: ExpandedCardDefinition): ProvidesReading {
    const nonland = NONLAND_PERMANENT_TYPES.some((t) => hasType(def, t));
    return nonland
        ? { fires: true, magnitude: manaValueOf(def), unread: [] }
        : { fires: false, unread: [] };
}

function cheatTargetRequires(def: ExpandedCardDefinition): RequiresReading {
    const cheat = cheatsOf(def).find(
        (c) => !c.temporary && !onlyType(c.filter, "Artifact")
    );
    return fires(cheat && { from: cheat.site.home, suppliedIn: cheat.from });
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

function etbProvides(def: ExpandedCardDefinition): ProvidesReading {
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

function etbRequires(def: ExpandedCardDefinition): RequiresReading {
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

function attackProvides(def: ExpandedCardDefinition): ProvidesReading {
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

function attackRequires(def: ExpandedCardDefinition): RequiresReading {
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

function deathProvides(def: ExpandedCardDefinition): ProvidesReading {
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

function deathRequires(def: ExpandedCardDefinition): RequiresReading {
    const sacrifice = ownSacrificesOf(def, scriptedSitesOf(def)).find(
        (s) => !filtersLands(s.filter)
    );
    if (sacrifice) {
        return fires({ from: sacrifice.home, suppliedIn: "battlefield" });
    }
    const cheat = cheatsOf(def).find((c) => c.temporary);
    return fires(cheat && { from: cheat.site.home, suppliedIn: cheat.from });
}

export const CHEAT_TARGET_RULES: readonly CapabilityRule[] = [
    {
        capability: "cheat-target",
        relation: "provides",
        read: cheatTargetProvides,
    },
    {
        capability: "cheat-target",
        relation: "requires",
        read: cheatTargetRequires,
    },
];

export const VALUE_ON_ETB_RULES: readonly CapabilityRule[] = [
    { capability: "value-on-etb", relation: "provides", read: etbProvides },
    { capability: "value-on-etb", relation: "requires", read: etbRequires },
];

export const VALUE_ON_ATTACK_RULES: readonly CapabilityRule[] = [
    {
        capability: "value-on-attack",
        relation: "provides",
        read: attackProvides,
    },
    {
        capability: "value-on-attack",
        relation: "requires",
        read: attackRequires,
    },
];

export const VALUE_ON_DEATH_RULES: readonly CapabilityRule[] = [
    { capability: "value-on-death", relation: "provides", read: deathProvides },
    { capability: "value-on-death", relation: "requires", read: deathRequires },
];
