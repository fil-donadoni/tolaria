/**
 * The triggered abilities the Bot's reach reads, off the EXPANDED definition
 * (ADR 0182 §2). The reach is handed either form — the Oracle sweep a
 * compiled definition before expansion, the Target sweep a registered,
 * expanded one — and the raw form keeps a card's triggers in
 * `triggerDescriptors`, a field expansion removes. Reading the expanded
 * abilities, and the head each keeps ({@link isEtbAbility}), is one rule for
 * both forms and for every card, hand-written or compiled.
 */
import { expandDefinition } from "../../cards/registry";
import type { CardDefinition, TriggeredAbility } from "../../cards/types";
import { isEtbAbility } from "./triggerHead";

/** Every triggered ability `def` carries once expanded. `expandDefinition` is
 *  a fixed point on an already-expanded definition, so either form reads the
 *  same list. */
export function expandedTriggeredAbilities(
    def: CardDefinition
): readonly TriggeredAbility[] {
    return expandDefinition(def).triggeredAbilities ?? [];
}

/** CR 603.6a — the card's own ETB Abilities ({@link isEtbAbility}): fired by
 *  its permanent's entry, so part of the card's play as much as its spell
 *  script is. */
export function etbAbilities(def: CardDefinition): TriggeredAbility[] {
    return expandedTriggeredAbilities(def).filter(isEtbAbility);
}
