// `discard` (Capability Registry, a family of ADR 0192 Amendment I, point 4,
// with no variants): the goal is a card its controller discards (CR 701.9a:
// moved from its owner's hand to their graveyard) — the discard itself, not
// the graveyard it fills. A discard that only stocks the graveyard serves the
// `in-graveyard` family, whose payoff counts or spends the cards there
// (delve, threshold, `rules/inGraveyard.ts`).
//
// PAYOFF — a card paid when its controller discards: madness (CR 702.35a),
// read from hand, the card discarded itself; a trigger on cycling the card
// (CR 702.29c: a discard of itself), read from hand too; a trigger on its
// controller's discard (a `card-discarded` head of scope `your` or `each`),
// read in play.
// A trigger on discarding whose filter is a closure (no Trigger Head) is
// reported unread. What it reads of its enabler is the discard, made wherever
// that card works from (`WHERE_IT_WORKS`).
//
// ENABLER — a discard its controller makes, by any means (Amendment I, point
// 2): a card of their choosing, their whole hand or one at random, as a cost
// or as an effect, or asked of every player (`ownDiscardSourcesOf`); or the
// card discarding itself as the cost of its own ability (cycling,
// CR 702.29a). A discard asked of a target player is aimed at an opponent
// (Amendment I, point 3). It works from where its discard is made: in hand
// for a spell or a card cycling itself, in play for a permanent's ability.

import type {
    ExpandedCardDefinition,
    TriggeredAbility,
} from "../../../../cards/types";
import {
    WHERE_IT_WORKS,
    type CapabilityAsk,
    type CapabilityRule,
    type FamilyMeetsReading,
    type FamilyNeedsReading,
    type SupplyZone,
    type UnreadShape,
} from "../types";
import { ownDiscardSourcesOf } from "./reads";
import { scriptedSitesOf, triggersOn } from "./sites";

const FAMILY = "discard";

/** Where the card can be when it discards a card of its controller's: each
 *  discard of another card it makes, then itself discarded as a cost. */
function discardZonesOf(def: ExpandedCardDefinition): SupplyZone[] {
    const out = ownDiscardSourcesOf(def, scriptedSitesOf(def)).map(
        (discard) => discard.from
    );
    const discardsItself = (def.activatedAbilities ?? []).some(
        ({ cost }) => cost.discardThis === true || cost.cyclingCost === true
    );
    if (discardsItself) out.push("hand");
    return out;
}

function readMeets(def: ExpandedCardDefinition): FamilyMeetsReading {
    const zones = discardZonesOf(def);
    if (zones.length === 0) return { variants: [], unread: [] };
    // In play while any discard works from there: the card stays to make it
    // again.
    const worksFrom = zones.includes("battlefield") ? "battlefield" : zones[0];
    return { variants: [null], worksFrom, unread: [] };
}

/** Madness, and a trigger on cycling the card, work from hand: the card
 *  discarded is the payoff itself. */
const DISCARDED_ITSELF: CapabilityAsk = {
    from: "hand",
    suppliedIn: WHERE_IT_WORKS,
};

/** A discard trigger works on the battlefield. */
const ON_DISCARD: CapabilityAsk = {
    from: "battlefield",
    suppliedIn: WHERE_IT_WORKS,
};

/** Whether a trigger's head fires on cycling the card itself (CR 702.29c:
 *  discarding it to pay for its cycling), alone or among others (Grixis
 *  Sojourners). */
function watchesOwnCycling(head: TriggeredAbility["head"]): boolean {
    if (head?.kind === "union") return head.heads.some(watchesOwnCycling);
    return head?.kind === "cycled";
}

/** Whether a trigger's head fires on its controller's own discard. */
function watchesOwnDiscard(ability: TriggeredAbility): boolean {
    const head = ability.head;
    return (
        head?.kind === "card-discarded" &&
        (head.scope === "your" || head.scope === "each")
    );
}

function unreadDiscardTriggers(def: ExpandedCardDefinition): UnreadShape[] {
    const out: UnreadShape[] = [];
    (def.triggeredAbilities ?? []).forEach((ability, i) => {
        if (ability.head || ability.headless) return;
        if (!triggersOn(ability, "CARD_DISCARDED")) return;
        out.push({
            site: `triggeredAbilities[${i}]`,
            reason: "a CARD_DISCARDED trigger with no Trigger Head: whose discard fires it is decided by a closure",
        });
    });
    return out;
}

function readNeeds(def: ExpandedCardDefinition): FamilyNeedsReading {
    const unread = unreadDiscardTriggers(def);
    const cycles = (def.triggeredAbilities ?? []).some((ability) =>
        watchesOwnCycling(ability.head)
    );
    if (def.madness !== undefined || cycles) {
        return { needs: [{ variant: null, asks: DISCARDED_ITSELF }], unread };
    }
    const watches = (def.triggeredAbilities ?? []).some(watchesOwnDiscard);
    return watches
        ? { needs: [{ variant: null, asks: ON_DISCARD }], unread }
        : { needs: [], unread };
}

export const DISCARD_RULES: readonly CapabilityRule[] = [
    { family: FAMILY, role: "meets", read: readMeets },
    { family: FAMILY, role: "needs", read: readNeeds },
];
