import {
    DEFAULT_MOTION_PREFERENCE,
    type MotionPreference,
} from "./user-preferences";

/**
 * The one answer to "may this animate?" (issue #11672, PRD #11670): the OS's
 * reduced-motion setting combined with Tolaria's own Motion preference.
 * "system" follows the OS; "reduced" collapses motion whatever the OS says. The
 * preference can only switch motion OFF, never force it on over the OS.
 */
export function resolveMotionAllowed(
    systemReduced: boolean,
    preference: MotionPreference
): boolean {
    return !systemReduced && preference !== "reduced";
}

// Module-level publication of the saved Motion preference, written by
// `UserPreferencesEffect` (the one Convex subscription to Settings) and read by
// `useMotionAllowed` — same shape as `preview-preference-store.ts`, plus a
// subscribe surface because animations must follow a Settings change live.
let current: MotionPreference = DEFAULT_MOTION_PREFERENCE;
const listeners = new Set<() => void>();

export function setMotionPreference(value: MotionPreference): void {
    if (value === current) return;
    current = value;
    for (const listener of listeners) listener();
}

export function getMotionPreference(): MotionPreference {
    return current;
}

export function subscribeMotionPreference(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

// Test-only reset: module state outlives `cleanup()` between test files.
export function resetMotionPreferenceForTests(): void {
    current = DEFAULT_MOTION_PREFERENCE;
    listeners.clear();
}
