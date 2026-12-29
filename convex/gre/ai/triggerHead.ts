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
import type { PhaseTriggerScope, TriggeredAbility } from "../../cards/types";
import type { Phase } from "../types";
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
 * CR 603.2 + CR 603.6a — does the head fire on its OWN source entering the
 * battlefield AND on another event of the same source? "Whenever this
 * creature enters or attacks", "when this permanent enters or leaves the
 * battlefield", "when this artifact enters and when you sacrifice it", "when
 * this creature enters and at the beginning of your upkeep": one Oracle line,
 * one ability (ADR 0182), two events. Its entry is spent by the cast exactly
 * as an ETB Ability's is; the other event keeps the ability standing on the
 * battlefield.
 */
export function firesOnOwnEntryAmongOthers(head: TriggerHead): boolean {
    return (
        head.kind === "enters-or-attacks" ||
        head.kind === "enters-or-leaves" ||
        head.kind === "enters-or-sacrificed" ||
        head.kind === "enters-or-upkeep"
    );
}

/**
 * Does `ability` fire on its own entry at all — an ETB Ability
 * ({@link isEtbAbility}), or a merged head whose entry is one of its events
 * ({@link firesOnOwnEntryAmongOthers})? The latent reading prices the entry
 * of either at full worth; only an ETB Ability is wholly spent by it.
 */
export function firesOnOwnEntryAtAll(ability: EtbReadable): boolean {
    return (
        isEtbAbility(ability) ||
        (ability.head !== undefined && firesOnOwnEntryAmongOthers(ability.head))
    );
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
 * ({@link firesOnOwnEntry}); an ability a card file built by hand through
 * `enteredTrigger` has no head and is read off the arguments its factory was
 * given (`factoryHead`, issue #9790): the same self scope, on the entering
 * event alone. The body decides the one exception a head cannot see: a script
 * that schedules a delayed trigger still pending on its source (a draw at the
 * next upkeep, CR 603.7a) keeps the ability realized. An ability neither a
 * descriptor nor an entry factory built reads as realized (fail-closed).
 */
export function isEtbAbility(ability: EtbReadable): boolean {
    const own =
        ability.head !== undefined
            ? firesOnOwnEntry(ability.head)
            : ability.event === "PERMANENT_ENTERED" &&
              ability.factoryHead?.scope === "self";
    if (!own) return false;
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
    "head" | "factoryHead" | "effects" | "aiEffects" | "modes"
> &
    Partial<Pick<TriggeredAbility, "event">>;

const pendingOnSource = new WeakMap<EtbReadable, boolean>();

/** Whose step a phase trigger fires on, and which step (CR 603.2b / 500.1). */
export interface PhaseHead {
    readonly scope: PhaseTriggerScope;
    readonly step: Phase;
}

/**
 * CR 603.2b — the scope and step of a "at the beginning of [your / each
 * player's] <step>" ability, or `undefined` when it is not one. The head
 * decides; an ability a card file built by hand through `phaseTrigger` has no
 * head and is read off the arguments its factory was given (`factoryHead`,
 * issue #9790). `step` is the head's first step: a head naming several
 * (`phases`) is read at its primary one.
 */
export function phaseHeadOf(
    ability: Pick<TriggeredAbility, "head" | "factoryHead"> &
        Partial<Pick<TriggeredAbility, "event">>
): PhaseHead | undefined {
    const head = ability.head;
    if (head !== undefined) {
        return head.kind === "phase"
            ? { scope: head.scope, step: head.phase }
            : undefined;
    }
    if (ability.event !== "PHASE_BEGIN") return undefined;
    const given = ability.factoryHead;
    if (given?.scope === undefined || given.phase === undefined) {
        return undefined;
    }
    return {
        scope: given.scope as PhaseTriggerScope,
        step: given.phase as Phase,
    };
}
