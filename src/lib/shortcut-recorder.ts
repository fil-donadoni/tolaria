import { useSyncExternalStore } from "react";
import type { ShortcutStep } from "@convex/gre/types";

/**
 * The iteration the player has just taken by hand, as their client saw it —
 * the `steps` the server certifies into a shortcut offer (CR 732.2a,
 * `getShortcutOffer`). A VIEW-side note, never trusted: the server replays
 * whatever it is sent and refuses what is not a loop, so a step this recorder
 * misses only means no "repeat ×N" is offered.
 *
 * A loop opens on an activation made with an empty stack (the server refuses
 * any other opening), so such an activation starts a fresh iteration and every
 * later choice joins it. Only the choices a `ShortcutStep` can name are
 * recorded: an activation that asked for a mode, an X or a life payment is not
 * one, and neither is anything the engine decided.
 */

/** Mirrors `MAX_SHORTCUT_STEPS` (`convex/gre/shortcut.ts`): the server refuses
 *  a longer iteration, so the client never keeps one. */
const RECORDER_STEP_CAP = 16;

let steps: readonly ShortcutStep[] = [];
const listeners = new Set<() => void>();

function publish(next: readonly ShortcutStep[]): void {
    steps = next;
    listeners.forEach((l) => l());
}

/** Notes one choice the player made. `stackWasEmpty` says whether the stack
 *  was empty when it was made — an activation on an empty stack begins a new
 *  iteration. */
export function recordShortcutStep(
    step: ShortcutStep,
    stackWasEmpty: boolean
): void {
    if (step.kind === "activate-ability" && stackWasEmpty) {
        publish([step]);
        return;
    }
    // A choice before any opening activation belongs to no iteration.
    if (steps.length === 0) return;
    publish(steps.length >= RECORDER_STEP_CAP ? [] : [...steps, step]);
}

/** Forgets the iteration — the game moved on without it. */
export function clearShortcutSteps(): void {
    if (steps.length > 0) publish([]);
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** The recorded iteration, re-rendering on change. */
export function useRecordedShortcutSteps(): readonly ShortcutStep[] {
    return useSyncExternalStore(
        subscribe,
        () => steps,
        () => steps
    );
}
