// The derivator's vocabulary (ADR 0192): the two sides of a Capability, a
// rule, and what a rule reports it could not read. `derive.ts` runs the
// rules; each row's rules live in a file of their own under `rules/`.

import type { ExpandedCardDefinition } from "../../../cards/types";

/** The two sides of a Capability: the card offers it, or wants it from its
 *  deck-mates. */
export const CAPABILITY_RELATIONS = ["provides", "requires"] as const;
export type CapabilityRelation = (typeof CAPABILITY_RELATIONS)[number];

/** A shape of a card a rule could not read, and why. `site` names where on
 *  the card it sits (`triggeredAbilities[0]`) — a position, never an id. */
export interface UnreadShape {
    readonly site: string;
    readonly reason: string;
}

/** Where a requirer functions from: in play, or as a spell in hand. */
export type RequirerHome = "battlefield" | "hand";

/** The zone a requirer reads its provider in: a cheat from library (Natural
 *  Order, Tinker) reads its provider where it already is. */
export type SupplyZone = "battlefield" | "hand" | "graveyard" | "library";

/** What a requirer asks, as the two zones its own text names: a landfall
 *  payoff watches the battlefield from the battlefield; a reanimation spell
 *  is cast from hand and targets a graveyard. The Deck Needs read it
 *  (`generatedVector/deckNeeds.ts`): the Capability is supplied on the move
 *  that puts a provider in `suppliedIn`. */
export interface CapabilityAsk {
    readonly from: RequirerHome;
    /** The zone the provider has to be in — or, for a row whose provider DOES
     *  something (an extra land drop, a ramp spell) rather than being read
     *  where it lies, wherever that provider works from
     *  (`ProvidesReading.worksFrom`). */
    readonly suppliedIn: SupplyZone | typeof WHERE_IT_WORKS;
}

/** `CapabilityAsk.suppliedIn` for a row supplied by what its provider does:
 *  a permanent supplies from the battlefield, an instant or sorcery from
 *  hand, for it never reaches the battlefield (CR 304.4, 307.4). */
export const WHERE_IT_WORKS = "where-it-works";

/** What a PROVIDES rule reads off one definition. `magnitude` is how much
 *  of the row a tagged card offers — its mana value, the tokens it makes —
 *  set exactly when the row declares one (`CapabilityRow.magnitude`). */
export interface ProvidesReading {
    readonly fires: boolean;
    readonly magnitude?: number;
    /** Where the card has to be to supply the row. Set by the rows asked for
     *  `WHERE_IT_WORKS`, and by no other. */
    readonly worksFrom?: SupplyZone;
    readonly unread: readonly UnreadShape[];
}

/** What a REQUIRES rule reads off one definition: a tagged card says what it
 *  asks. */
export type RequiresReading =
    | { readonly fires: false; readonly unread: readonly UnreadShape[] }
    | {
          readonly fires: true;
          readonly asks: CapabilityAsk;
          readonly unread: readonly UnreadShape[];
      };

/** One side of one Capability Registry row, as a program. `capability` is a
 *  `CAPABILITY_REGISTRY` row id. */
export type CapabilityRule =
    | {
          readonly capability: string;
          readonly relation: "provides";
          readonly read: (def: ExpandedCardDefinition) => ProvidesReading;
      }
    | {
          readonly capability: string;
          readonly relation: "requires";
          readonly read: (def: ExpandedCardDefinition) => RequiresReading;
      };
