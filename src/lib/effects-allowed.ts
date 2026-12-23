import {
    DEFAULT_EFFECTS_PREFERENCE,
    type EffectsPreference,
} from "./user-preferences";

/**
 * The Settings → Motion "Effects" switch (issue #7428) for JS-driven
 * decorative layers (card tilt, arrival glow). Off disables DECORATION only —
 * never a state-bearing animation (tap rotation, a card changing zone). Same
 * module-store shape as `motion-allowed.ts`, written by `UserPreferencesEffect`.
 * CSS-only decoration reads `[data-effects="off"]` (`src/index.css`).
 */
let current: EffectsPreference = DEFAULT_EFFECTS_PREFERENCE;
const listeners = new Set<() => void>();

export function setEffectsPreference(value: EffectsPreference): void {
    if (value === current) return;
    current = value;
    for (const listener of listeners) listener();
}

export function getEffectsPreference(): EffectsPreference {
    return current;
}

export function subscribeEffectsPreference(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
