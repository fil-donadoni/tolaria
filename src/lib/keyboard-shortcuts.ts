/**
 * The shared admission rules for a window-level keyboard shortcut (issue
 * #2593).
 *
 * Extracted from `useDraftKeyboardPicks` (#2587) when the second and third
 * consumers arrived — the deckbuilder's `/`-focuses-search binding and the
 * editing surfaces' Escape. Three copies of "is the user typing?" is exactly
 * the shape that drifts: the Draft Room's copy already knew about
 * `isContentEditable` and an open `[role=dialog]`, and a hand-rolled second
 * copy would not have.
 */

import { isMacPlatform } from "~/lib/hotkeys";

/** The shared fields that are not native form elements but own their keys all
 *  the same: the select (type-ahead, on the field and in its list), the
 *  checkbox and the radio (issue #11629). */
const SHARED_FIELD_SELECTOR = [
    "select-trigger",
    "select-content",
    "checkbox",
    "radio-group-item",
]
    .map((slot) => `[data-slot="${slot}"]`)
    .join(",");

/** Where a key event came from — a typing context swallows the shortcut. */
export function isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target.isContentEditable ||
        target.closest(SHARED_FIELD_SELECTOR) !== null
    );
}

/** A modal is on screen. Used as a "someone else owns the keyboard" test: the
 *  Inspect Overlay, `ui/dialog.tsx` and `ui/bottom-sheet.tsx` all render
 *  `role="dialog"`. */
export function isDialogOpen(doc: Document = document): boolean {
    return doc.querySelector("[role=dialog]") !== null;
}

/**
 * Should a window-level shortcut act on this event?
 *
 * Rejects an already-handled event, any modifier combination (those belong to
 * the browser and the OS), and a key typed into a field. By default it also
 * defers to an open dialog — pass `whileDialogOpen` for a binding that IS the
 * dialog's own (Escape).
 */
export function acceptsShortcut(
    event: KeyboardEvent,
    options: { whileDialogOpen?: boolean } = {}
): boolean {
    if (event.defaultPrevented) return false;
    if (event.metaKey || event.ctrlKey || event.altKey) return false;
    if (isTypingTarget(event.target)) return false;
    if (!options.whileDialogOpen && isDialogOpen()) return false;
    return true;
}

/** Is the platform's command modifier (⌘ on a Mac, Ctrl elsewhere) the ONLY
 *  modifier held? Shift and Alt change the chord, and the OTHER platform's
 *  modifier is a different chord altogether (Ctrl+K on a Mac is kill-line). */
export function isModChord(
    event: Pick<KeyboardEvent, "metaKey" | "ctrlKey" | "altKey" | "shiftKey">,
    mac: boolean = isMacPlatform()
): boolean {
    if (event.altKey || event.shiftKey) return false;
    return mac
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey;
}

/**
 * Should a window-level `Mod`+key shortcut act on this event? The deliberate
 * counterpart of {@link acceptsShortcut} (issue #12184): that one turns away
 * every modifier because a bare key belongs to the page; this one ADMITS the
 * platform's command chord and nothing else.
 *
 * It fires from a text field (the command-palette convention — `Mod` + K is
 * never typed text), and defers to an open dialog through the same
 * {@link isDialogOpen} test, unless `whileDialogOpen` — the binding that
 * closes its own dialog.
 */
export function acceptsModShortcut(
    event: KeyboardEvent,
    options: { whileDialogOpen?: boolean } = {}
): boolean {
    if (event.defaultPrevented || event.repeat) return false;
    if (!isModChord(event)) return false;
    if (!options.whileDialogOpen && isDialogOpen()) return false;
    return true;
}
