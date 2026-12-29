import { useCallback, useMemo } from "react";
import {
    addManualColumn,
    fromStoredDeckColumnLayout,
    manualColumnIdForLabel,
    normalizeManualColumnLabel,
    parseColumnId,
    pinCardToColumn,
    removeColumn,
    renameManualColumn,
    setCardPin,
    storeZoneLayout,
    type ColumnId,
    type ColumnLayout,
} from "@convex/deckLayout";
import type { WorkingDeck } from "~/components/deckbuilder/deckBuilderVariant";

// Grouping and Ordering are view preferences: a Column edit neither reads nor
// stores them.
const VIEW = { grouping: "mv", ordering: "name" } as const;
const mainLayout = (layout: WorkingDeck["layout"]): ColumnLayout =>
    fromStoredDeckColumnLayout(layout, { maindeck: VIEW, sideboard: VIEW })
        .maindeck;

function placeCard(
    layout: ColumnLayout,
    cardId: string,
    id: ColumnId,
    natural: boolean
): ColumnLayout {
    const namespace = parseColumnId(id)?.namespace;
    if (!namespace) return layout;
    if (namespace === "custom") return pinCardToColumn(layout, cardId, id);
    // A Pin on a player's Column outranks every generated one.
    const pins = layout.pins[cardId];
    const free = pins?.custom
        ? setCardPin(layout, cardId, "custom", null)
        : layout;
    if (!natural) return pinCardToColumn(free, cardId, id);
    return pins?.[namespace] ? setCardPin(free, cardId, namespace, null) : free;
}

/** The player's own Columns and Card Pins of the Maindeck (ADR 0075 §2). An
 *  edit is a deck edit: undone and saved like one. */
export function useOwnColumns(
    stored: WorkingDeck["layout"],
    update: (edit: (deck: WorkingDeck) => WorkingDeck) => void
) {
    const own = useMemo(() => mainLayout(stored), [stored]);
    const change = useCallback(
        (edit: (layout: ColumnLayout) => ColumnLayout) =>
            update((deck) => {
                const current = mainLayout(deck.layout);
                const next = edit(current);
                return next === current
                    ? deck
                    : {
                          ...deck,
                          layout: storeZoneLayout(
                              deck.layout,
                              "maindeck",
                              next
                          ),
                      };
            }),
        [update]
    );
    return useMemo(
        () => ({
            own,
            add: (raw: string) => {
                const label = normalizeManualColumnLabel(raw);
                if (label === null) return;
                change((layout) =>
                    addManualColumn(layout, {
                        id: manualColumnIdForLabel(layout, label),
                        label,
                    })
                );
            },
            rename: (id: ColumnId, label: string) =>
                change((layout) => renameManualColumn(layout, id, label)),
            remove: (id: ColumnId) =>
                change((layout) => removeColumn(layout, id)),
            /** A card dropped on a column stays there. `natural`: it is where
             *  its group puts it anyway, so it needs no Pin. */
            place: (cardId: string, id: ColumnId, natural: boolean) =>
                change((layout) => placeCard(layout, cardId, id, natural)),
            /** Back to the column its group gives it. */
            unpin: (cardId: string) =>
                change((layout) =>
                    layout.pins[cardId]?.custom
                        ? setCardPin(layout, cardId, "custom", null)
                        : layout
                ),
        }),
        [own, change]
    );
}
export type EditorColumns = ReturnType<typeof useOwnColumns>;
