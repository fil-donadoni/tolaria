import { useSyncExternalStore } from "react";
import { COARSE_POINTER_QUERY } from "./useSurfaceClass";

function subscribe(onStoreChange: () => void): () => void {
    if (typeof window === "undefined" || !window.matchMedia) return () => {};
    const mql = window.matchMedia(COARSE_POINTER_QUERY);
    mql.addEventListener("change", onStoreChange);
    return () => mql.removeEventListener("change", onStoreChange);
}

function getSnapshot(): boolean {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia(COARSE_POINTER_QUERY).matches;
}

/** Whether the PRIMARY pointer is coarse, whatever the viewport's shape: the
 *  half of `useSurfaceClass` that says how a menu is picked from, not how much
 *  room there is for it. */
export function useCoarsePointer(): boolean {
    return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
