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
 *  Inspect Overlay, `ui/dialog.tsx` and `ui/sheet.tsx` all render
 *  `role="dialog"`, the confirm (`ui/alert-dialog.tsx`) `alertdialog`. */
export function isDialogOpen(doc: Document = document): boolean {
    return doc.querySelector("[role=dialog], [role=alertdialog]") !== null;
}

/** The dialogs that can own the keyboard: on screen (not inert, hidden or
 *  `aria-hidden`) and not an explicitly non-modal surface. */
function liveDialogs(doc: Document): Element[] {
    return [...doc.querySelectorAll("[role=dialog]")].filter(
        (d) =>
            d.getAttribute("aria-modal") !== "false" &&
            d.closest("[inert], [hidden], [aria-hidden=true]") === null
    );
}

/**
 * Does `el` belong to the topmost open modal surface (issue #10456)? The
 * answer is the element's OWN dialog ancestor, compared with the last live
 * dialog in DOM order — a bare "last `[role=dialog]`" query lets a hidden or
 * non-modal portal that mounts later steal the arrows. A dialog nested inside
 * the owner (a popup within it) is still the owner's surface. No dialog
 * ancestor at all means the element sits under every dialog: never.
 */
export function isInTopmostDialog(
    el: Element | null,
    doc: Document = document
): boolean {
    const owner = el?.closest("[role=dialog]");
    if (!owner) return false;
    const dialogs = liveDialogs(doc);
    const top = dialogs[dialogs.length - 1];
    return top === undefined || top === owner || owner.contains(top);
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
