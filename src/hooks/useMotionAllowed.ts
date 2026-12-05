import { useSyncExternalStore } from "react";
import {
    getMotionPreference,
    resolveMotionAllowed,
    subscribeMotionPreference,
} from "~/lib/motion-allowed";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeSystemReduced(onChange: () => void): () => void {
    if (typeof window === "undefined" || !window.matchMedia) return () => {};
    const query = window.matchMedia(REDUCED_MOTION_QUERY);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
}

function getSystemReduced(): boolean {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/**
 * May this animate? (issue #11672, PRD #11670.) `false` when the OS asks for
 * reduced motion OR the user chose "Reduced" in Settings → Motion; `true`
 * otherwise. The ONLY thing new animations read — never `useReducedMotion`
 * from `motion/react` (it sees the OS alone), never `matchMedia` directly. With
 * motion off an animated change is an instant state change: nothing is hidden.
 * CSS-only motion needs no hook: it reads the `--motion-*` tokens, which
 * collapse under the same two conditions (`src/index.css`).
 */
export function useMotionAllowed(): boolean {
    const systemReduced = useSyncExternalStore(
        subscribeSystemReduced,
        getSystemReduced,
        () => false
    );
    const preference = useSyncExternalStore(
        subscribeMotionPreference,
        getMotionPreference,
        getMotionPreference
    );
    return resolveMotionAllowed(systemReduced, preference);
}
