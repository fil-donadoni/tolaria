// Which queued events are older than a delayed trigger. A leaf with no runtime
// import: `state.ts` loads it before the card registry exists.

import type { GameEvent } from "../cards/types";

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
