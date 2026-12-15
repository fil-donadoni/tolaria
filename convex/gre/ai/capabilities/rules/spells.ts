// `value-on-cast` (Cheat into play cluster) and `cheap-spell` (Spells
// cluster): the two rows whose requirer reads a spell being CAST, split by
// what the requirer's own filter accepts (ADR 0192, Decision 3).
//
// `value-on-cast` — REQUIRES: storm (CR 702.40, a count of every spell cast
// before it), or a trigger on a spell its controller casts (CR 603.2) whose
// filter is not `cheap-spell`'s. PROVIDES: a card that is cast — every nonland
// card; a land is played, never cast (CR 305.1).
//
// `cheap-spell` — REQUIRES: a trigger on its controller casting an instant or
// sorcery, or a noncreature spell (prowess, CR 702.108; magecraft), or a card
// that takes an instant or sorcery back from its graveyard to cast again
// (Snapcaster Mage's flashback grant). PROVIDES: an instant or sorcery card,
// its mana value as the magnitude — how cheap is the reader's to weigh, never
// a ceiling written here.

import type {
    ExpandedCardDefinition,
    TriggeredAbility,
} from "../../../../cards/types";
import type {
    CapabilityAsk,
    CapabilityRule,
    ProvidesReading,
    RequiresReading,
    UnreadShape,
} from "../types";
import {
    excludedTypes,
    graveyardPicks,
    hasKeyword,
    hasType,
    manaValueOf,
    namedTypes,
} from "./reads";
import { scriptedSitesOf, triggersOn } from "./sites";

const SPELL_TYPES: ReadonlySet<string> = new Set(["Instant", "Sorcery"]);

/** Whether a filter only instants and sorceries — or only noncreature
 *  spells — pass. */
function readsSpellsOnly(filter: unknown): boolean {
    if (excludedTypes(filter).includes("Creature")) return true;
    const types = namedTypes(filter);
    return (
        types !== null &&
        types.length > 0 &&
        types.every((t) => SPELL_TYPES.has(t))
    );
}

/** Its controller's casting, by a head of scope `you`: a trigger on ANY
 *  player's spell (Chalice of the Void) asks nothing of its own deck. */
function onOwnCast(ability: TriggeredAbility): { filter: unknown } | null {
    const head = ability.head;
    if (!head || head.kind !== "spell-cast") return null;
    if (head.scope !== "you") return null;
    return { filter: head.filter };
}

/** A cast trigger works on the battlefield and reads the spells cast from
 *  hand. */
const CAST_TRIGGER: CapabilityAsk = { from: "battlefield", suppliedIn: "hand" };

function unreadCastTriggers(def: ExpandedCardDefinition): UnreadShape[] {
    const out: UnreadShape[] = [];
    (def.triggeredAbilities ?? []).forEach((ability, i) => {
        if (ability.head || ability.headless) return;
        if (!triggersOn(ability, "SPELL_CAST")) return;
        out.push({
            site: `triggeredAbilities[${i}]`,
            reason: "a SPELL_CAST trigger with no Trigger Head: which spell fires it is decided by a closure",
        });
    });
    return out;
}

// --- value-on-cast ----------------------------------------------------------

function castProvides(def: ExpandedCardDefinition): ProvidesReading {
    return { fires: !hasType(def, "Land"), unread: [] };
}

function castRequires(def: ExpandedCardDefinition): RequiresReading {
    const unread = unreadCastTriggers(def);
    if (hasKeyword(def, "storm")) {
        return {
            fires: true,
            asks: { from: "hand", suppliedIn: "hand" },
            unread,
        };
    }
    const any = (def.triggeredAbilities ?? []).some((ability) => {
        const cast = onOwnCast(ability);
        return cast !== null && !readsSpellsOnly(cast.filter);
    });
    return any
        ? { fires: true, asks: CAST_TRIGGER, unread }
        : { fires: false, unread };
}

// --- cheap-spell ------------------------------------------------------------

function cheapSpellProvides(def: ExpandedCardDefinition): ProvidesReading {
    const spell = hasType(def, "Instant") || hasType(def, "Sorcery");
    return spell
        ? { fires: true, magnitude: manaValueOf(def), unread: [] }
        : { fires: false, unread: [] };
}

function cheapSpellRequires(def: ExpandedCardDefinition): RequiresReading {
    const unread = unreadCastTriggers(def);
    const casts =
        hasKeyword(def, "prowess") ||
        (def.triggeredAbilities ?? []).some((ability) => {
            const cast = onOwnCast(ability);
            return cast !== null && readsSpellsOnly(cast.filter);
        });
    if (casts) return { fires: true, asks: CAST_TRIGGER, unread };
    const siteList = scriptedSitesOf(def);
    for (let siteAt = 0; siteAt < siteList.length; siteAt++) {
        const site = siteList[siteAt];
        const rebuys =
            site.ops.some((op) => op.op === "grantFlashback") ||
            graveyardPicks(site).some(readsSpellsOnly);
        if (rebuys) {
            return {
                fires: true,
                asks: { from: site.home, suppliedIn: "graveyard" },
                unread,
            };
        }
    }
    return { fires: false, unread };
}

export const VALUE_ON_CAST_RULES: readonly CapabilityRule[] = [
    { capability: "value-on-cast", relation: "provides", read: castProvides },
    { capability: "value-on-cast", relation: "requires", read: castRequires },
];

export const CHEAP_SPELL_RULES: readonly CapabilityRule[] = [
    {
        capability: "cheap-spell",
        relation: "provides",
        read: cheapSpellProvides,
    },
    {
        capability: "cheap-spell",
        relation: "requires",
        read: cheapSpellRequires,
    },
];
