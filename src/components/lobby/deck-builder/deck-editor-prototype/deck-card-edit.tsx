// PROTOTYPE — what the deck page's own tile and row need to become editable:
// the zone they sit in, the stepper that replaces the copy badge, dragging.
import { useContext, type ReactNode } from "react";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import { DeckEditContext, DeckZoneContext } from "./deck-edit-context";
import RowStepper from "./row-stepper";

export function useDeckCardEdit(
    row: DeckRow,
    shape: "tile" | "row"
): {
    controls: ReactNode;
    drag: { draggable: true; onDragStart: () => void; onDragEnd: () => void };
    illegal: boolean;
} | null {
    const editor = useContext(DeckEditContext);
    const zone = useContext(DeckZoneContext);
    if (!editor) return null;
    return {
        controls: (
            <RowStepper editor={editor} row={row} zone={zone} shape={shape} />
        ),
        drag: {
            draggable: true,
            onDragStart: () => editor.setDrag({ row, from: zone }),
            onDragEnd: () => editor.setDrag(null),
        },
        illegal: editor.illegal(row.name),
    };
}
