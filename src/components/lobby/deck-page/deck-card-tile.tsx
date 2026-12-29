import { useDeckCardEdit } from "~/components/lobby/deck-builder/deck-editor-prototype/deck-card-edit";
import PileCardButton from "~/components/cards/pile-card-button";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";

/** A card of the deck page as its printed face: read, never moved. */
export default function DeckCardTile({
    row,
    reader,
    dimmed = false,
    single = false,
}: {
    row: DeckRow;
    reader: DeckCardReader;
    /** Out of the spotlight. */
    dimmed?: boolean;
    /** One copy on its own (the sample hand): no pile, no badge. */
    single?: boolean;
}) {
    const edit = useDeckCardEdit(row, "tile");
    const tile = (
        <PileCardButton
            {...reader.cardProps(row)}
            {...edit?.drag}
            cardId={row.cardId}
            name={row.name}
            count={row.count}
            badge={single ? null : edit?.illegal ? "reduced" : "same"}
            current={reader.current?.cardId === row.cardId}
            aria-label={`${single ? 1 : row.count} ${row.name}`}
            data-dimmed={dimmed || undefined}
            className={dimmed ? "brightness-35 saturate-50" : undefined}
        />
    );
    if (!edit) return tile;
    return (
        <div className="group/edit relative">
            {tile}
            {edit.controls}
        </div>
    );
}
