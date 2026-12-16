// The `artifact-count` family's reading (Capability Registry row
// `cheap-artifact`). Its needing card's filter checks "an artifact" (Tolarian
// Academy counts them), so its meeting side states that fact, an artifact
// card, with its mana value as the magnitude: how cheap is the reader's to
// weigh (ADR 0192, Decision 3), never a ceiling written here. An artifact
// cheated onto the battlefield is the `cheat` family's (`rules/cheats.ts`).
//
// `cheap-artifact` — PAYOFF: a card that counts the artifacts its
// controller controls — an amount, a board-sized mana ability, a
// script walking them — or pays with them (affinity for artifacts, CR
// 702.41; improvise, CR 702.126).

import type { ExpandedCardDefinition } from "../../../../cards/types";
import type {
    CapabilityAsk,
    RowRule,
    MeetsReading,
    NeedsReading,
} from "../types";
import {
    countsIn,
    countsOwn,
    hasKeyword,
    hasType,
    manaSourceFilters,
    manaValueOf,
    namedTypes,
    ownPermanentWalks,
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

export const CHEAP_ARTIFACT_RULES: readonly RowRule[] = [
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
