import { useEffect, useRef } from "react";
import { isEditableTarget } from "~/lib/editable-target";
import { HOTKEYS, matchesHotkey } from "~/lib/hotkeys";

const NON_TEXT_INPUTS = new Set([
    "number",
    "checkbox",
    "radio",
    "range",
    "button",
    "submit",
    "reset",
]);

/** Text entry keeps Space for typing; a number field, a checkbox and the
 *  like confirm on it. */
function keepsSpaceForTyping(target: EventTarget | null): boolean {
    if (!isEditableTarget(target)) return false;
    return !(
        target instanceof HTMLInputElement && NON_TEXT_INPUTS.has(target.type)
    );
}

/** The Focused Choice's confirm key (issue #15417): the declared
 *  `passPriority` key, remap included, presses the choice's confirm button
 *  whatever has focus. It listens on the window's CAPTURE phase, ahead of the
 *  focused control and of the board's own window hotkeys
 *  (`useControllerActions`), and stops the event there, so one keystroke is one
 *  answer.
 *
 *  - `confirm` null: the choice has no confirm button (the click is the
 *    answer) and the key is not claimed.
 *  - `confirm.disabled`: the key does nothing, and reaches nothing.
 *  - auto-repeat is swallowed, never answered twice.
 *  - `active` false: a collapsed choice answers nothing. */
export function useFocusedChoiceConfirmHotkey(
    active: boolean,
    confirm: { onClick: () => void; disabled?: boolean } | undefined
): void {
    const confirmRef = useRef(confirm);
    useEffect(() => {
        confirmRef.current = confirm;
    });
    const claims = active && confirm !== undefined;

    useEffect(() => {
        if (!claims) return;
        function claimed(e: KeyboardEvent): boolean {
            return (
                matchesHotkey(e, HOTKEYS.passPriority) &&
                !e.ctrlKey &&
                !e.metaKey &&
                !e.altKey &&
                !keepsSpaceForTyping(e.target)
            );
        }
        function onKeyDown(e: KeyboardEvent) {
            if (!claimed(e)) return;
            e.preventDefault();
            e.stopPropagation();
            const current = confirmRef.current;
            if (e.repeat || !current || current.disabled) return;
            current.onClick();
        }
        // A button presses on Space's keyup in some browsers: the keydown's
        // answer must not be followed by a second press of the focused control.
        function onKeyUp(e: KeyboardEvent) {
            if (!claimed(e)) return;
            e.preventDefault();
            e.stopPropagation();
        }
        window.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("keyup", onKeyUp, true);
        return () => {
            window.removeEventListener("keydown", onKeyDown, true);
            window.removeEventListener("keyup", onKeyUp, true);
        };
    }, [claims]);
}
