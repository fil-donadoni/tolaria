import { useEffect, useRef } from "react";
import { isEditableTarget } from "~/lib/editable-target";
import { HOTKEYS, matchesHotkey } from "~/lib/hotkeys";

/** Overlays that own <kbd>Escape</kbd> / right-click themselves: while one is
 *  open the gesture is ITS dismissal, not the target choice's cancel. */
const OVERLAY_SELECTORS = [
    // `:not([hidden])` — a collapsed Focused Choice stays mounted.
    '[data-slot="dialog-content"]:not([hidden])',
    '[data-slot="popover-content"]',
    '[data-slot="context-menu-content"]',
    '[data-slot="card-menu-content"]',
    '[data-slot="sheet-content"]',
].join(",");

/** An open attachment spread takes Escape for itself, but not the right-click:
 *  on its cards that still cancels, as on the rest of the board. */
const ESCAPE_OWNERS = `${OVERLAY_SELECTORS},[data-attachment-spread]`;

/** Escape or right-click backs out of an open target choice (issue #9163,
 *  Arena parity). Capture phase + `stopPropagation`, so the board's Escape →
 *  pause menu (`usePauseMenuHotkey`, bubble phase) and a card's context menu
 *  do not fire on the same gesture. Attached only while `active`. */
export function useTargetingCancelGestures(
    active: boolean,
    cancel: () => void
): void {
    const cancelRef = useRef(cancel);
    useEffect(() => {
        cancelRef.current = cancel;
    }, [cancel]);

    useEffect(() => {
        if (!active) return;
        const isOpen = (overlays: string) => !!document.querySelector(overlays);
        const onKeyDown = (e: KeyboardEvent) => {
            if (!matchesHotkey(e, HOTKEYS.cancel)) return;
            if (isEditableTarget(e.target) || isOpen(ESCAPE_OWNERS)) return;
            e.preventDefault();
            e.stopPropagation();
            cancelRef.current();
        };
        const onContextMenu = (e: MouseEvent) => {
            if (isOpen(OVERLAY_SELECTORS)) return;
            e.preventDefault();
            e.stopPropagation();
            cancelRef.current();
        };
        window.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("contextmenu", onContextMenu, true);
        return () => {
            window.removeEventListener("keydown", onKeyDown, true);
            window.removeEventListener("contextmenu", onContextMenu, true);
        };
    }, [active]);
}
