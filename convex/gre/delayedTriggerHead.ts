// CR 603.7b — the trigger event of a "Whenever <event> this turn, …" delayed
// trigger. The event is a Trigger Head (ADR 0182), the same data a printed
// triggered ability carries, so what fires it is decided by the same expansion
// (`resolveCompiledTrigger`) and never by a second reading of the head.

import {
    resolveCompiledTrigger,
    type TriggerHead,
} from "../cards/compiledTriggers";
import type {
    GameEvent,
    PermanentView,
    TriggeredAbility,
} from "../cards/types";
import type { DelayedTriggerInstance } from "./state/declarations";

/** Expanded heads by their JSON: a head is immutable data, and a saved or
 *  cloned state holds a fresh copy of it each time. */
const EXPANDED = new Map<string, TriggeredAbility>();

/** The ability whose `event` and `matches` say when `head` fires. */
export function delayedHeadAbility(head: TriggerHead): TriggeredAbility {
    const key = JSON.stringify(head);
    let ability = EXPANDED.get(key);
    if (ability === undefined) {
        ability = resolveCompiledTrigger({
            id: "this-turn-whenever",
            oracleText: "",
            head,
            effects: [],
        });
        EXPANDED.set(key, ability);
    }
    return ability;
}

/** The engine events `head` listens to, or `null` when it is no head the
 *  expansion knows. */
export function delayedHeadEvents(head: unknown): readonly string[] | null {
    if (typeof head !== "object" || head === null || !("kind" in head))
        return null;
    try {
        const { event } = delayedHeadAbility(head as TriggerHead);
        return Array.isArray(event) ? event : [event];
    } catch {
        return null;
    }
}

/** CR 603.7a — a delayed trigger never triggers on an event that occurred
 *  before it was created. The events of the resolution creating it wait in
 *  `pendingEvents` until that resolution ends, so each one already queued
 *  carries the ids of the delayed triggers created after it. The mark is on
 *  the event, not a position: a suspended resolution saves the queue, and a
 *  land tapped for mana drains and restores it. */
type QueuedEvent = GameEvent & { beforeDelayed?: readonly string[] };

/** `queue`, each event marked as older than the delayed trigger `id`. */
export function markBeforeDelayed(
    queue: readonly GameEvent[],
    id: string
): GameEvent[] {
    return queue.map(
        (event: QueuedEvent): QueuedEvent => ({
            ...event,
            beforeDelayed: [...(event.beforeDelayed ?? []), id],
        })
    );
}

export function occurredBeforeDelayed(event: GameEvent, id: string): boolean {
    return (event as QueuedEvent).beforeDelayed?.includes(id) === true;
}

/** The `self` a head's scope is read against. The ability belongs to no
 *  permanent on the battlefield (CR 603.7d — its source may be a spell long
 *  gone), so only who controls it (CR 603.7d / 603.7e) and which object
 *  created it are known. */
export function delayedTriggerSelf(t: DelayedTriggerInstance): PermanentView {
    return {
        id: t.sourceInstanceId ?? t.id,
        controllerId: t.controller,
        ownerId: t.controller,
        types: [],
        subtypes: [],
        isTapped: false,
        card: { id: t.sourceCardId },
    } as PermanentView;
}
