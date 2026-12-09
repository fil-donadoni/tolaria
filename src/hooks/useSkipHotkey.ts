import { useEffect, useRef } from "react";
import { isEditableTarget } from "~/lib/editable-target";
import { HOTKEYS, matchesHotkey } from "~/lib/hotkeys";

/** One registered skip handler; `current` is read at keystroke time so a
 *  re-render never re-registers (and never reorders) the prompt. */
type SkipEntry = { readonly handler: { current: () => void } };

/** The prompts that offer a skip right now, oldest first. N answers the LAST
 *  one — the prompt mounted most recently is the one on top (a graveyard
 *  picker opens over the board-level prompt, and one keystroke must not
 *  answer both). */
const entries: SkipEntry[] = [];

function onKeyDown(e: KeyboardEvent) {
    if (!matchesHotkey(e, HOTKEYS.skip)) return;
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (isEditableTarget(e.target)) return;
    const top = entries[entries.length - 1];
    if (!top) return;
    e.preventDefault();
    top.handler.current();
}

/** `N` skips / declines the open prompt (issue #10458): the one binding behind
 *  every decline-type button (Skip, Decline, No, Don't pay, an empty
 *  zero-minimum pick). Same acceptance rules as the other board hotkeys — no
 *  modifiers, no key repeat, never while typing in a field — and only the
 *  topmost prompt that offers a skip answers.
 *
 *  Pass `null` while the prompt offers no skip (nothing registers, so N does
 *  nothing). `onSkip` should be the SAME function the button's `onClick` runs,
 *  so the key and the button commit through one code path. */
export function useSkipHotkey(onSkip: (() => void) | null): void {
    const handler = useRef<() => void>(() => {});
    const offered = onSkip !== null;

    useEffect(() => {
        handler.current = onSkip ?? (() => {});
    }, [onSkip]);

    useEffect(() => {
        if (!offered) return;
        const entry: SkipEntry = { handler };
        entries.push(entry);
        if (entries.length === 1) window.addEventListener("keydown", onKeyDown);
        return () => {
            entries.splice(entries.indexOf(entry), 1);
            if (entries.length === 0)
                window.removeEventListener("keydown", onKeyDown);
        };
    }, [offered]);
}
