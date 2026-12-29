import { useCallback, useEffect, useRef, useState } from "react";
import type { WorkingDeck } from "~/components/deckbuilder/deckBuilderVariant";
import { isEditableTarget } from "~/lib/editable-target";
import { isDialogOpen } from "~/lib/keyboard-shortcuts";
import {
    EMPTY_DECK_UNDO_STACK,
    applyUndoSnapshot,
    deckEditChanged,
    isUndoShortcut,
    popUndo,
    pushUndo,
    snapshotDeck,
    type DeckUndoStack,
} from "~/lib/deckUndoStack";

type DeckUpdater = (deck: WorkingDeck) => WorkingDeck;

export interface DeckUndo {
    /** `updateDeck` that also records an undo step when the edit changed the
     *  card zones or layout. Route add / remove / move gestures through it. */
    trackedUpdate: (updater: DeckUpdater) => void;
    undo: () => void;
    canUndo: boolean;
}

/**
 * Per-editing-session undo for the Constructed deckbuilder (issue #11657).
 * The stack lives in component state, so it spans autosaves (a save never
 * touches it) and dies with the screen. Ctrl+Z / Cmd+Z is bound on `window`
 * and ignored while the player types in a field or a dialog is open.
 */
export function useDeckUndo(
    deck: WorkingDeck,
    updateDeck: (updater: DeckUpdater) => void
): DeckUndo {
    const [stack, setStack] = useState<DeckUndoStack>(EMPTY_DECK_UNDO_STACK);

    // The newest deck as of the last edit THIS hook routed, so two gestures in
    // one tick (before a re-render) each snapshot the right "before".
    const latest = useRef(deck);
    useEffect(() => {
        latest.current = deck;
    }, [deck]);

    // One gesture can fire several edits in the same tick (a sideboard-to-
    // column drop is a move AND a pin): only the first records a step, so one
    // Undo reverts the whole gesture.
    const stepOpen = useRef(false);

    const trackedUpdate = useCallback(
        (updater: DeckUpdater) => {
            const before = latest.current;
            const after = updater(before);
            if (deckEditChanged(before, after) && !stepOpen.current) {
                stepOpen.current = true;
                queueMicrotask(() => {
                    stepOpen.current = false;
                });
                setStack((s) => pushUndo(s, snapshotDeck(before)));
            }
            latest.current = after;
            updateDeck(updater);
        },
        [updateDeck]
    );

    const undo = useCallback(() => {
        const { stack: rest, snapshot } = popUndo(stack);
        if (!snapshot) return;
        setStack(rest);
        latest.current = applyUndoSnapshot(latest.current, snapshot);
        updateDeck((d) => applyUndoSnapshot(d, snapshot));
    }, [stack, updateDeck]);

    const canUndo = stack.length > 0;

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (!isUndoShortcut(event) || isEditableTarget(event.target)) {
                return;
            }
            if (!canUndo || isDialogOpen()) return;
            event.preventDefault();
            undo();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [canUndo, undo]);

    return { trackedUpdate, undo, canUndo };
}
