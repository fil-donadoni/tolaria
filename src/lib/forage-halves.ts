import type { ForageHalf } from "@convex/gre/forage";
import { FORAGE_FOOD_FILTER, openForageHalves } from "@convex/gre/forage";
import {
    matchesPermanentFilter,
    type MatchablePermanent,
} from "@convex/cards/filters";
import type { TriggerStateView } from "@convex/cards/types";

/** CR 701.61a / 118.3 — the halves of a forage cost the viewer could pay, read
 *  off the projected board. A UI hint: the server re-decides. Without a view
 *  nothing can be judged, so both halves read as open. */
export function openForageHalvesInView(
    controllerId: string,
    sourceId: string,
    stateView: TriggerStateView | undefined
): ForageHalf[] {
    const mine = stateView?.players.find((p) => p.id === controllerId);
    if (!mine) return ["exile", "sacrifice"];
    return openForageHalves(
        (mine.graveyard ?? []).filter((c) => c.id !== sourceId).length,
        (mine.battlefield ?? []).filter((c) =>
            matchesPermanentFilter(
                c as unknown as MatchablePermanent,
                FORAGE_FOOD_FILTER
            )
        ).length
    );
}
