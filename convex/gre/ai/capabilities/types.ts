// The derivator's vocabulary (ADR 0192): the two sides of a Capability, a
// rule, and what a rule reports it could not read. `derive.ts` runs the
// rules; each row's rules live in a file of their own (`landEnters.ts`).

import type { CardDefinition } from "../../../cards/types";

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

/** The zone a requirer reads its provider in. */
export type SupplyZone = "battlefield" | "hand" | "graveyard";

/** What a requirer asks, as the two zones its own text names: a landfall
 *  payoff watches the battlefield from the battlefield; a reanimation spell
 *  is cast from hand and targets a graveyard. The Deck Needs read it
 *  (`generatedVector/deckNeeds.ts`): the Capability is supplied on the move
 *  that puts a provider in `suppliedIn`. */
export interface CapabilityAsk {
    readonly from: RequirerHome;
    readonly suppliedIn: SupplyZone;
}

/** What a PROVIDES rule reads off one definition. */
export interface ProvidesReading {
    readonly fires: boolean;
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
          readonly read: (def: CardDefinition) => ProvidesReading;
      }
    | {
          readonly capability: string;
          readonly relation: "requires";
          readonly read: (def: CardDefinition) => RequiresReading;
      };
