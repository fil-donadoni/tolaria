// The derivator's vocabulary (ADR 0192): the two sides of a Capability, a
// rule, and what a rule reports it could not read. `derive.ts` runs the
// rules; each row's rules live in a file of their own under `rules/`.
//
// A rule reads a ROLE, not a side: the card that NEEDS the other side (the
// one whose text states the condition, with what it asks) or the card that
// MEETS it (with its magnitude). Which side each role is on is the row's
// (`CapabilityRow.statedBy`): on `land-enters` the payoff needs, on
// `reanimatable` the enabler — Animate Dead asks for its target.

import {
    CAPABILITY_SIDES,
    meetingSide,
    needingSide,
    type CapabilitySide,
} from "../../../cards/capabilityRegistry";
import type { ExpandedCardDefinition } from "../../../cards/types";

/** The two sides of a Capability (ADR 0192 Amendment I): the enabler makes
 *  the goal true, the payoff is paid when it is. */
export const CAPABILITY_RELATIONS = CAPABILITY_SIDES;
export type CapabilityRelation = CapabilitySide;

/** What a card does for a row: it needs the other side, or meets it. */
export type CapabilityRole = "needs" | "meets";

/** A shape of a card a rule could not read, and why. `site` names where on
 *  the card it sits (`triggeredAbilities[0]`) — a position, never an id. */
export interface UnreadShape {
    readonly site: string;
    readonly reason: string;
}

/** Where a needing card functions from: in play, or as a spell in hand. */
export type NeedHome = "battlefield" | "hand";

/** The zone a needing card reads the card meeting it in: a cheat from
 *  library (Natural Order, Tinker) reads its target where it already is. */
export type SupplyZone = "battlefield" | "hand" | "graveyard" | "library";

/** What a needing card asks, as the two zones its own text names: a landfall
 *  payoff watches the battlefield from the battlefield; a reanimation spell
 *  is cast from hand and targets a graveyard. The Deck Needs read it
 *  (`generatedVector/deckNeeds.ts`): the Capability is supplied on the move
 *  that puts a card meeting it in `suppliedIn`. */
export interface CapabilityAsk {
    readonly from: NeedHome;
    /** The zone the card meeting it has to be in — or, for a row whose
     *  meeting card DOES something (an extra land drop, a ramp spell) rather
     *  than being read where it lies, wherever that card works from
     *  (`MeetsReading.worksFrom`). */
    readonly suppliedIn: SupplyZone | typeof WHERE_IT_WORKS;
}

/** `CapabilityAsk.suppliedIn` for a row supplied by what the card meeting it does:
 *  a permanent supplies from the battlefield, an instant or sorcery from
 *  hand, for it never reaches the battlefield (CR 304.4, 307.4). */
export const WHERE_IT_WORKS = "where-it-works";

/** What a MEETS rule reads off one definition. `magnitude` is how much of
 *  the row a tagged card offers — its mana value, the tokens it makes — set
 *  exactly when the row declares one (`CapabilityRow.magnitude`). */
export interface MeetsReading {
    readonly fires: boolean;
    readonly magnitude?: number;
    /** Where the card has to be to supply the row. Set by the rows asked for
     *  `WHERE_IT_WORKS`, and by no other. */
    readonly worksFrom?: SupplyZone;
    readonly unread: readonly UnreadShape[];
}

/** What a NEEDS rule reads off one definition: a tagged card says what it
 *  asks. */
export type NeedsReading =
    | { readonly fires: false; readonly unread: readonly UnreadShape[] }
    | {
          readonly fires: true;
          readonly asks: CapabilityAsk;
          readonly unread: readonly UnreadShape[];
      };

/** One role of one Capability Registry row, as a program. `capability` is a
 *  `CAPABILITY_REGISTRY` row id; the side it reads is `ruleSide(rule)`. */
export type CapabilityRule =
    | {
          readonly capability: string;
          readonly role: "meets";
          readonly read: (def: ExpandedCardDefinition) => MeetsReading;
      }
    | {
          readonly capability: string;
          readonly role: "needs";
          readonly read: (def: ExpandedCardDefinition) => NeedsReading;
      };

/** The side of its row a rule reads: the side its row is stated on when it
 *  reads the need, the other one when it reads what meets it. */
export function ruleSide(rule: {
    readonly capability: string;
    readonly role: CapabilityRole;
}): CapabilityRelation {
    return rule.role === "needs"
        ? needingSide(rule.capability)
        : meetingSide(rule.capability);
}
