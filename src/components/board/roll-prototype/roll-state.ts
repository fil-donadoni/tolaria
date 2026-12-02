// PROTOTYPE (throwaway) — opening-roll scene state, see roll-proto.tsx.
import { useSyncExternalStore } from "react";

export interface Roll {
    n: number;
    mine: number;
    theirs: number;
}
let cur: Roll | null = null;
let n = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export function startRoll() {
    const mine = 1 + Math.floor(Math.random() * 20);
    let theirs = 1 + Math.floor(Math.random() * 20);
    if (theirs === mine) theirs = (mine % 20) + 1; // prototype: no ties
    cur = { n: ++n, mine, theirs };
    emit();
}
export function endRoll() {
    cur = null;
    emit();
}
export const useRoll = (): Roll | null =>
    useSyncExternalStore(
        (cb) => {
            subs.add(cb);
            return () => subs.delete(cb);
        },
        () => cur
    );
