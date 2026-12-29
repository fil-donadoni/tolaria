// PROTOTYPE — the deck page's own view state, plus the editor's hotkeys.
import { useEffect, useMemo, useState } from "react";
import type { GroupingKind } from "@convex/deckLayout";
import { useViewportWidth } from "~/hooks/useViewportWidth";
import { deckBands } from "~/lib/deck-page/deckPageGroups";
import type { DeckFocus } from "~/lib/deck-page/deckPageTypes";
import { useCardSelection } from "./use-card-selection";
import type { ProtoEditor } from "./use-proto-editor";

export type AreaView = "piles" | "list" | "text";

export function useDeckArea(
    editor: ProtoEditor,
    { columnFrom, opening }: { columnFrom: number; opening: AreaView }
) {
    const { model } = editor;
    const width = useViewportWidth();
    const [view, setView] = useState<AreaView>(opening);
    const [picked, setGrouping] = useState<GroupingKind | null>(null);
    const [split, setSplit] = useState(false);
    const [focus, setFocus] = useState<DeckFocus | null>(null);
    const grouping = picked ?? (view === "piles" ? "mv" : "type");
    const bands = useMemo(
        () => deckBands(model, grouping, split),
        [model, grouping, split]
    );
    const order = useMemo(
        () => bands.flatMap((b) => b.groups.flatMap((g) => g.rows)),
        [bands]
    );
    const column = width >= columnFrom;
    const owned = useMemo(() => [...model.main, ...model.side], [model]);
    const reader = useCardSelection({ order, owned, column });
    // At rest the preview shows the deck art, as on the deck page; a new deck has none.
    const [resting] = useState(editor.art);

    // "/" goes to the search; + − S act on the selected card.
    const { current } = reader;
    const { add, remove, move, copies, undo } = editor;
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (
                e.target instanceof Element &&
                e.target.closest(
                    "input,textarea,[contenteditable],[role=dialog]"
                )
            )
                return;
            if ((e.metaKey || e.ctrlKey) && e.key === "z") {
                e.preventDefault();
                undo();
                return;
            }
            if (e.metaKey || e.ctrlKey || e.altKey) return;
            if (e.key === "/") {
                e.preventDefault();
                document
                    .querySelector<HTMLInputElement>("[data-proto-search]")
                    ?.focus();
            }
            if (!current) return;
            const n = copies(current.name);
            if (e.key === "+" || e.key === "=") add(current, "main");
            else if (e.key === "-")
                remove(current, n.main > 0 ? "main" : "side");
            else if (e.key.toLowerCase() === "s")
                if (n.main > 0) move(current, "main", "side");
                else move(current, "side", "main");
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [current, add, remove, move, copies, undo]);

    return {
        view,
        setView,
        grouping,
        setGrouping,
        split,
        setSplit,
        focus,
        setFocus,
        bands,
        reader,
        column,
        phone: width < 768,
        width,
        shown: current ?? owned.find((r) => r.cardId === resting),
    };
}
export type DeckAreaState = ReturnType<typeof useDeckArea>;
