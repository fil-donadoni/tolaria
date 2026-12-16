// `spells-cast` (a family of ADR 0192 Amendment I, point 4, with no
// variants) and `cheap-spell` (Spells cluster): the two goals whose payoff
// reads a spell being CAST, split by what the payoff's own filter accepts
// (ADR 0192, Decision 3).
//
// `spells-cast` — PAYOFF: storm (CR 702.40a, a count of every spell cast
// before it), or a trigger on a spell its controller casts (CR 603.2) whose
// filter is not `cheap-spell`'s. ENABLER: a spell paid the moment it is cast,
// countered or not — a trigger on its own casting ("when you cast this
// spell", cascade, CR 702.85a) or storm, itself a cast trigger. A cantrip
// alone is not: it pays on resolution, as every other spell does.
//
// `cheap-spell` — PAYOFF: a trigger on its controller casting an instant or
// sorcery, or a noncreature spell (prowess, CR 702.108; magecraft), or a card
// that takes an instant or sorcery back from its graveyard to cast again
// (Snapcaster Mage's flashback grant). ENABLER: an instant or sorcery card,
// its mana value as the magnitude — how cheap is the reader's to weigh, never
// a ceiling written here.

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

// --- spells-cast ------------------------------------------------------------

/** Whether a trigger fires on the casting of the card it is on: "when you
 *  cast this spell", functioning from the stack. */
function onOwnCasting(ability: TriggeredAbility): boolean {
    const head = ability.head;
    return head?.kind === "spell-cast" && head.scope === "self";
}

/** A trigger that functions from the stack on a cast, with no Trigger Head:
 *  whether it is the card's own casting is decided by a closure. */
function unreadOwnCastings(def: ExpandedCardDefinition): UnreadShape[] {
    const out: UnreadShape[] = [];
    (def.triggeredAbilities ?? []).forEach((ability, i) => {
        if (ability.head || ability.headless) return;
        if (!ability.functionsFromStack) return;
        if (!triggersOn(ability, "SPELL_CAST")) return;
        out.push({
            site: `triggeredAbilities[${i}]`,
            reason: "a SPELL_CAST trigger functioning from the stack with no Trigger Head: whether it is the card's own casting is decided by a closure",
        });
    });
    return out;
}

function castMeets(def: ExpandedCardDefinition): FamilyMeetsReading {
    const unread = unreadOwnCastings(def);
    const paysOnCast =
        hasKeyword(def, "storm") ||
        hasKeyword(def, "cascade") ||
        (def.triggeredAbilities ?? []).some(onOwnCasting);
    return { variants: paysOnCast ? [null] : [], unread };
}

function castNeeds(def: ExpandedCardDefinition): FamilyNeedsReading {
    const unread = unreadCastTriggers(def);
    if (hasKeyword(def, "storm")) {
        return {
            needs: [
                { variant: null, asks: { from: "hand", suppliedIn: "hand" } },
            ],
            unread,
        };
    }
    const any = (def.triggeredAbilities ?? []).some((ability) => {
        const cast = onOwnCast(ability);
        return cast !== null && !readsSpellsOnly(cast.filter);
    });
    return any
        ? { needs: [{ variant: null, asks: CAST_TRIGGER }], unread }
        : { needs: [], unread };
}

// --- cheap-spell ------------------------------------------------------------

function cheapSpellMeets(def: ExpandedCardDefinition): MeetsReading {
    const spell = hasType(def, "Instant") || hasType(def, "Sorcery");
    return spell
        ? { fires: true, magnitude: manaValueOf(def), unread: [] }
        : { fires: false, unread: [] };
}

function cheapSpellNeeds(def: ExpandedCardDefinition): NeedsReading {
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

export const SPELLS_CAST_RULES: readonly CapabilityRule[] = [
    { family: "spells-cast", role: "meets", read: castMeets },
    { family: "spells-cast", role: "needs", read: castNeeds },
];

export const CHEAP_SPELL_RULES: readonly RowRule[] = [
    {
        capability: "cheap-spell",
        role: "meets",
        read: cheapSpellMeets,
    },
    {
        capability: "cheap-spell",
        role: "needs",
        read: cheapSpellNeeds,
    },
];
