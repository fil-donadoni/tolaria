// `lands-in-graveyard` (Capability Registry, Lands cluster). The fact a
// requirer's own text checks is "a land card in my graveyard" (ADR 0192,
// Decision 3).
//
// PROVIDES — a land that sacrifices itself to an ability of its own (a fetch
// land, Wasteland: CR 701.21, it goes to its owner's graveyard), or a cost
// that sacrifices lands only — of an ability, an additional or alternative
// cost to cast (Knight of the Reliquary, Crop Rotation, Fireblast).
//
// REQUIRES — a card that counts the land cards in its controller's graveyard
// (an amount), picks one there by a choice or a target whose filter only lands
// pass (Life from the Loam, Ramunap's kin), plays lands from it (a graveyard
// play permission, CR 305.1 + ADR 0093), or triggers on a land going there
// (a `left-to-graveyard` or `graveyard-entry` head over lands).

import type { CardDefinition } from "../../../../cards/types";
import type {
    CapabilityAsk,
    CapabilityRule,
    ProvidesReading,
    RequiresReading,
} from "../types";
import {
    countsIn,
    countsOwn,
    filtersLands,
    graveyardPicks,
    landSacrificesItself,
    ownSacrificesOf,
} from "./reads";
import { scriptedSitesOf } from "./sites";

const CAPABILITY = "lands-in-graveyard";

function readProvides(def: CardDefinition): ProvidesReading {
    if (landSacrificesItself(def)) return { fires: true, unread: [] };
    const fires = ownSacrificesOf(def, scriptedSitesOf(def)).some((s) =>
        filtersLands(s.filter)
    );
    return { fires, unread: [] };
}

const ON_BATTLEFIELD: CapabilityAsk = {
    from: "battlefield",
    suppliedIn: "graveyard",
};

function headAsk(def: CardDefinition): CapabilityAsk | null {
    const watches = (def.triggeredAbilities ?? []).some((ability) => {
        const head = ability.head;
        if (!head) return false;
        if (head.kind === "left-to-graveyard") {
            return filtersLands(head.filter);
        }
        if (head.kind === "graveyard-entry") {
            return (
                head.graveyard !== "opponents" &&
                (head.cardTypes ?? []).length > 0 &&
                (head.cardTypes ?? []).every((t) => t === "Land")
            );
        }
        return false;
    });
    return watches ? ON_BATTLEFIELD : null;
}

function readRequires(def: CardDefinition): RequiresReading {
    const permission = def.graveyardPlayPermission;
    if (permission?.actions.includes("play-land")) {
        return { fires: true, asks: ON_BATTLEFIELD, unread: [] };
    }
    const watched = headAsk(def);
    if (watched) return { fires: true, asks: watched, unread: [] };
    const siteList = scriptedSitesOf(def);
    for (let siteAt = 0; siteAt < siteList.length; siteAt++) {
        const site = siteList[siteAt];
        const reads =
            countsIn(site.ops).some(
                (read) =>
                    read.zone === "graveyard" &&
                    countsOwn(read) &&
                    filtersLands(read.filter)
            ) || graveyardPicks(site).some(filtersLands);
        if (reads) {
            return {
                fires: true,
                asks: { from: site.home, suppliedIn: "graveyard" },
                unread: [],
            };
        }
    }
    return { fires: false, unread: [] };
}

export const LANDS_IN_GRAVEYARD_RULES: readonly CapabilityRule[] = [
    { capability: CAPABILITY, relation: "provides", read: readProvides },
    { capability: CAPABILITY, relation: "requires", read: readRequires },
];
