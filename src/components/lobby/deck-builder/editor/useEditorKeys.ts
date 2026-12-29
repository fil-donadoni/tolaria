import { useEffect, useEffectEvent, type RefObject } from "react";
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
        if (e.key === "/") {
            e.preventDefault();
            quickAdd.current?.focus();
            return;
        }
        if (!selected) return;
        const zone = editor.copies(selected.cardId).main > 0 ? "main" : "side";
        if (e.key === "+" || e.key === "=") editor.add(selected, "main");
        else if (e.key === "-") editor.remove(selected.cardId, zone);
        else if (e.key.toLowerCase() === "s")
            editor.move(selected.cardId, zone);
    });
    useEffect(() => {
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);
}
