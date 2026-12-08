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
// instance id) is a new object (CR 400.7), but the OLD object did exist: the
// look-back events from its arrival (the batch start when it was already on
// the battlefield, else its first entry) up to the return are the earlier
// objects' to trigger on (Parallax Wave's leaves trigger after a flicker). The
// scan evaluates those against the look-back view. The span runs to the
// RETURN, not to the departure: a mass flicker exiles several permanents at
// once, and without a simultaneity marker on the batch the departures emitted
// after this one may be simultaneous with it — the earlier objects keep seeing
// them, as before this cutoff existed. A double flicker credits every earlier
// object's events to that one view.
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
    /** The subset of `unseen` the EARLIER objects with this id saw: from
     *  their arrival through the last return. Empty when the id left the
     *  battlefield nowhere before its last entry (cast, reanimated, put onto
     *  the battlefield from a library). */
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
    // Indices, per id, of its entries and its departures, in batch order.
    // `CARD_LEFT_GRAVEYARD` is a look-back event but no battlefield departure:
    // it is cut for a later entry and credited to no earlier object.
    const entries = new Map<string, number[]>();
    const departures = new Map<string, number[]>();
    let anyLookBack = false;
    for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        const id =
            ev.type === "PERMANENT_ENTERED" ? ev.instanceId : departedId(ev);
        if (LOOK_BACK_EVENT_TYPES.has(ev.type)) anyLookBack = true;
        if (id === null) continue;
        const into = ev.type === "PERMANENT_ENTERED" ? entries : departures;
        const list = into.get(id);
        if (list) list.push(i);
        else into.set(id, [i]);
    }
    if (!anyLookBack) return out;
    entries.forEach((entryIdx, id) => {
        const last = entryIdx[entryIdx.length - 1];
        const unseen = lookBackEventsIn(events, 0, last - 1);
        if (unseen.size === 0) return;
        const leaves = departures.get(id);
        let oldObjectSees = NOTHING;
        if (leaves && leaves[0] < last) {
            // On the battlefield at the batch start iff it left before it
            // first entered.
            const from = leaves[0] < entryIdx[0] ? 0 : entryIdx[0] + 1;
            oldObjectSees = lookBackEventsIn(events, from, last - 1);
        }
        out.set(id, { unseen, oldObjectSees });
    });
    return out;
}
