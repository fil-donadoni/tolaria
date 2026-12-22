import { useSyncExternalStore } from "react";
import {
    getHotkeyOverrides,
    subscribeHotkeyOverrides,
    type HotkeyOverrides,
} from "~/lib/hotkeys";

/** The user's saved hotkey remaps (issue #7426), live: a component that draws
 *  a key (`Keycap`, the legend) re-renders when Settings → Controls changes
 *  one. The resolver functions in `~/lib/hotkeys` read the same store. */
export function useHotkeyOverrides(): HotkeyOverrides {
    return useSyncExternalStore(
        subscribeHotkeyOverrides,
        getHotkeyOverrides,
        getHotkeyOverrides
    );
}
