// `artifact-count` (a family of ADR 0192 Amendment I, point 4, with no
// variants; the Capability Registry row `cheap-artifact`, renamed — its
// bounded `cheap-artifact-mv-1` stays the draft Bot's and maps through it).
// Its needing card's filter checks "an artifact" (Tolarian
// Academy counts them), so its meeting side states that fact, an artifact
// card, with its mana value as the magnitude: how cheap is the reader's to
// weigh (ADR 0192, Decision 3), never a ceiling written here. An artifact
// cheated onto the battlefield is the `cheat` family's (`rules/cheats.ts`).
//
// PAYOFF: a card that counts the artifacts its
// controller controls — an amount, a board-sized mana ability, a
// script walking them — or pays with them (affinity for artifacts, CR
// 702.41; improvise, CR 702.126).

import type { ExpandedCardDefinition } from "../../../../cards/types";
import type {
    CapabilityAsk,
    CapabilityRule,
    FamilyMeetsReading,
    FamilyNeedsReading,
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

function artifactMeets(def: ExpandedCardDefinition): FamilyMeetsReading {
    return hasType(def, "Artifact")
        ? { variants: [null], magnitude: manaValueOf(def), unread: [] }
        : { variants: [], unread: [] };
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

function artifactCountNeeds(def: ExpandedCardDefinition): FamilyNeedsReading {
    const asks = countAsk(def);
    return { needs: asks ? [{ variant: null, asks }] : [], unread: [] };
}

export const ARTIFACT_COUNT_RULES: readonly CapabilityRule[] = [
    { family: "artifact-count", role: "meets", read: artifactMeets },
    { family: "artifact-count", role: "needs", read: artifactCountNeeds },
];
