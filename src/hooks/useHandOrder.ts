import { useCallback, useMemo, useSyncExternalStore } from "react";
import { reconcileHandOrder } from "~/lib/board-layout";

const NONE: string[] = [];
/** How each player sorted their hand, by `handOrderKey`. View only: the game's
 *  own hand order never changes. */
const orders = new Map<string, string[]>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
}
function publish(key: string, order: string[]) {
    if (order.length > 0) orders.set(key, order);
    else orders.delete(key);
    for (const listener of listeners) listener();
}

export const handOrderKey = (gameId: string | undefined, playerId: string) =>
    `${gameId ?? ""}:${playerId}`;

/** A new hand starts unsorted (a mulligan). */
export const clearHandOrder = (key: string) => publish(key, NONE);

/** The order a player sees their hand in: the one they dragged it into, folded
 *  over the server's hand (`reconcileHandOrder`). One store for every view of
 *  that hand, so an opening hand sorted in the mulligan scene is still sorted
 *  on the board (issue #15260). */
export function useHandOrder(key: string, serverIds: string[]) {
    const sorted = useSyncExternalStore(
        subscribe,
        () => orders.get(key) ?? NONE
    );
    const order = useMemo(
        () => reconcileHandOrder(sorted, serverIds),
        [sorted, serverIds]
    );
    const setOrder = useCallback((next: string[]) => publish(key, next), [key]);
    return { order, setOrder };
}
