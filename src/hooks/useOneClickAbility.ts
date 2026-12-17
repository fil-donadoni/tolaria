import { useCallback, useSyncExternalStore } from "react";
import { loadOneClickAbility, saveOneClickAbility } from "~/lib/boardViewPrefs";

// Read by every permanent and written from two surfaces (the in-game Game Menu
// and Settings → Board), same shape as `useBattlefieldGrouping`.
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** Whether a lone ability fires on the first click (off by default, remembered
 *  per device), and its setter. */
export function useOneClickAbility(): [boolean, (on: boolean) => void] {
    const on = useSyncExternalStore(subscribe, () => loadOneClickAbility());
    const setOn = useCallback((next: boolean) => {
        saveOneClickAbility(next);
        listeners.forEach((l) => l());
    }, []);
    return [on, setOn];
}
