// `evokeTrigger` — declarative template for the SECOND half of Evoke (CR
// 702.74a): "When this permanent enters, if its evoke cost was paid, its
// controller sacrifices it."
//
// 702.74a: "Evoke [cost]" represents two abilities: a static ability that
//          functions in any zone from which the card can be cast ("you may
//          cast this card by paying [cost] rather than paying its mana
//          cost") and a triggered ability that functions on the battlefield
//          ("when this permanent enters, if its evoke cost was paid, its
//          controller sacrifices it"). Casting a spell for its evoke cost
//          follows the rules for paying alternative costs (601.2b,
//          601.2f-h).
//
// The FIRST half (the alternative cast permission) is cost-system infra,
// NOT this file: `CardDefinition.evoke` (reuses the `AlternativeCost` shape,
// CR 118.9 already governs paying it) is resolved by
// `convex/gre/alternativeCost.ts`'s `getAlternativeCost` /
// `affordableAlternativeCosts` alongside the generic `alternativeCosts[]`
// array; the cast-commit sites in `convex/game.ts` tag the resulting stack
// item `evoked: true` whenever the chosen alt cost === `CardDefinition.evoke`
// (compared by reference). That flag rides onto the entering permanent for
// free — a stack item IS its `CardInstanceState`, the same object — mirroring
// how CR 702.138b's `escaped` marker already survives the stack→battlefield
// transition.
//
// This file is only the SECOND half: a Trigger Descriptor a card adds to its
// own `triggerDescriptors` ALONGSIDE its real ETB effect(s) — CR 702.74a is
// explicitly TWO abilities, modeled here as two independent entries that both
// fire off the same `PERMANENT_ENTERED` event. The "if its evoke cost was
// paid" clause is checked once, as the trigger would go on the stack, and not
// again on resolution — `evoked` cannot change between the ETB event firing
// and this trigger resolving (nothing un-evokes a permanent), so the CR 603.4
// re-check would read the same answer.
import type { TriggeredAbility } from "../types";
import {
    resolveCompiledTrigger,
    type TriggerDescriptor,
} from "../compiledTriggers";

/** The id `evokeTrigger` gives the sacrifice trigger, so a reader can tell it
 *  from the card's own ETB abilities (the Bot's evoke-cast prune,
 *  `gre/moves.ts`, issue #4900). */
export const EVOKE_SACRIFICE_TRIGGER_ID = "evoke-sacrifice";

/**
 * The Evoke sacrifice trigger (CR 702.74a) as a Trigger Descriptor (ADR 0182
 * §1): a card adds it to its `triggerDescriptors` ALONGSIDE its own ETB
 * descriptor(s). `cardName` feeds the oracle-text reminder shown on the
 * stack.
 *
 * "If its evoke cost was paid" is the self-decided `evoked` condition: it
 * reads only the source permanent, so the expansion keeps it as a DECIDABLE
 * `{ onSelf }` gate (issue #1936) — the Bot's value model charges the
 * self-sacrifice to an EVOKED Incarnation only. The body is the Effect
 * Script itself: sacrifice the source (CR 701.21), skipped when it is gone
 * (CR 608.2b).
 */
export function evokeTriggerDescriptor(cardName: string): TriggerDescriptor {
    return {
        id: EVOKE_SACRIFICE_TRIGGER_ID,
        oracleText: `When ${cardName} enters, if its evoke cost was paid, sacrifice it.`,
        head: { kind: "entered", scope: "self" },
        condition: { kind: "evoked" },
        effects: [{ op: "sacrifice", target: { ref: "$source" } }],
    };
}

/** The same trigger, expanded, for a card that still authors raw
 *  `triggeredAbilities` (ADR 0182 — the per-set migration retires it). */
export function evokeTrigger(cardName: string): TriggeredAbility {
    return resolveCompiledTrigger(evokeTriggerDescriptor(cardName));
}
