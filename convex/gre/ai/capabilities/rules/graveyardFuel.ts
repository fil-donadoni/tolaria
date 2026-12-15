// `self-mills` and `discard-outlet` (Capability Registry, Reanimator /
// graveyard cluster): the two ways a graveyard fills — at random off the top
// of a library, or by a card its controller chooses — and the one card that
// wants it full.
//
// REQUIRES (both rows) — the fact the requirer's own text checks is "cards in
// my graveyard": a cost that exiles cards from its controller's graveyard
// (delve, CR 702.66; escape, CR 702.138; an "exile N cards from your
// graveyard" cost) or an amount counting cards there (threshold's seven, a
// count of creature cards). The registry gives both rows the same requirer
// (`self-mills`: "declares this directly … this row, and/or
// `discard-outlet`"), so one reading serves both. A count of LAND cards only
// is `lands-in-graveyard`'s.
//
// PROVIDES `self-mills` — cards from the top of a library into a graveyard,
// unchosen: a mill (CR 701.17a), a reveal-until whose rest goes to the
// graveyard (Hermit Druid).
//
// PROVIDES `discard-outlet` — a card its controller CHOOSES into a graveyard:
// a discard of the controller's own choosing (looting), a discard or cycling
// cost (CR 702.29), a search whose destination is the graveyard (Entomb).

import type { ExpandedCardDefinition, EffectOp } from "../../../../cards/types";
import type {
    CapabilityAsk,
    CapabilityRule,
    ProvidesReading,
    RequiresReading,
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

function readScalingRequires(def: ExpandedCardDefinition): RequiresReading {
    const asks = graveyardScalingAsk(def);
    return asks
        ? { fires: true, asks, unread: [] }
        : { fires: false, unread: [] };
}

/** Whether `ops` put unchosen cards from the top of a library into a
 *  graveyard. */
function millsIn(ops: readonly EffectOp[]): boolean {
    return ops.some(
        (op) =>
            op.op === "mill" ||
            (op.op === "revealUntilMatch" &&
                (op as { rest?: unknown }).rest === "graveyard")
    );
}

function readSelfMills(def: ExpandedCardDefinition): ProvidesReading {
    const fires = scriptedSitesOf(def).some((site) => millsIn(site.ops));
    return { fires, unread: [] };
}

function readDiscardOutlet(def: ExpandedCardDefinition): ProvidesReading {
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

export const SELF_MILLS_RULES: readonly CapabilityRule[] = [
    { capability: "self-mills", relation: "provides", read: readSelfMills },
    {
        capability: "self-mills",
        relation: "requires",
        read: readScalingRequires,
    },
];

export const DISCARD_OUTLET_RULES: readonly CapabilityRule[] = [
    {
        capability: "discard-outlet",
        relation: "provides",
        read: readDiscardOutlet,
    },
    {
        capability: "discard-outlet",
        relation: "requires",
        read: readScalingRequires,
    },
];
