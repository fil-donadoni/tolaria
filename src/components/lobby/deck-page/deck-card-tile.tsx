import PileCardButton from "~/components/cards/pile-card-button";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import type { DeckCardExtras, DeckRow } from "~/lib/deck-page/deckPageTypes";

/** A card of the deck as its printed face. Read only, unless `extras` brings
 *  the controls to change it. */
export default function DeckCardTile({
    row,
    reader,
    dimmed = false,
    single = false,
    extras = {},
}: {
    row: DeckRow;
    reader: DeckCardReader;
    /** Out of the spotlight. */
    dimmed?: boolean;
    /** One copy on its own (the sample hand): no pile, no badge. */
    single?: boolean;
    extras?: DeckCardExtras;
}) {
    const { illegal = false, controls, drag } = extras;
    const tile = (
        <PileCardButton
            {...reader.cardProps(row)}
            {...drag}
            cardId={row.cardId}
            name={row.name}
            count={row.count}
            badge={single ? null : illegal ? "reduced" : "same"}
            illegal={illegal}
            current={reader.current?.cardId === row.cardId}
            aria-label={`${single ? 1 : row.count} ${row.name}${illegal ? ", not legal" : ""}`}
            data-dimmed={dimmed || undefined}
            className={dimmed ? "brightness-35 saturate-50" : undefined}
        />
    );
    if (!controls) return tile;
    return (
        <div className="group/edit relative">
            {tile}
            {controls}
        </div>
    );
}
