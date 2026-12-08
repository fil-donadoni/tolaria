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
// emitted BEFORE its last entry are ones the object on the battlefield now
// must not see.
//
// A permanent that left and came back within the batch (a flicker keeps its
// instance id) is a new object (CR 400.7), but the OLD object did exist before
// its own departure: the look-back events from its previous entry (or the
// batch start) up to and including that departure are still the old object's
// to trigger on (Parallax Wave's leaves trigger after a flicker). The scan
// evaluates those against the old object's look-back view; the events between
// the departure and the return belong to no object with this id.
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

/** What one instance id that entered mid-batch may see of the batch's
 *  look-back events. */
export interface EntryLookBackCutoff {
    /** Look-back events before the last entry: the object there now never
     *  sees them. */
    readonly unseen: ReadonlySet<GameEvent>;
    /** The subset of `unseen` the PREVIOUS object with this id saw: from its
     *  own entry (or the batch start) through its departure. Empty when the id
     *  was not on the battlefield before the entry (cast, reanimated, put
     *  onto the battlefield from a library). */
    readonly oldObjectSees: ReadonlySet<GameEvent>;
}

const NOTHING: ReadonlySet<GameEvent> = new Set();

/** The id a battlefield departure event is about, or null. */
function departedId(ev: GameEvent): string | null {
    if (ev.type === "CREATURE_DIED") return ev.creatureInstanceId;
    if (ev.type === "PERMANENT_LEFT") return ev.instanceId;
    return null;
}

function lookBackEventsIn(
    events: readonly GameEvent[],
    from: number,
    to: number
): Set<GameEvent> {
    const out = new Set<GameEvent>();
    for (let i = from; i <= to; i++) {
        if (LOOK_BACK_EVENT_TYPES.has(events[i].type)) out.add(events[i]);
    }
    return out;
}

/** Per instance id with a `PERMANENT_ENTERED` after some look-back event in
 *  `events`: its cutoff. Ids absent from the map see the whole batch. */
export function lookBackEventsBeforeEntry(
    events: readonly GameEvent[]
): ReadonlyMap<string, EntryLookBackCutoff> {
    const out = new Map<string, EntryLookBackCutoff>();
    // Indices, per id, of its entries and its departures, in batch order. An
    // entry before the first look-back event cannot hide anything, so it is
    // not recorded.
    const entries = new Map<string, number[]>();
    const departures = new Map<string, number[]>();
    let anyLookBack = false;
    for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (ev.type === "PERMANENT_ENTERED") {
            if (!anyLookBack) continue;
            const list = entries.get(ev.instanceId);
            if (list) list.push(i);
            else entries.set(ev.instanceId, [i]);
            continue;
        }
        if (!LOOK_BACK_EVENT_TYPES.has(ev.type)) continue;
        anyLookBack = true;
        const id = departedId(ev);
        if (id === null) continue;
        const list = departures.get(id);
        if (list) list.push(i);
        else departures.set(id, [i]);
    }
    entries.forEach((entryIdx, id) => {
        const last = entryIdx[entryIdx.length - 1];
        const unseen = lookBackEventsIn(events, 0, last - 1);
        // The previous object's span: its last departure before `last`, back
        // to the entry before that departure (none → the batch start).
        let departure = -1;
        const leaves = departures.get(id) ?? [];
        for (let k = 0; k < leaves.length; k++) {
            if (leaves[k] < last) departure = leaves[k];
        }
        let oldObjectSees = NOTHING;
        if (departure >= 0) {
            let from = 0;
            for (let k = 0; k < entryIdx.length; k++) {
                if (entryIdx[k] < departure) from = entryIdx[k] + 1;
            }
            oldObjectSees = lookBackEventsIn(events, from, departure);
        }
        out.set(id, { unseen, oldObjectSees });
    });
    return out;
}
