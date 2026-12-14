// `dashTriggerDescriptor` — the Trigger Descriptor for the SECOND half of Dash
// (CR 702.109a), modelled as "When this creature enters, if its dash cost was
// paid, it gains haste and it's returned to its owner's hand at the beginning
// of the next end step." (`dashTrigger` is its expansion.)
//
// 702.109a: "Dash [cost]" represents two abilities: a static ability that
//           functions while the card is in a player's hand ("you may cast
//           this creature by paying [cost] rather than paying its mana
//           cost") and a triggered ability that functions on the
//           battlefield ("when this creature enters, if its dash cost was
//           paid, it gains haste and it's returned to its owner's hand at
//           the beginning of the next end step"). Casting a spell using its
//           dash ability follows the rules for paying alternative costs
//           (601.2b, 601.2f-h).
//
// The FIRST half (the alternative cast permission) is cost-system infra,
// NOT this file: `CardDefinition.dash` (reuses the `AlternativeCost` shape,
// CR 118.9 already governs paying it — extended with a `mana` leg since
// Dash, unlike Gush/Evoke, is a mana-for-mana swap rather than a mana-for-
// something-else substitution) is resolved by `convex/gre/alternativeCost.ts`'s
// `getAlternativeCost` / `affordableAlternativeCosts` alongside the generic
// `alternativeCosts[]` array; the cast-commit sites in `convex/game.ts` tag
// the resulting stack item `dashed: true` whenever the chosen alt cost ===
// `CardDefinition.dash` (compared by reference). That flag rides onto the
// entering permanent for free — a stack item IS its `CardInstanceState`,
// the same object — mirroring how CR 702.138b's `escaped` marker and CR
// 702.74a's `evoked` marker already survive the stack→battlefield transition.
//
// This file is only the SECOND half: a Trigger Descriptor a card adds to its
// own `triggerDescriptors` ALONGSIDE its real ETB effect(s). The printed CR
// 702.109a words that half as a static haste ability plus a delayed return
// the spell sets up; the engine models it as ONE entered trigger with two
// clauses (haste grant + delayed return), both DSL Ops already shipped and
// exercised elsewhere: `grantAbility`
// (CR 611.2a / 613.1f, issue #843) and `delayedTrigger` (CR 603.7, ADR 0048,
// issue #838). The "if its dash cost was paid" clause is checked once, as the
// trigger would go on the stack, and not again on resolution — `dashed` cannot
// change between the ETB event firing and this trigger resolving (nothing
// un-dashes a permanent), so the CR 603.4 re-check would read the same answer.
import type { TriggeredAbility } from "../types";
import {
    resolveCompiledTrigger,
    type TriggerDescriptor,
} from "../compiledTriggers";

/**
 * The Dash haste-and-return trigger (CR 702.109a) as a Trigger Descriptor (ADR
 * 0182 §1): a card adds it to its `triggerDescriptors` alongside its own
 * descriptor(s), if any. `cardName` feeds the oracle-text reminder shown on
 * the stack.
 */
export function dashTriggerDescriptor(cardName: string): TriggerDescriptor {
    return {
        id: "dash-haste-and-return",
        oracleText: `When ${cardName} enters, if its dash cost was paid, it gains haste and it's returned to its owner's hand at the beginning of the next end step.`,
        head: { kind: "entered", scope: "self" },
        // Issue #1964 landed: the value model now prices this trigger's own
        // `delayedTrigger{ moveZone $self -> hand }` (where `$self` is
        // captured from `$source` below) as the self-bounce COST it is
        // (`HAND_RETURN_SELF_COST` in `opValuers.ts`, the mirror of
        // `HAND_RETURN_VALUE`), rather than the generic +55 "tempo" bounce
        // benefit that used to combine with `grantAbility(haste)`'s +40 into
        // a wrong +95 board-eval BONUS for dashing
        // (`dslRealizedAbilityValueById(Ragavan, Nimble Pilferer)` used to
        // measure 165 dashed vs 70 hard-cast). With the self-bounce correctly
        // signed, deciding the gate no longer hands the bot an active wrong
        // incentive — flipped back to the decidable `conditionOnSelf` its
        // sibling `evokeTriggerDescriptor` already uses (issue #1936): the
        // self-decided `dashed` condition expands to that `{ onSelf }` gate.
        condition: { kind: "dashed" },
        effects: [
            // CR 702.109a — "it gains haste". No explicit duration is printed;
            // an `end-of-turn` (CLEANUP) grant is functionally equivalent here
            // since the delayed return below always relocates the permanent to
            // hand before CLEANUP is reached (haste is moot once the permanent
            // has left the battlefield either way).
            {
                op: "grantAbility",
                target: { ref: "$source" },
                ability: "haste",
                duration: { phase: "end-of-turn" },
            },
            // CR 702.109a / 603.7a — "it's returned to its owner's hand at the
            // beginning of the next end step".
            {
                op: "delayedTrigger",
                timing: "next-end-step",
                oracleText:
                    "Return this creature to its owner's hand at the beginning of the next end step.",
                capture: { $self: { ref: "$source" } },
                effects: [
                    { op: "moveZone", target: { ref: "$self" }, to: "hand" },
                ],
            },
        ],
    };
}

/** The same trigger, expanded, for a card that still authors raw
 *  `triggeredAbilities` (ADR 0182 — the per-set migration retires it). */
export function dashTrigger(cardName: string): TriggeredAbility {
    return resolveCompiledTrigger(dashTriggerDescriptor(cardName));
}
