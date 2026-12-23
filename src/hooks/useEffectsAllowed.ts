import { useSyncExternalStore } from "react";
import {
    getEffectsPreference,
    subscribeEffectsPreference,
} from "~/lib/effects-allowed";

/** May decorative layers render? `false` when Settings → Effects is Off
 *  (issue #7428). Never gate a state-bearing animation on this. */
export function useEffectsAllowed(): boolean {
    return (
        useSyncExternalStore(
            subscribeEffectsPreference,
            getEffectsPreference,
            getEffectsPreference
        ) !== "off"
    );
}
