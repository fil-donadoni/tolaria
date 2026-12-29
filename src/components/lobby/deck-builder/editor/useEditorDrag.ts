import { useState, type DragEvent } from "react";
import { parseColumnId, type GroupingKind } from "@convex/deckLayout";
import { groupDeckRows, SIDEBOARD_GROUP } from "~/lib/deck-page/deckPageGroups";
import type {
    DeckGroup,
    DeckGroupExtras,
    DeckRow,
    DeckZone,
} from "~/lib/deck-page/deckPageTypes";
import type { DeckEditor } from "./useDeckEditor";

export interface DraggedCard {
    row: DeckRow;
    from: DeckZone | "search";
}

/** Cards are dragged with the browser's own drag: between zones, from the
 *  search into the deck, out of it, and onto a column of the Piles, where
 *  they stay (a Card Pin). */
export function useEditorDrag(editor: DeckEditor, grouping: GroupingKind) {
    const [dragged, setDragged] = useState<DraggedCard | null>(null);
    const [over, setOver] = useState<string | null>(null);
    const end = () => {
        setDragged(null);
        setOver(null);
    };

    /** Props of a card that can be dragged. */
    const source = (row: DeckRow, from: DraggedCard["from"]) => ({
        draggable: true as const,
        onDragStart: (e: DragEvent<HTMLElement>) => {
            // Firefox starts no drag without data.
            e.dataTransfer?.setData("text/plain", row.name);
            setDragged({ row, from });
        },
        onDragEnd: end,
    });

    /** Props of a place that takes the dragged card. */
    const target = (key: string, onDrop: (card: DraggedCard) => void) => ({
        onDragOver: (e: DragEvent<HTMLElement>) => {
            e.preventDefault();
            if (over !== key) setOver(key);
        },
        onDragLeave: (e: DragEvent<HTMLElement>) => {
            // Fires for every child the pointer crosses, too.
            if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                setOver(null);
        },
        onDrop: (e: DragEvent<HTMLElement>) => {
            e.preventDefault();
            if (dragged) onDrop(dragged);
            end();
        },
    });

    const dropInZone = ({ row, from }: DraggedCard, zone: DeckZone) => {
        if (from === "search") editor.add(row, zone);
        else if (from !== zone) editor.move(row.cardId, from);
    };
    const dropOut = ({ row, from }: DraggedCard) => {
        if (from !== "search") editor.remove(row.cardId, from);
    };

    const { columns, model } = editor;
    const dropOnGroup = (card: DraggedCard, group: DeckGroup) => {
        if (group.key === SIDEBOARD_GROUP) return dropInZone(card, "side");
        dropInZone(card, "main");
        const { cardId } = card.row;
        if (group.rows.some((r) => r.cardId === cardId)) return;
        const home = groupDeckRows([card.row], grouping, model.lookup)[0];
        columns?.place(cardId, group.key, home?.key === group.key);
    };
    /** What dropping does to one group of the Piles. */
    const groupDrop = (group: DeckGroup): DeckGroupExtras => {
        if (!dragged) return {};
        const side = group.key === SIDEBOARD_GROUP;
        const pins = columns !== null && parseColumnId(group.key) !== null;
        const takes = side
            ? dragged.from !== "side"
            : dragged.from !== "main" || pins;
        if (!takes) return {};
        return {
            drop: target(group.key, (card) => dropOnGroup(card, group)),
            over: over === group.key,
        };
    };

    return { dragged, over, source, target, dropInZone, dropOut, groupDrop };
}
export type EditorDrag = ReturnType<typeof useEditorDrag>;
