// `reanimatable` (Capability Registry, Reanimator / graveyard cluster).
//
// The fact a requirer's own filter checks is "a creature card in a
// graveyard" (Reanimate, Animate Dead, Exhume): so that is what each side
// states (ADR 0192, Decision 3). How worth reanimating a creature is rides
// the magnitude, its mana value — never a size threshold here.
//
// PROVIDES — a creature card that STAYS in the graveyard: one with a
// triggered ability functioning from the graveyard that moves the card itself
// out again (Worldspine Wurm, Emrakul, the Aeons Torn shuffle themselves into
// their library) is never there when a reanimation spell looks.
//
// REQUIRES — a script that puts onto the battlefield a card it picked in a
// graveyard, by a choice or a target whose filter a creature card passes. A
// ceiling on the pick (a mana-value bound) narrows which creatures; the card
// still asks for one (the bounded rows are the draft Bot's, ADR 0192).

import type { ExpandedCardDefinition } from "../../../../cards/types";
import type {
    CapabilityRule,
    ProvidesReading,
    RequiresReading,
} from "../types";
import {
    actsOnSource,
    hasType,
    manaValueOf,
    passesType,
    placementsOf,
} from "./reads";
import { scriptedSitesOf } from "./sites";

const CAPABILITY = "reanimatable";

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

function readProvides(def: ExpandedCardDefinition): ProvidesReading {
    if (!hasType(def, "Creature")) return { fires: false, unread: [] };
    if (def.shuffleFromAnywhere || leavesGraveyardByItself(def)) {
        return { fires: false, unread: [] };
    }
    return { fires: true, magnitude: manaValueOf(def), unread: [] };
}

function readRequires(def: ExpandedCardDefinition): RequiresReading {
    const siteList = scriptedSitesOf(def);
    for (let siteAt = 0; siteAt < siteList.length; siteAt++) {
        const site = siteList[siteAt];
        const reanimates = placementsOf(site).some(
            (p) => p.from === "graveyard" && passesType(p.filter, "Creature")
        );
        if (reanimates) {
            return {
                fires: true,
                asks: { from: site.home, suppliedIn: "graveyard" },
                unread: [],
            };
        }
    }
    return { fires: false, unread: [] };
}

export const REANIMATABLE_RULES: readonly CapabilityRule[] = [
    { capability: CAPABILITY, relation: "provides", read: readProvides },
    { capability: CAPABILITY, relation: "requires", read: readRequires },
];
