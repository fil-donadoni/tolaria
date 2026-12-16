// The Artifacts cluster (Capability Registry): `cheap-artifact` and
// `big-artifact`. Both needing cards' filters check "an artifact" (Tolarian
// Academy counts them, Tinker fetches one), so both meeting sides — the
// `cheap-artifact` enabler, the `big-artifact` payoff — state the same fact,
// an artifact card, and the two rows part on their magnitude, its mana value:
// how cheap or how big is the reader's to weigh (ADR 0192, Decision 3), never
// a ceiling or a floor written here.
//
// `cheap-artifact` — PAYOFF: a card that counts the artifacts its
// controller controls — an amount, a board-sized mana ability, a
// script walking them — or pays with them (affinity for artifacts, CR
// 702.41; improvise, CR 702.126).
//
// `big-artifact` — ENABLER: a script that puts onto the battlefield an
// artifact card it picked, artifacts only, from library, graveyard or hand
// (Tinker), or swaps one in from a graveyard (Goblin Welder).

import type { ExpandedCardDefinition } from "../../../../cards/types";
import type {
    CapabilityAsk,
    CapabilityRule,
    MeetsReading,
    NeedsReading,
    SupplyZone,
} from "../types";
import {
    countsIn,
    countsOwn,
    hasKeyword,
    hasType,
    manaSourceFilters,
    manaValueOf,
    namedTypes,
    onlyType,
    ownPermanentWalks,
    placementsOf,
} from "./reads";
import { scriptedSitesOf } from "./sites";

function artifactMeets(def: ExpandedCardDefinition): MeetsReading {
    return hasType(def, "Artifact")
        ? { fires: true, magnitude: manaValueOf(def), unread: [] }
        : { fires: false, unread: [] };
}

/** A filter that names artifacts among what it accepts. */
function namesArtifacts(filter: unknown): boolean {
    return (namedTypes(filter) ?? []).includes("Artifact");
}

function countAsk(def: ExpandedCardDefinition): CapabilityAsk | null {
    if (
        hasKeyword(def, "affinity for artifacts") ||
        hasKeyword(def, "improvise")
    ) {
        return { from: "hand", suppliedIn: "battlefield" };
    }
    if (manaSourceFilters(def).some(namesArtifacts)) {
        return { from: "battlefield", suppliedIn: "battlefield" };
    }
    const siteList = scriptedSitesOf(def);
    for (let siteAt = 0; siteAt < siteList.length; siteAt++) {
        const site = siteList[siteAt];
        const counts =
            countsIn(site.ops).some(
                (read) =>
                    read.zone === "battlefield" &&
                    countsOwn(read) &&
                    namesArtifacts(read.filter)
            ) || ownPermanentWalks(site.ops).some(namesArtifacts);
        if (counts) return { from: site.home, suppliedIn: "battlefield" };
    }
    return null;
}

function cheapArtifactNeeds(def: ExpandedCardDefinition): NeedsReading {
    const asks = countAsk(def);
    return asks
        ? { fires: true, asks, unread: [] }
        : { fires: false, unread: [] };
}

const CHEAT_ZONES: ReadonlySet<string> = new Set([
    "library",
    "graveyard",
    "hand",
]);

function bigArtifactNeeds(def: ExpandedCardDefinition): NeedsReading {
    const siteList = scriptedSitesOf(def);
    for (let siteAt = 0; siteAt < siteList.length; siteAt++) {
        const site = siteList[siteAt];
        const placement = placementsOf(site).find(
            (p) =>
                p.from !== undefined &&
                CHEAT_ZONES.has(p.from) &&
                onlyType(p.filter, "Artifact")
        );
        if (placement) {
            return {
                fires: true,
                asks: {
                    from: site.home,
                    suppliedIn: placement.from as SupplyZone,
                },
                unread: [],
            };
        }
    }
    return { fires: false, unread: [] };
}

export const CHEAP_ARTIFACT_RULES: readonly CapabilityRule[] = [
    {
        capability: "cheap-artifact",
        role: "meets",
        read: artifactMeets,
    },
    {
        capability: "cheap-artifact",
        role: "needs",
        read: cheapArtifactNeeds,
    },
];

export const BIG_ARTIFACT_RULES: readonly CapabilityRule[] = [
    {
        capability: "big-artifact",
        role: "meets",
        read: artifactMeets,
    },
    {
        capability: "big-artifact",
        role: "needs",
        read: bigArtifactNeeds,
    },
];
