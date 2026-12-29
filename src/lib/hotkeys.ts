/**
 * The app's hotkey DECLARATIONS (issue #9833): one row per binding, read by
 * every place a hotkey shows up —
 *
 * - the window `keydown` handlers, through {@link matchesHotkey} (the key a
 *   handler reacts to IS the declared key);
 * - the `Keycap` primitive (`ui/keycap.tsx`), next to a control's label or
 *   inside an icon-only control's tooltip;
 * - `aria-keyshortcuts`, through {@link ariaKeyShortcuts};
 * - the board's hotkeys legend, through {@link hotkeysForScope}.
 *
 * Before this table the legend was a second, hand-written list beside the
 * bindings in the hooks, and the controller's `shortcut` field a third: a new
 * binding could be missing from the legend, and the legend could list a key
 * that no longer worked. A row here is the one place a binding is named.
 *
 * Pure data — no React, no DOM beyond the `KeyboardEvent` shape the matcher
 * reads. Admission guards (typing target, auto-repeat, modifiers, open
 * dialog) stay with each handler: they differ per binding by design.
 */

/** A key a hotkey is pressed with. Letters are upper-case; `"Mod"` is ⌘ on a
 *  Mac and Ctrl elsewhere. */
export type HotkeyKey =
    | "Space"
    | "Enter"
    | "Escape"
    | "Mod"
    | "`"
    | "/"
    | "+"
    | "-"
    | HotkeyDigit
    | HotkeyLetter;

/** A digit key: a numbered choice, never a remap target. */
export type HotkeyDigit = "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9";

/** A letter key — every one a user can remap an action to. */
export type HotkeyLetter =
    | "A"
    | "B"
    | "C"
    | "D"
    | "E"
    | "F"
    | "G"
    | "H"
    | "I"
    | "J"
    | "K"
    | "L"
    | "M"
    | "N"
    | "O"
    | "P"
    | "Q"
    | "R"
    | "S"
    | "T"
    | "U"
    | "V"
    | "W"
    | "X"
    | "Y"
    | "Z";

/** A pointer gesture a hotkey is completed with (`Mod` + click). Drawn as a
 *  keycap in the legend, but never part of `aria-keyshortcuts`, which only
 *  names keys. */
export type HotkeyGesture = "click" | "scroll";

/** Which surface a binding is live on — the legend lists one scope. */
export type HotkeyScope =
    | "board"
    | "manual"
    | "draft"
    | "review"
    | "deck"
    | "debug"
    | "app";

export interface Hotkey {
    /** Pressed together, in order: `["Mod", "click"]`. */
    readonly keys: readonly (HotkeyKey | HotkeyGesture)[];
    /** What the binding does, in the legend's words. */
    readonly label: string;
    readonly scopes: readonly HotkeyScope[];
}

/** Every declared binding. Order is the legend's order within a scope. */
export const HOTKEYS = {
    // GRE board — `useControllerActions`, `usePromptCollapseHotkey`,
    // `usePauseMenuHotkey`, `useTargetingCancelGestures`, `useSkipHotkey`.
    passPriority: {
        keys: ["Space"],
        label: "Pass priority / confirm",
        scopes: ["board"],
    },
    passUntilAction: {
        keys: ["Enter"],
        label: "Pass until opponent acts",
        scopes: ["board"],
    },
    passTurn: { keys: ["P"], label: "Pass turn", scopes: ["board"] },
    autoTap: {
        keys: ["A"],
        label: "Auto-tap while paying a cost",
        scopes: ["board"],
    },
    undo: { keys: ["U"], label: "Undo / cancel cast", scopes: ["board"] },
    collapsePrompt: {
        keys: ["C"],
        label: "Collapse / expand the open prompt",
        scopes: ["board"],
    },
    skip: {
        keys: ["N"],
        label: "Skip / decline the open prompt",
        scopes: ["board"],
    },
    keepPriority: {
        keys: ["Mod", "click"],
        label: "Keep priority after casting",
        scopes: ["board"],
    },
    cancel: {
        keys: ["Escape"],
        label: "Cancel a payment or a target choice",
        scopes: ["board"],
    },
    pauseMenu: {
        keys: ["Escape"],
        label: "Open the game menu",
        scopes: ["board", "manual"],
    },
    // Manual Board — `useManualHotkeys`, `useManualSeatSwitchHotkey`.
    manualNextPhase: {
        keys: ["Space"],
        label: "Next phase",
        scopes: ["manual"],
    },
    manualEndTurn: { keys: ["Enter"], label: "End turn", scopes: ["manual"] },
    manualSwitchSeat: {
        keys: ["S"],
        label: "Switch seat (solo game)",
        scopes: ["manual"],
    },
    // Draft Room — `useDraftKeyboardPicks`, `useDraftStartNowHotkey`.
    draftPick: {
        keys: ["Enter"],
        label: "Pick the selected card",
        scopes: ["draft"],
    },
    draftPickToSideboard: {
        keys: ["S"],
        label: "Pick the selected card to the sideboard",
        scopes: ["draft"],
    },
    draftStartNow: {
        keys: ["Space"],
        label: "Start the draft now",
        scopes: ["draft"],
    },
    draftResizePack: {
        keys: ["Mod", "scroll"],
        label: "Resize the whole pack",
        scopes: ["draft"],
    },
    // Playbook review — `usePlaybookReviewHotkeys` (issue #13801); its
    // numbered moves are `REVIEW_MOVE_HOTKEYS`.
    reviewBothStand: {
        keys: ["B"],
        label: "Both stand",
        scopes: ["review"],
    },
    // Deck editor — `useEditorKeys` (issue #15196): the last three act on the
    // selected card.
    deckQuickAdd: {
        keys: ["/"],
        label: "Go to the quick add",
        scopes: ["deck"],
    },
    deckAddCopy: { keys: ["+"], label: "Add a copy", scopes: ["deck"] },
    deckRemoveCopy: { keys: ["-"], label: "Remove a copy", scopes: ["deck"] },
    deckMoveCopy: {
        keys: ["S"],
        label: "Move a copy to the other zone",
        scopes: ["deck"],
    },
    // App shell — `CardSearchProvider` (issue #12184). `Mod` + K: ⌘K on a Mac,
    // Ctrl+K elsewhere.
    searchCards: {
        keys: ["Mod", "K"],
        label: "Search cards",
        scopes: ["app"],
    },
    // Tester debug sheet — `DebugSheetProvider`.
    toggleDebugSheet: {
        keys: ["`"],
        label: "Toggle the debug sheet",
        scopes: ["debug"],
    },
} as const satisfies Record<string, Hotkey>;

/** The Playbook review's numbered moves (issue #13801): 1 to 9, by row. A
 *  move past the ninth has a button and no key. */
export const REVIEW_MOVE_HOTKEYS: readonly Hotkey[] = (
    ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const
).map((digit) => ({
    keys: [digit],
    label: `Rule move ${digit} right`,
    scopes: ["review"],
}));

export type HotkeyId = keyof typeof HOTKEYS;

/** The bindings live on one surface, in declaration order — what the hotkeys
 *  legend renders. `registry` is a parameter so a test can prove a row added
 *  to the table reaches the legend. */
export function hotkeysForScope(
    scope: HotkeyScope,
    registry: Readonly<Record<string, Hotkey>> = HOTKEYS
): Hotkey[] {
    return Object.values(registry)
        .filter((h) => h.scopes.includes(scope))
        .map(effectiveHotkey);
}

const GESTURES: readonly string[] = ["click", "scroll"];

function isGesture(key: string): key is HotkeyGesture {
    return GESTURES.includes(key);
}

/** Does this keystroke press the hotkey's (single, non-modifier) key?
 *
 *  Space and Enter accept either `key` or `code`: the handlers this replaced
 *  read one or the other (`e.code === "Space"` in the controller,
 *  `e.key === " "` on the Manual Board), and both name the same key on every
 *  layout this app runs on. Letters match case-insensitively. A chord or a
 *  gesture (`Mod` + click) never matches a bare keystroke — its handler reads
 *  the pointer event. Guards (repeat, modifiers, typing target) are the
 *  caller's. */
export function matchesHotkey(
    event: Pick<KeyboardEvent, "key" | "code"> &
        Partial<Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey">>,
    declared: Hotkey
): boolean {
    const hotkey = effectiveHotkey(declared);
    if (hotkey.keys.length !== 1) return false;
    const key = hotkey.keys[0];
    switch (key) {
        case "Space":
            return event.code === "Space" || event.key === " ";
        case "Enter":
            return event.key === "Enter" || event.code === "Enter";
        case "Escape":
            return event.key === "Escape";
        case "Mod":
        case "click":
        case "scroll":
            return false;
        default:
            // A remapped letter never fires on a chord (Cmd/Ctrl+K is the
            // card search, not "pass priority"): issue #7426.
            if (event.ctrlKey || event.metaKey || event.altKey) return false;
            // `key` can be absent on a synthetic keydown (Chrome autofill).
            return event.key?.toUpperCase() === key;
    }
}

/** `aria-keyshortcuts` for a hotkey (WAI-ARIA 1.2 § 6.7), or `undefined` when
 *  it involves a pointer gesture the attribute cannot express. */
export function ariaKeyShortcuts(declared: Hotkey): string | undefined {
    const hotkey = effectiveHotkey(declared);
    if (hotkey.keys.some(isGesture)) return undefined;
    return hotkey.keys
        .map((key) =>
            key === "Mod" ? (isMacPlatform() ? "Meta" : "Control") : key
        )
        .join("+");
}

/** ⌘ on Apple platforms, Ctrl elsewhere — what a `Mod` keycap reads. */
export function isMacPlatform(): boolean {
    return (
        typeof navigator !== "undefined" &&
        /Mac|iPod|iPhone|iPad/.test(navigator.platform)
    );
}

// ── Per-user remapping (issue #7426) ────────────────────────────────────────
//
// `HOTKEYS` stays the table of DEFAULTS and every call site keeps naming a row
// of it. A user's remap is a second, tiny table — action → key — published
// here by `UserPreferencesEffect` from the saved `userSettings.hotkeys`. The
// readers above (`matchesHotkey`, `ariaKeyShortcuts`, `hotkeysForScope`) and
// the `Keycap` resolve a declared row through it, so the handler, the badge,
// the aria attribute and the legend can never disagree on a key: they all ask
// the same resolver.

/** Actions whose key a user may change: the single-key, non-Escape bindings
 *  of the GRE board and the Manual Board. Escape stays the dismiss key. */
export const REMAPPABLE_HOTKEYS = [
    "passPriority",
    "passUntilAction",
    "passTurn",
    "autoTap",
    "undo",
    "collapsePrompt",
    "skip",
    "manualNextPhase",
    "manualEndTurn",
    "manualSwitchSeat",
] as const satisfies readonly HotkeyId[];

export type RemappableHotkeyId = (typeof REMAPPABLE_HOTKEYS)[number];

/** A user's remaps: only the actions that differ from their default. */
export type HotkeyOverrides = Partial<
    Record<RemappableHotkeyId, HotkeyLetter | "Space" | "Enter">
>;

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

function isRemapKey(key: unknown): key is HotkeyLetter | "Space" | "Enter" {
    return (
        key === "Space" ||
        key === "Enter" ||
        (typeof key === "string" && key.length === 1 && LETTERS.includes(key))
    );
}

function isRemappable(id: string): id is RemappableHotkeyId {
    return (REMAPPABLE_HOTKEYS as readonly string[]).includes(id);
}

/** The key a keystroke would bind, or `null` when it is not bindable (a
 *  modifier chord, Escape, a digit, …). */
export function keyFromEvent(
    event: Pick<
        KeyboardEvent,
        "key" | "code" | "ctrlKey" | "metaKey" | "altKey"
    >
): HotkeyLetter | "Space" | "Enter" | null {
    if (event.ctrlKey || event.metaKey || event.altKey) return null;
    if (event.code === "Space" || event.key === " ") return "Space";
    if (event.key === "Enter") return "Enter";
    const upper = event.key?.toUpperCase();
    return isRemapKey(upper) ? upper : null;
}

/** The scopes that can be live at the same time as `scope`: a board binding
 *  never competes with a Draft Room one, but `app` and `debug` are global. */
function scopesOverlap(a: Hotkey, b: Hotkey): boolean {
    const global = (s: HotkeyScope) => s === "app" || s === "debug";
    return a.scopes.some(
        (sa) => global(sa) || b.scopes.some((sb) => global(sb) || sb === sa)
    );
}

/** The key an action is bound to right now: its remap, else its default. */
export function resolveHotkey(
    id: HotkeyId,
    overrides: HotkeyOverrides = currentOverrides
): Hotkey {
    const declared: Hotkey = HOTKEYS[id];
    const key = isRemappable(id) ? overrides[id] : undefined;
    return key ? { ...declared, keys: [key] } : declared;
}

const ID_OF = new Map<Hotkey, HotkeyId>(
    (Object.keys(HOTKEYS) as HotkeyId[]).map((id) => [HOTKEYS[id], id])
);

/** A declared row (or a copy of one) resolved through the current remaps;
 *  a row that is not in `HOTKEYS` passes through. */
export function effectiveHotkey(hotkey: Hotkey): Hotkey {
    const id = ID_OF.get(hotkey);
    return id ? resolveHotkey(id) : hotkey;
}

/** The action another binding on an overlapping surface already holds `key`
 *  with, or `null` when `key` is free for `id`. */
export function findHotkeyConflict(
    id: RemappableHotkeyId,
    key: string,
    overrides: HotkeyOverrides
): HotkeyId | null {
    const mine = HOTKEYS[id];
    for (const other of Object.keys(HOTKEYS) as HotkeyId[]) {
        if (other === id) continue;
        const theirs = resolveHotkey(other, overrides);
        if (theirs.keys.length !== 1 || theirs.keys[0] !== key) continue;
        if (scopesOverlap(mine, theirs)) return other;
    }
    return null;
}

/** Binds `id` to `key`, or names the action that already holds it. A key
 *  equal to the default drops the entry — only deviations are stored. */
export function bindHotkey(
    overrides: HotkeyOverrides,
    id: RemappableHotkeyId,
    key: HotkeyLetter | "Space" | "Enter"
):
    | { ok: true; overrides: HotkeyOverrides }
    | { ok: false; conflict: HotkeyId } {
    const conflict = findHotkeyConflict(id, key, overrides);
    if (conflict) return { ok: false, conflict };
    const next: HotkeyOverrides = { ...overrides };
    if (HOTKEYS[id].keys[0] === key) delete next[id];
    else next[id] = key;
    return { ok: true, overrides: next };
}

/** The tolerant read of a saved record (same rule as `density`/`motion`): an
 *  unknown action, a key that cannot be bound, or a remap that would collide
 *  with another is dropped — a stale or hand-edited row never breaks play. */
export function sanitizeHotkeyOverrides(raw: unknown): HotkeyOverrides {
    if (!raw || typeof raw !== "object") return {};
    // Judge every candidate against the WHOLE record, not the prefix read so
    // far: a remap onto a key a later action has moved away from is valid.
    const cur: HotkeyOverrides = {};
    for (const id of REMAPPABLE_HOTKEYS) {
        const key = (raw as Record<string, unknown>)[id];
        if (isRemapKey(key) && HOTKEYS[id].keys[0] !== key) cur[id] = key;
    }
    for (const id of REMAPPABLE_HOTKEYS) {
        const key = cur[id];
        if (!key) continue;
        const holder = findHotkeyConflict(id, key, cur);
        if (!holder) continue;
        // Two remaps onto one key: the earlier action keeps it.
        const later =
            isRemappable(holder) &&
            cur[holder] === key &&
            REMAPPABLE_HOTKEYS.indexOf(holder) > REMAPPABLE_HOTKEYS.indexOf(id);
        if (later) delete cur[holder as RemappableHotkeyId];
        else delete cur[id];
    }
    return cur;
}

let currentOverrides: HotkeyOverrides = {};
const listeners = new Set<() => void>();

export function getHotkeyOverrides(): HotkeyOverrides {
    return currentOverrides;
}

/** Publishes the saved remaps (sanitised). Identity is kept when nothing
 *  changed, so a subscriber does not re-render on every query tick. */
export function setHotkeyOverrides(raw: unknown): void {
    const next = sanitizeHotkeyOverrides(raw);
    const same = JSON.stringify(next) === JSON.stringify(currentOverrides);
    if (same) return;
    currentOverrides = next;
    for (const l of listeners) l();
}

export function subscribeHotkeyOverrides(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}
