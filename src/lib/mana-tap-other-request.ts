import { useSyncExternalStore } from "react";
import type { ManaTapOtherPick } from "~/hooks/useBattlefieldVisualState";
import { tapOtherRemaining } from "@convex/gre/tapOtherCost";
import { describeTapOtherProgress } from "~/lib/tap-other-progress";

/** The client-local "tap another permanent for mana" pick, as the desktop pod
 *  states it (issue #11647). The pick lives in `useBattlefieldInteraction`
 *  (CR 605.3c: a mana ability resolves in ONE mutation, so nothing is parked
 *  server-side); the controller pod sits elsewhere in the tree, so the pick
 *  publishes this view to a one-slot store the pod reads. */
export type ManaTapOtherRequest = {
    /** The ability's source, for the band. */
    title: string;
    detail: string;
    /** "1 of 3" when the cost counts permanents (not total power). */
    progress?: string;
    cancel: () => void;
};

export function manaTapOtherRequestFor(
    pick: ManaTapOtherPick,
    title: string,
    cancel: () => void
): ManaTapOtherRequest {
    const pickedPower = pick.picked.reduce((n, p) => n + p.power, 0);
    const outstanding = tapOtherRemaining(
        pick.spec,
        pick.picked.length,
        pickedPower
    );
    return {
        title,
        detail: `${title}: ${describeTapOtherProgress(
            pick.spec,
            pick.picked.length,
            pickedPower
        )}`,
        progress:
            outstanding.kind === "count"
                ? `${pick.picked.length} of ${pick.picked.length + outstanding.remaining}`
                : undefined,
        cancel,
    };
}

let current: ManaTapOtherRequest | null = null;
const listeners = new Set<() => void>();

/** Publishes the open pick (or `null` when it ends). */
export function publishManaTapOtherRequest(
    next: ManaTapOtherRequest | null
): void {
    current = next;
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** The open tap-other pick, or `null`. */
export function useManaTapOtherRequest(): ManaTapOtherRequest | null {
    return useSyncExternalStore(
        subscribe,
        () => current,
        () => null
    );
}
