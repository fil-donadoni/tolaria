// The derivator's vocabulary (ADR 0192): the two sides of a Capability, a
// rule, and what a rule reports it could not read. `derive.ts` runs the
// rules; each row's rules live in a file of their own under `rules/`.
//
// A rule reads one FAMILY (ADR 0192 Amendment I, point 4) and a ROLE, not a
// side: the card that NEEDS the other side (the one whose text states the
// condition, with the variant it checks and what it asks) or the card that
// MEETS it (with the variants it lets through and its magnitude). Which side
// each role is on is the family's (`CapabilityFamily.statedBy`): on
// `land-enters` the payoff needs, on `cheat` the enabler — Animate Dead asks
// for its target.

import {
    CAPABILITY_SIDES,
    capabilityGoalKey,
    goalMeetingSide,
    goalNeedingSide,
    meetingSide,
    needingSide,
    type CapabilityQuantity,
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

/** One role of one Capability Registry ROW, as a program — the reading a
 *  family whose rule is not yet rewritten keeps, wrapped as one of its
 *  variants (`rules/wrap.ts`). `capability` is a `CAPABILITY_REGISTRY` row
 *  id, read as the goal its row maps to (`CapabilityRow.goal`). */
export type RowRule =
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

/** How much an enabler gives one variant (`CAPABILITY_QUANTITIES`, ADR 0192
 *  Amendment I, point 6), as unit counts: the cards it moves (a literal; a
 *  count computed in play counts nothing and is reported unread), and 1 or 0
 *  for whether its controller chooses them and whether it does it again. */
export type EnablerQuantities = Readonly<Record<CapabilityQuantity, number>>;

/** What a family's MEETS rule reads off one definition: the variants the
 *  card enables (null for a family that is one goal; empty when it enables
 *  none), with the magnitude and the zone it works from as `MeetsReading`
 *  says them. */
export interface FamilyMeetsReading {
    readonly variants: readonly (string | null)[];
    readonly magnitude?: number;
    readonly worksFrom?: SupplyZone;
    /** How much the card gives each of `variants`, same order — set exactly
     *  when its family reads quantities (`CapabilityFamily.quantities`). */
    readonly quantities?: readonly EnablerQuantities[];
    readonly unread: readonly UnreadShape[];
}

/** One variant a needing card asks for, and what it asks. */
export interface VariantNeed {
    readonly variant: string | null;
    readonly asks: CapabilityAsk;
}

/** What a family's NEEDS rule reads off one definition: the variant its
 *  text checks, with what it asks — empty when it checks none. */
export interface FamilyNeedsReading {
    readonly needs: readonly VariantNeed[];
    readonly unread: readonly UnreadShape[];
}

/** One role of one family of `CAPABILITY_FAMILIES` (ADR 0192 Amendment I,
 *  point 4), as a program: ONE rule per family and role, its reading the
 *  variants it fires on. */
export type CapabilityRule =
    | {
          readonly family: string;
          readonly role: "meets";
          readonly read: (def: ExpandedCardDefinition) => FamilyMeetsReading;
      }
    | {
          readonly family: string;
          readonly role: "needs";
          readonly read: (def: ExpandedCardDefinition) => FamilyNeedsReading;
      };

/** The goal keys a rule's reading tags `def` with. */
export function ruleGoalsOn(
    rule: CapabilityRule,
    def: ExpandedCardDefinition
): string[] {
    const variants =
        rule.role === "meets"
            ? rule.read(def).variants
            : rule.read(def).needs.map((need) => need.variant);
    return variants.map((variant) => capabilityGoalKey(rule.family, variant));
}

/** The side of its family a rule reads: the side the family is stated on
 *  when it reads the need, the other one when it reads what meets it. */
export function ruleSide(rule: {
    readonly family: string;
    readonly role: CapabilityRole;
}): CapabilityRelation {
    return rule.role === "needs"
        ? goalNeedingSide(rule.family)
        : goalMeetingSide(rule.family);
}

/** The side of its row a row rule reads. */
export function rowRuleSide(rule: {
    readonly capability: string;
    readonly role: CapabilityRole;
}): CapabilityRelation {
    return rule.role === "needs"
        ? needingSide(rule.capability)
        : meetingSide(rule.capability);
}

/** The third role of a goal (ADR 0192 Amendment I, point 5): the card that
 *  DENIES it to the other deck — graveyard hate on `in-graveyard`, an attack
 *  tax on `go-wide`, a land destruction on `ramp`. Not a side of the goal: no
 *  card of the hate's own deck needs it or meets it. */
export const HATE_ROLE = "hate";

/** What a rule reads a card as: one side of a goal, or its hate. */
export type CapabilityReadingRole = CapabilityRelation | typeof HATE_ROLE;

/** What a family's HATE rule reads off one definition: the variants it
 *  denies (null for a family that is one goal; empty when it denies none),
 *  and the shapes that may deny one that it could not read. */
export interface FamilyHateReading {
    readonly variants: readonly (string | null)[];
    readonly unread: readonly UnreadShape[];
}

/** The hate role of one family that declares it (`CapabilityFamily.hate`),
 *  as a program: ONE rule per such family. */
export interface HateRule {
    readonly family: string;
    readonly read: (def: ExpandedCardDefinition) => FamilyHateReading;
}
