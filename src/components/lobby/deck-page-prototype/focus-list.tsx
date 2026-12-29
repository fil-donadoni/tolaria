// PROTOTYPE — throwaway. The cards behind whatever was clicked in a chart.
import ListRow from "./list-row";
import { total, type Focus, type Row } from "./deck-model";
import type { CardReader } from "./use-card-reader";

export default function FocusList({
    focus,
    rows,
    reader,
}: {
    focus: Focus;
    rows: readonly Row[];
    reader: CardReader;
}) {
    const shown = rows.filter((r) => focus.ids.has(r.cardId));
    return (
        <>
            <p className="px-2 pb-1 type-secondary text-text-muted">
                {total(shown)} cards, {shown.length} different
            </p>
            <ul>
                {shown.map((r) => (
                    <ListRow key={r.cardId} row={r} reader={reader} />
                ))}
            </ul>
        </>
    );
}
