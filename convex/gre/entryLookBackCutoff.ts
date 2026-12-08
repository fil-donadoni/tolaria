// CR 603.10a — the look-back cutoff for a permanent that ENTERED the
// battlefield partway through the event batch a trigger scan reads.
//
// The scan (`collectTriggers`) runs once, after a resolution is over, and takes
// its sources from the battlefield as it stands THEN. A leaves-the-battlefield
// ability, though, "looks back in time": it triggers only if the ability
// existed immediately prior to the event (CR 603.10). A permanent put onto the
// battlefield AFTER a creature died in the same resolution (Birthing Ritual:
// sacrifice, then put a creature card onto the battlefield) did not exist when
// that creature died, so the death is invisible to it — while a death later in
// the same resolution, once it is on the battlefield, is not.
//
// The batch is ordered: events are appended as they happen. So for every
// permanent with a `PERMANENT_ENTERED` in the batch, the look-back events
// emitted BEFORE its (last) entry are the ones its abilities must not see. A
// permanent that left and came back within the batch (a blink keeps its
// instance id) is a new object (CR 400.7): the cutoff is its LAST entry, so it
// does not see its own earlier departure either.
//
// Only look-back events are cut. The default rule (CR 603.10, "objects that
// exist immediately after an event") would cut more, but the batch carries no
// simultaneity marker: one simultaneous move can emit several events in
// sequence, and a blanket cut could separate them.

import type { GameEvent, GameEventType } from "../cards/types";

/** CR 603.10a — the zone-change events whose triggers look back in time:
 *  leaving the battlefield (dying included; a sacrifice is a departure) and
 *  leaving a graveyard. */
const LOOK_BACK_EVENT_TYPES: ReadonlySet<GameEventType> =
    new Set<GameEventType>([
        "CREATURE_DIED",
        "PERMANENT_LEFT",
        "CARD_LEFT_GRAVEYARD",
    ]);

/** Per instance id that entered the battlefield in `events`: the look-back
 *  events of the batch that precede its last entry. Empty when nothing
 *  entered after a look-back event. */
export function lookBackEventsBeforeEntry(
    events: readonly GameEvent[]
): ReadonlyMap<string, ReadonlySet<GameEvent>> {
    const out = new Map<string, ReadonlySet<GameEvent>>();
    let seen: GameEvent[] | null = null;
    for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (LOOK_BACK_EVENT_TYPES.has(ev.type)) {
            (seen ??= []).push(ev);
        } else if (ev.type === "PERMANENT_ENTERED" && seen) {
            // A later entry of the same id replaces an earlier one: the cutoff
            // is the entry of the object that exists now.
            out.set(ev.instanceId, new Set(seen));
        }
    }
    return out;
}
