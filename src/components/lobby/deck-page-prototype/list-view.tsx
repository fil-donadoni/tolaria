// PROTOTYPE — throwaway. "List": the deck as text rows, grouped by type.
import ColumnHeader from "./column-header";
import { total, TYPE_PLURAL, type ViewProps } from "./deck-model";
import ListRow from "./list-row";

export default function ListView({ model, focus, reader }: ViewProps) {
    const groups = [
        ...model.byType.map((g) => ({
            title: TYPE_PLURAL[g.type],
            rows: g.rows,
        })),
        ...(model.side.length > 0
            ? [{ title: "Sideboard", rows: model.side }]
            : []),
    ];
    return (
        <div className="gap-8 md:columns-2 xl:columns-3">
            {groups.map((g) => (
                <section key={g.title} className="mb-5 break-inside-avoid">
                    <div className="mb-1 border-b border-border-subtle">
                        <ColumnHeader title={g.title} count={total(g.rows)} />
                    </div>
                    <ul>
                        {g.rows.map((r) => (
                            <ListRow
                                key={r.cardId}
                                row={r}
                                reader={reader}
                                dimmed={!!focus && !focus.ids.has(r.cardId)}
                            />
                        ))}
                    </ul>
                </section>
            ))}
        </div>
    );
}
