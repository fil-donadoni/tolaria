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

/** What one rule reads off one definition. */
export interface RuleReading {
    readonly fires: boolean;
    readonly unread: readonly UnreadShape[];
}

/** One side of one Capability Registry row, as a program. */
export interface CapabilityRule {
    /** A `CAPABILITY_REGISTRY` row id. */
    readonly capability: string;
    readonly relation: CapabilityRelation;
    readonly read: (def: CardDefinition) => RuleReading;
}
