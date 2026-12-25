// The object a triggered ability's firing event is ABOUT — "that creature", or
// the unnamed second term of "with lesser mana value" — and what the rules read
// off it. One reader for the target announcement (`triggerTargetLegality`) and
// the CR 608.2b re-check at resolution, so the two cannot disagree.

import type { GameEvent } from "../cards/types";
import type { GameState } from "./state/declarations";
import { permanentManaValue } from "./permanentView";

/** The instance id of the one object `event` is about, or `undefined` when it
 *  is about none (a step, a player) or no reader has needed it yet. */
export function eventObjectId(
    event: GameEvent | undefined
): string | undefined {
    switch (event?.type) {
        case "BECAME_TARGET":
            return event.target.id;
        case "CREATURE_DIED":
            return event.creatureInstanceId;
        case "PERMANENT_ENTERED":
        case "PERMANENT_LEFT":
            return event.instanceId;
        default:
            return undefined;
    }
}

/** The mana value (CR 202.3) of the object `event` is about: its last known
 *  information once it has left (CR 603.10a, CR 608.2h), its current value
 *  while it is still on the battlefield. The `departedAs` stamp wins over the
 *  live lookup — a same-id permanent back on the battlefield is a new object
 *  (CR 400.7) — and the entry snapshot answers for one that left before its
 *  trigger was collected. `undefined` when the event names no such object. */
export function eventObjectManaValue(
    state: GameState,
    event: GameEvent | undefined
): number | undefined {
    switch (event?.type) {
        case "CREATURE_DIED":
            return event.creatureManaValue;
        case "PERMANENT_LEFT":
            return event.manaValue;
        case "PERMANENT_ENTERED": {
            if (event.departedAs) return event.departedAs.manaValue;
            const playerList = state.players;
            for (let i = 0; i < playerList.length; i++) {
                const live = playerList[i].battlefield.find(
                    (c) => c.id === event.instanceId
                );
                if (live) return permanentManaValue(live);
            }
            return event.manaValue;
        }
        default:
            return undefined;
    }
}

/** CR 202.3 — `TargetRequirement.mvBelowEventObject` as an inclusive `max`. A
 *  mana value is an integer, so "lesser than N" is "at most N - 1"; an unknown
 *  N yields -1, which no object meets. */
export function manaValueBelowEventObject(
    state: GameState,
    event: GameEvent | undefined
): number {
    return (eventObjectManaValue(state, event) ?? 0) - 1;
}
