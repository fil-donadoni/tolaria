// `discard-outlet` (Capability Registry), the `discard` family's reading until
// its slice rewrites it (ADR 0192 Amendment I, point 4): a card its
// controller CHOOSES into a graveyard, and the card that wants it full.
//
// PAYOFF — the fact the payoff's own text checks is "cards in my graveyard":
// a cost that exiles cards from its controller's graveyard (delve, CR 702.66;
// escape, CR 702.138; an "exile N cards from your graveyard" cost) or an
// amount counting cards there (threshold's seven, a count of creature cards).
// A count of LAND cards only is the `in-graveyard` family's land variant.
//
// ENABLER — a card its controller CHOOSES into a graveyard: a discard of the
// controller's own choosing (looting), a discard or cycling cost
// (CR 702.29), a search whose destination is the graveyard (Entomb).

import type { ExpandedCardDefinition } from "../../../../cards/types";
import type {
    CapabilityAsk,
    RowRule,
    MeetsReading,
    NeedsReading,
} from "../types";
import {
    choosesIntoGraveyard,
    countsIn,
    countsOwn,
    filtersLands,
    hasKeyword,
} from "./reads";
import { scriptedSitesOf } from "./sites";

/** A card cast from hand that spends or counts its graveyard. */
const FROM_HAND: CapabilityAsk = { from: "hand", suppliedIn: "graveyard" };

/** What a graveyard-scaling card asks, or null when it asks nothing. */
export function graveyardScalingAsk(
    def: ExpandedCardDefinition
): CapabilityAsk | null {
    if (hasKeyword(def, "delve") || def.escape !== undefined) return FROM_HAND;
    if (def.additionalCosts?.exileFromGraveyard !== undefined) return FROM_HAND;
    if (def.grantsEscapeToOwnGraveyard !== undefined) {
        return { from: "battlefield", suppliedIn: "graveyard" };
    }
    const abilityList = def.activatedAbilities ?? [];
    for (let abilityAt = 0; abilityAt < abilityList.length; abilityAt++) {
        const ability = abilityList[abilityAt];
        if (ability.cost.exileFromGraveyard !== undefined) {
            return { from: "battlefield", suppliedIn: "graveyard" };
        }
    }
    const siteList = scriptedSitesOf(def);
    for (let siteAt = 0; siteAt < siteList.length; siteAt++) {
        const site = siteList[siteAt];
        const counts = countsIn(site.ops).some(
            (read) =>
                read.zone === "graveyard" &&
                countsOwn(read) &&
                !filtersLands(read.filter)
        );
        if (counts) return { from: site.home, suppliedIn: "graveyard" };
    }
    return null;
}

function readScalingNeeds(def: ExpandedCardDefinition): NeedsReading {
    const asks = graveyardScalingAsk(def);
    return asks
        ? { fires: true, asks, unread: [] }
        : { fires: false, unread: [] };
}

function readDiscardOutlet(def: ExpandedCardDefinition): MeetsReading {
    const costs =
        (def.activatedAbilities ?? []).some(
            (a) =>
                a.cost.discardFilter !== undefined ||
                a.cost.discardThis === true ||
                a.cost.cyclingCost === true
        ) || def.additionalCosts?.discard !== undefined;
    if (costs) return { fires: true, unread: [] };
    const fires = scriptedSitesOf(def).some(choosesIntoGraveyard);
    return { fires, unread: [] };
}

export const DISCARD_OUTLET_RULES: readonly RowRule[] = [
    {
        capability: "discard-outlet",
        role: "meets",
        read: readDiscardOutlet,
    },
    {
        capability: "discard-outlet",
        role: "needs",
        read: readScalingNeeds,
    },
];
