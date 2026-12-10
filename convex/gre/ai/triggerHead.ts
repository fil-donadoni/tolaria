/**
 * The Bot's readings of a Trigger Head (ADR 0182, GLOSSARY.md "Trigger
 * Head"). A Bot module never reads a head off the raw `triggerDescriptors`:
 * it reads the head the EXPANDED ability keeps (`TriggeredAbility.head`, left
 * there by `resolveCompiledTrigger`), so one rule covers a compiled card, a
 * hand-written card that authors descriptors, and every ability an expander
 * builds from one (a Class section, a back face, a grant template).
 *
 * An ability no descriptor built carries no head; each predicate below says
 * what it falls back to for one.
 */
import type { TriggeredAbility } from "../../cards/types";
import type { TriggerHead } from "../../cards/compiledTriggers";
import { schedulesSourcePendingDelayedTrigger } from "../../cards/abilities/triggers/enteredTrigger";

/**
 * CR 603.6a — does the head fire on its OWN source entering the battlefield,
 * and on nothing else? "When this creature enters" (`entered`, scope `self`).
 * A head that also fires on another event ("enters or dies") or on another
 * permanent's entry ("whenever another creature you control enters") is not
 * one: the ability is not spent by the cast.
 */
export function firesOnOwnEntry(head: TriggerHead): boolean {
    return head.kind === "entered" && head.scope === "self";
}

/**
 * CR 603.6c + CR 603.10a — does the head fire on its OWN source leaving the
 * battlefield, and on nothing else? "When this creature dies" (`died`, scope
 * `self`), "when this permanent leaves the battlefield" (`left`, scope
 * `self`). Such an ability looks back in time: it resolves with its source
 * already in the zone it went to, so a `$source` its script names is that
 * card, never a permanent on the battlefield. A controller-scoped head
 * ("whenever a creature you control dies") fires while its source stands.
 */
export function firesOnOwnDeparture(head: TriggerHead): boolean {
    return (
        (head.kind === "died" || head.kind === "left") && head.scope === "self"
    );
}

/**
 * Is `ability` an ETB Ability (GLOSSARY.md) — spent by its permanent's own
 * entry? The head decides when the ability carries one
 * ({@link firesOnOwnEntry}), and the body the one exception the head cannot
 * see: a script that schedules a delayed trigger still pending on its source
 * (a draw at the next upkeep, CR 603.7a) keeps the ability realized, the
 * same reading `enteredTrigger` stamps. An ability built without a descriptor
 * falls back to the `etbAbility` flag its factory (or its author) stamped.
 */
export function isEtbAbility(ability: EtbReadable): boolean {
    if (ability.head === undefined) return ability.etbAbility === true;
    if (!firesOnOwnEntry(ability.head)) return false;
    // The body walk runs once per ability object: the valuation asks on every
    // leaf, and an expanded ability is never mutated.
    const known = pendingOnSource.get(ability);
    if (known !== undefined) return !known;
    const pending = schedulesSourcePendingDelayedTrigger(ability);
    pendingOnSource.set(ability, pending);
    return !pending;
}

type EtbReadable = Pick<
    TriggeredAbility,
    "head" | "etbAbility" | "effects" | "aiEffects" | "modes"
>;

const pendingOnSource = new WeakMap<EtbReadable, boolean>();
