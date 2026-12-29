import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import type { DeckFocus, DeckRow } from "~/lib/deck-page/deckPageTypes";
import { totalCopies } from "~/lib/deck-page/deckRows";
import DeckListRow from "./deck-list-row";

/** The cards behind whatever was picked in a chart. */
export default function DeckFocusList({
    focus,
    rows,
    reader,
}: {
    focus: DeckFocus;
    /** The Maindeck. */
    rows: readonly DeckRow[];
    reader: DeckCardReader;
}) {
    const shown = rows.filter((r) => focus.ids.has(r.cardId));
    return (
        <>
            <p className="px-2 pb-1 type-secondary text-text-muted">
                {totalCopies(shown)} cards, {shown.length} different
            </p>
            <ul>
                {shown.map((r) => (
                    <DeckListRow key={r.cardId} row={r} reader={reader} />
                ))}
            </ul>
        </>
    );
}
