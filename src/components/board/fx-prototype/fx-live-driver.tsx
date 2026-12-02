// PROTOTYPE (throwaway) — feeds every game snapshot to the live grammar
// (fx-live.ts). Renders nothing.
import { useEffect, useLayoutEffect, useRef } from "react";
import { useGameContext } from "~/hooks/useGameContext";
import { onSnapshot, type Snap, startWatching, takeSnap } from "./fx-live";

export default function FxLiveDriver() {
    const { playerId, allPlayers, stackItems, combat } = useGameContext();
    const prev = useRef<Snap | null>(null);
    useEffect(() => startWatching(), []);
    // Layout effect: the DOM already shows the new snapshot, nothing is
    // painted yet — the leaving cards are taken over before they vanish.
    useLayoutEffect(() => {
        const cur = takeSnap(playerId, allPlayers, stackItems, combat);
        const before = prev.current;
        prev.current = cur;
        onSnapshot(before, cur);
    }, [playerId, allPlayers, stackItems, combat]);
    return null;
}
