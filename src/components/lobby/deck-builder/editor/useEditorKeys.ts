import { useEffect, useEffectEvent, type RefObject } from "react";
import { HOTKEYS, matchesHotkey } from "~/lib/hotkeys";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import { acceptsShortcut } from "~/lib/keyboard-shortcuts";
import type { DeckEditor } from "./useDeckEditor";

/** "/" goes to the quick add; "+", "−" and "S" act on the selected card. Not
 *  while typing, nor in a dialog. ⌘/Ctrl+Z is `useDeckUndo`'s. */
export function useEditorKeys(
    editor: DeckEditor,
    selected: DeckRow | null,
    quickAdd: RefObject<HTMLInputElement | null>
) {
    const onKey = useEffectEvent((e: KeyboardEvent) => {
        if (!acceptsShortcut(e)) return;
        if (matchesHotkey(e, HOTKEYS.deckQuickAdd)) {
            e.preventDefault();
            quickAdd.current?.focus();
            return;
        }
        if (!selected) return;
        const { main, side } = editor.copies(selected.cardId);
        const zone = main === 0 && side > 0 ? "side" : "main";
        // "=" is "+" without Shift.
        if (e.key === "=" || matchesHotkey(e, HOTKEYS.deckAddCopy))
            editor.add(selected, zone);
        else if (matchesHotkey(e, HOTKEYS.deckRemoveCopy))
            editor.remove(selected.cardId, zone);
        else if (matchesHotkey(e, HOTKEYS.deckMoveCopy))
            editor.move(selected.cardId, zone);
    });
    useEffect(() => {
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);
}
