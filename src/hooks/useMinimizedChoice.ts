import { createContext, useCallback, useContext, useState } from "react";
import { resolvePendingTargetKind } from "@convex/gre/constants";
import type { PendingChoice, PendingTarget } from "~/types/game";
import { deriveChoiceKey } from "~/hooks/usePendingChoiceBuffer";

/** Client-only, per-choice minimize toggle for blocking choice dialogs
 *  (issue #315). Minimizing is purely a view state: it collapses the modal
 *  / banner into the controller ("Back to the choice") while the underlying Pending Choice
 *  (CR 608.2) stays active and priority stays frozen. It is NOT persisted to
 *  `GameState.pendingChoices`, never sent to the opponent, and never touches
 *  the submission flow.
 *
 *  State is per-choice: when the active Pending Choice resolves (its identity
 *  key changes, or the queue empties) the minimized flag resets, so a new
 *  choice always starts expanded. The buffered selection
 *  (`usePendingChoiceBuffer`) is a separate piece of state and survives a
 *  minimize/restore cycle unchanged — this hook only flips a boolean. */
/** The way back from a collapsed Focused Choice that is NOT a Pending Choice
 *  (a cast-flow picker, a confirm; PRD issue #11621 § B, issue #11651): the
 *  controller pod shows `label` and calls `restore`. */
export type LocalCollapse = { label: string; restore: () => void };

export type MinimizedChoice = {
    /** The collapsed local choice, if any (`useLocalFocusedChoice`). */
    localCollapse?: LocalCollapse | null;
    setLocalCollapse?: (entry: LocalCollapse | null) => void;
    /** True when the active choice's dialog is currently collapsed. */
    isMinimized: boolean;
    /** Collapse the active dialog into the controller. */
    minimize: () => void;
    /** Restore the full dialog. */
    restore: () => void;
};

export const MinimizedChoiceContext = createContext<MinimizedChoice | null>(
    null
);

/** Identity of a target selection: what is being aimed and which of its
 *  target groups (CR 601.2c) is being answered. `selected` is left out: a pick
 *  does not make it another question. */
function deriveTargetKey(target: PendingTarget | undefined): string | null {
    if (!target) return null;
    return [
        "target",
        target.playerId,
        resolvePendingTargetKind(target.kind),
        target.cardInstanceId,
        target.abilityId ?? "",
        target.remainingRequirements?.length ?? 0,
    ].join(":");
}

/** Owns the minimize flag for the active pending choice or target selection.
 *  Mounted by the board so every surface that asks shares one toggle. Resets
 *  when the question's identity changes (next choice in a chain, next target
 *  group, or nothing left to ask). */
export function useMinimizedChoiceState(
    activeChoice: PendingChoice | undefined,
    pendingTarget?: PendingTarget
): MinimizedChoice {
    const [isMinimized, setIsMinimized] = useState(false);
    const [localCollapse, setLocalCollapse] = useState<LocalCollapse | null>(
        null
    );

    const choiceKey =
        deriveChoiceKey(activeChoice) ?? deriveTargetKey(pendingTarget);

    // Reset when the choice identity changes — same render-time pattern the
    // buffer uses. A fresh Pending Choice always starts expanded.
    // https://react.dev/reference/react/useState#storing-information-from-previous-renders
    const [trackedKey, setTrackedKey] = useState<string | null>(choiceKey);
    if (trackedKey !== choiceKey) {
        setTrackedKey(choiceKey);
        setIsMinimized(false);
    }

    const minimize = useCallback(() => setIsMinimized(true), []);
    const restore = useCallback(() => setIsMinimized(false), []);

    return {
        isMinimized,
        minimize,
        restore,
        localCollapse,
        setLocalCollapse,
    };
}

export function useMinimizedChoice(): MinimizedChoice {
    const ctx = useContext(MinimizedChoiceContext);
    if (!ctx)
        throw new Error(
            "useMinimizedChoice must be used within MinimizedChoiceContext.Provider"
        );
    return ctx;
}
