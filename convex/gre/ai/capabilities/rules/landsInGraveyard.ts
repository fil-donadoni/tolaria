// `lands-in-graveyard` (Capability Registry, Lands cluster). The fact a
// requirer's own text checks is "a land card in my graveyard" (ADR 0192,
// Decision 3).
//
// PROVIDES — the goal is the fact, whatever the means (ADR 0192 Amendment I):
// a card that can put a land card into its controller's graveyard.
//
//   * From the battlefield: a land that spends itself to an ability of its own
//     (a fetch land that sacrifices itself, CR 701.21; a cycling
//     land, CR 702.29a), or one a land can answer —
//     a sacrifice whose filter names lands,
//     alone or among other types, or is "a permanent" (Claws of Gix). A cost of
//     an ability, its own or one it grants, or of the spell, a kicker, a
//     flashback or retrace cost (CR 702.81a), a cumulative upkeep, a choice as
//     it enters, a choice or a payment in its script, asked of its controller,
//     of every player (Tremble) or offered to whoever controls the permanent it
//     targets (Chain of Vapor). Or every land its controller has destroyed
//     (Armageddon), or lands they choose (Sundering Titan).
//   * From hand: a discard a land can answer, as a cost or as an effect, of a
//     card its controller chooses, of their whole hand, or asked of every
//     player (Faithless Looting, Mind Over Matter, Wheel of Fortune).
//   * From the library: a search into the graveyard (Entomb), or cards off the
//     top, unchosen (CR 701.17a) — its controller's library, every player's, or
//     a target player's when they may be the target (Thought Scour).
//
// Three limits: the card does it itself, a land can be the card moved (a
// discard of creature cards is none), and it happens on its controller's side.
// So not a land an opponent picks, one lost only for not paying (Demonic
// Hordes, Rupture Spire), one paid as a tax on casting or attacking (Drought);
// one land type destroyed (Boil), or one target (Stone Rain, Misguided Rage),
// is aimed at an opponent, and so is a discard asked of a target player.
//
// REQUIRES — a card that counts the land cards in a graveyard (an amount of
// its script, or the amount or condition of a static effect, as data),
// returns them by a choice, a target or a sweep whose filter names lands
// (Life from the Loam, Splendid Reclamation), pays with them, enters as a
// copy of one, plays lands from its controller's graveyard (a permission,
// CR 305.1 + ADR 0093, or an Op granting one), or triggers on a land going
// there (a `left-to-graveyard` or `graveyard-entry` head over lands). A
// static effect whose amount or condition is a closure is unread: nothing
// says what it counts.

import type { CompiledStaticEffect } from "../../../../cards/compiledStatics";
import type { ExpandedCardDefinition } from "../../../../cards/types";
import type {
    CapabilityAsk,
    CapabilityRule,
    ProvidesReading,
    RequiresReading,
} from "../types";
import {
    countsIn,
    countsOwn,
    destroysChosenLands,
    fields,
    filtersLands,
    grantedSacrificeCostsOf,
    graveyardPicks,
    graveyardSearchesOf,
    hasKeyword,
    landCanAnswer,
    landSpendsItself,
    millsOwnLibrary,
    namesLand,
    offeredSacrificesOf,
    ownDiscardsOf,
    ownSacrificesOf,
    sharedSacrificesOf,
    staticReadsOf,
    sweepsOwnLands,
} from "./reads";
import { scriptedSitesOf, type ScriptedSite } from "./sites";

const CAPABILITY = "lands-in-graveyard";

function readProvides(def: ExpandedCardDefinition): ProvidesReading {
    const sites = scriptedSitesOf(def);
    const fires =
        landSpendsItself(def, sites) ||
        hasKeyword(def, "retrace") ||
        def.grantsRetraceToOwnGraveyard !== undefined ||
        ownSacrificesOf(def, sites).some((s) => landCanAnswer(s.filter)) ||
        sharedSacrificesOf(sites).some(landCanAnswer) ||
        grantedSacrificeCostsOf(def).some(landCanAnswer) ||
        sites.some(
            (site) =>
                offeredSacrificesOf(site).some(landCanAnswer) ||
                sweepsOwnLands(site.ops) ||
                destroysChosenLands(site.ops)
        ) ||
        ownDiscardsOf(def, sites).some(landCanAnswer) ||
        graveyardSearchesOf(sites).some(landCanAnswer) ||
        sites.some(millsOwnLibrary);
    return { fires, unread: [] };
}

const ON_BATTLEFIELD: CapabilityAsk = {
    from: "battlefield",
    suppliedIn: "graveyard",
};

function headAsk(def: ExpandedCardDefinition): CapabilityAsk | null {
    const watches = (def.triggeredAbilities ?? []).some((ability) => {
        const head = ability.head;
        if (!head) return false;
        if (head.kind === "left-to-graveyard") {
            return filtersLands(head.filter);
        }
        if (head.kind === "graveyard-entry") {
            return (
                head.scope !== "self" &&
                head.graveyard !== "opponents" &&
                (head.cardTypes ?? []).length > 0 &&
                (head.cardTypes ?? []).every((t) => t === "Land")
            );
        }
        return false;
    });
    return watches ? ON_BATTLEFIELD : null;
}

/** The kinds of static amount or condition that count graveyard cards. */
const GRAVEYARD_COUNTS: ReadonlySet<unknown> = new Set([
    "graveyard-cards",
    "controller-graveyard-cards",
    "graveyard-count",
]);

/** Whether a static effect's amount, or the condition it exists under, counts
 *  land cards in a graveyard. */
function staticCountsLands(descriptor: CompiledStaticEffect): boolean {
    const { count, condition } = fields(descriptor);
    return [fields(count), fields(condition)].some(
        (read) => GRAVEYARD_COUNTS.has(read.kind) && filtersLands(read)
    );
}

/** Whether the script sweeps the land cards of its controller's graveyard,
 *  pays with them, or lets its controller play lands from there. */
function scriptUsesGraveyardLands(site: ScriptedSite): boolean {
    return site.ops.some((op) => {
        const f = fields(op);
        switch (f.op) {
            case "forEach": {
                const select = fields(f.select);
                return (
                    select.set === "graveyard" &&
                    countsOwn({
                        zone: select.set,
                        controller: select.controller,
                        filter: select.filter,
                    }) &&
                    namesLand(select.filter)
                );
            }
            case "mayPay":
                return (
                    f.player === "controller" &&
                    namesLand(fields(fields(f.cost).graveyard).filter)
                );
            case "grantGraveyardPlay":
                return (
                    f.player === "controller" &&
                    (f.actions === undefined ||
                        (f.actions as readonly string[]).includes("play-land"))
                );
            default:
                return false;
        }
    });
}

function readRequires(def: ExpandedCardDefinition): RequiresReading {
    const permission = def.graveyardPlayPermission;
    if (permission?.actions.includes("play-land")) {
        return { fires: true, asks: ON_BATTLEFIELD, unread: [] };
    }
    const watched = headAsk(def);
    if (watched) return { fires: true, asks: watched, unread: [] };
    const statics = staticReadsOf(def);
    const paysWithOne = (def.activatedAbilities ?? []).some(
        ({ cost }) => cost.exileFromGraveyard?.cardType === "Land"
    );
    if (paysWithOne || statics.descriptors.some(staticCountsLands)) {
        return { fires: true, asks: ON_BATTLEFIELD, unread: [] };
    }
    const copiesOne = (def.entersWith?.asEnters ?? []).some((entry) =>
        namesLand(fields(entry).fromGraveyard)
    );
    if (copiesOne) {
        return {
            fires: true,
            asks: { from: "hand", suppliedIn: "graveyard" },
            unread: [],
        };
    }
    const siteList = scriptedSitesOf(def);
    for (let siteAt = 0; siteAt < siteList.length; siteAt++) {
        const site = siteList[siteAt];
        const reads =
            countsIn(site.ops).some(
                (read) =>
                    read.zone === "graveyard" &&
                    countsOwn(read) &&
                    filtersLands(read.filter)
            ) ||
            graveyardPicks(site).some(namesLand) ||
            scriptUsesGraveyardLands(site);
        if (reads) {
            return {
                fires: true,
                asks: { from: site.home, suppliedIn: "graveyard" },
                unread: [],
            };
        }
    }
    return { fires: false, unread: statics.unread };
}

export const LANDS_IN_GRAVEYARD_RULES: readonly CapabilityRule[] = [
    { capability: CAPABILITY, relation: "provides", read: readProvides },
    { capability: CAPABILITY, relation: "requires", read: readRequires },
];
