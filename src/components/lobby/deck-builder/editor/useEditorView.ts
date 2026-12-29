import { useMemo, useRef, useState } from "react";
import {
    recordGroupingChange,
    seededColumnView,
} from "~/components/deckbuilder/deckZoneColumnView";
import { useDeckCardReader } from "~/hooks/useDeckCardReader";
import { useSplitCreatures } from "~/hooks/useSplitCreatures";
import { useViewportWidth } from "~/hooks/useViewportWidth";
import { deckBands } from "~/lib/deck-page/deckPageGroups";
import type { DeckFocus } from "~/lib/deck-page/deckPageTypes";
import type { GroupingKind } from "@convex/deckLayout";
import type { DeckEditor } from "./useDeckEditor";
import { useEditorDrag } from "./useEditorDrag";
import { useEditorKeys } from "./useEditorKeys";

export type EditorViewKind = "piles" | "list" | "text";

/** Tailwind `lg`: from here the preview column is on screen. */
const COLUMN_FROM = 1024;
/** Tailwind `md`: below it, the phone layout. */
const PHONE_BELOW = 768;

/** How the page shows the deck, and which card is selected. */
export function useEditorView(editor: DeckEditor) {
    const { model, columns, art, isNew } = editor;
    const width = useViewportWidth();
    const column = width >= COLUMN_FROM;
    const [view, setView] = useState<EditorViewKind>("piles");
    // The deckbuilder's own preferences, shared with the Limited builder.
    const [grouping, setGrouping] = useState<GroupingKind>(
        () => seededColumnView("maindeck").grouping
    );
    const [split, setSplit] = useSplitCreatures();
    const [focus, setFocus] = useState<DeckFocus | null>(null);
    // The player's Columns belong to the Piles; the List always groups afresh.
    const own = view === "piles" ? columns?.own : undefined;
    const bands = useMemo(
        () => deckBands(model, grouping, split, own),
        [model, grouping, split, own]
    );
    const order = useMemo(
        () => bands.flatMap((b) => b.groups.flatMap((g) => g.rows)),
        [bands]
    );
    const owned = useMemo(() => [...model.main, ...model.side], [model]);
    const reader = useDeckCardReader({ order, owned, column });
    const quickAdd = useRef<HTMLInputElement | null>(null);
    useEditorKeys(editor, reader.current, quickAdd);
    const drag = useEditorDrag(editor, grouping);

    return {
        view,
        setView,
        grouping,
        setGrouping: (next: GroupingKind) => {
            recordGroupingChange("maindeck", next);
            setGrouping(next);
        },
        split,
        setSplit,
        focus,
        setFocus,
        bands,
        reader,
        drag,
        quickAdd,
        column,
        phone: width < PHONE_BELOW,
        /** The column at rest shows the deck art; a new deck has none yet. */
        shown:
            reader.current ??
            (isNew ? undefined : owned.find((r) => r.cardId === art)),
    };
}
export type EditorView = ReturnType<typeof useEditorView>;
