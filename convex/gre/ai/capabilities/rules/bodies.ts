// The Bodies cluster (Capability Registry): `go-wide` and
// `sacrifice-fodder`. Both providers are token makers; the magnitude is the
// number of tokens made (ADR 0192, Decision 3) — "two or more" is the
// reader's to weigh, never a threshold written here.
//
// `go-wide` — PROVIDES: a script that makes creature tokens (CR 111.1). One
// creature card is a body of its own and nothing more: the row reads the
// cards that add bodies beyond themselves. REQUIRES: a card that counts the
// creatures its controller controls — an amount, a board-sized
// mana ability (Gaea's Cradle), a script walking them (a team pump) — or
// pays with them (convoke, CR 702.51).
//
// `sacrifice-fodder` — PROVIDES: a script that makes tokens of any kind — a
// Treasure or a Clue is as expendable as a Spirit. REQUIRES: a card its
// controller feeds its OWN other permanents to (CR 701.21): a sacrifice cost
// of an ability or of the spell, or a script whose controller chooses what
// to sacrifice. A cost of lands only is `lands-in-graveyard`'s.
//
// A token count computed in play (X, a count of something) is reported
// unread: the card provides the row, the magnitude counts only what the
// script states.

import type { ExpandedCardDefinition } from "../../../../cards/types";
import type {
    CapabilityRule,
    ProvidesReading,
    RequiresReading,
    UnreadShape,
} from "../types";
import {
    countsIn,
    countsOwn,
    filtersLands,
    hasKeyword,
    manaSourceFilters,
    namedTypes,
    ownPermanentWalks,
    ownSacrificesOf,
    tokensMadeIn,
    type TokensMade,
} from "./reads";
import { scriptedSitesOf } from "./sites";

const DYNAMIC_COUNT =
    "a token count computed in play: the magnitude does not count it";

function tokenProvides(
    def: ExpandedCardDefinition,
    counts: (made: TokensMade) => boolean
): ProvidesReading {
    let fires = false;
    let magnitude = 0;
    const unread: UnreadShape[] = [];
    const siteList = scriptedSitesOf(def);
    for (let siteAt = 0; siteAt < siteList.length; siteAt++) {
        const site = siteList[siteAt];
        const made = tokensMadeIn(site.ops).filter(counts);
        for (let i = 0; i < made.length; i++) {
            fires = true;
            const count = made[i].count;
            if (count === null) {
                unread.push({ site: site.site, reason: DYNAMIC_COUNT });
            } else {
                magnitude += count;
            }
        }
    }
    return fires ? { fires, magnitude, unread } : { fires, unread };
}

function namesCreatures(filter: unknown): boolean {
    return (namedTypes(filter) ?? []).includes("Creature");
}

function goWideProvides(def: ExpandedCardDefinition): ProvidesReading {
    return tokenProvides(def, (made) =>
        (made.types ?? []).includes("Creature")
    );
}

function goWideRequires(def: ExpandedCardDefinition): RequiresReading {
    const unread: UnreadShape[] = [];
    if (hasKeyword(def, "convoke")) {
        return {
            fires: true,
            asks: { from: "hand", suppliedIn: "battlefield" },
            unread,
        };
    }
    if (manaSourceFilters(def).some(namesCreatures)) {
        return {
            fires: true,
            asks: { from: "battlefield", suppliedIn: "battlefield" },
            unread,
        };
    }
    const siteList = scriptedSitesOf(def);
    for (let siteAt = 0; siteAt < siteList.length; siteAt++) {
        const site = siteList[siteAt];
        const counts =
            countsIn(site.ops).some(
                (read) =>
                    read.zone === "battlefield" &&
                    countsOwn(read) &&
                    namesCreatures(read.filter)
            ) || ownPermanentWalks(site.ops).some(namesCreatures);
        if (counts) {
            return {
                fires: true,
                asks: { from: site.home, suppliedIn: "battlefield" },
                unread,
            };
        }
    }
    return { fires: false, unread };
}

function fodderProvides(def: ExpandedCardDefinition): ProvidesReading {
    return tokenProvides(def, () => true);
}

function fodderRequires(def: ExpandedCardDefinition): RequiresReading {
    const unread: UnreadShape[] = [];
    const sacrifice = ownSacrificesOf(def, scriptedSitesOf(def)).find(
        (s) => !filtersLands(s.filter)
    );
    return sacrifice
        ? {
              fires: true,
              asks: { from: sacrifice.home, suppliedIn: "battlefield" },
              unread,
          }
        : { fires: false, unread };
}

export const GO_WIDE_RULES: readonly CapabilityRule[] = [
    { capability: "go-wide", relation: "provides", read: goWideProvides },
    { capability: "go-wide", relation: "requires", read: goWideRequires },
];

export const SACRIFICE_FODDER_RULES: readonly CapabilityRule[] = [
    {
        capability: "sacrifice-fodder",
        relation: "provides",
        read: fodderProvides,
    },
    {
        capability: "sacrifice-fodder",
        relation: "requires",
        read: fodderRequires,
    },
];
