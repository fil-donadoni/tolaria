// PROTOTYPE — throwaway. "List": the deck as text rows, in the same groups.
import { Fragment } from "react";
import ColumnHeader from "./column-header";
import type { DeckBand } from "./deck-groups";
import type { ViewProps } from "./deck-model";
import ListRow from "./list-row";
import SplitDivider from "./split-divider";

export default function ListView({
    focus,
    reader,
    bands,
}: ViewProps & { bands: readonly DeckBand[] }) {
    return (
        <div>
            {bands.map((band, i) => (
                <Fragment key={band.key}>
                    {i > 0 && <SplitDivider bands={bands} />}
                    <div className="gap-8 md:columns-2 xl:columns-3">
                        {band.groups
                            .filter((g) => g.rows.length > 0)
                            .map((g) => (
                                <section
                                    key={g.key}
                                    aria-label={g.title}
                                    className={
                                        g.key === "all"
                                            ? "mb-5"
                                            : "mb-5 break-inside-avoid"
                                    }
                                >
                                    <div className="mb-1 border-b border-border-subtle">
                                        <ColumnHeader group={g} />
                                    </div>
                                    <ul>
                                        {g.rows.map((r) => (
                                            <ListRow
                                                key={r.cardId}
                                                row={r}
                                                reader={reader}
                                                dimmed={
                                                    !!focus &&
                                                    !focus.ids.has(r.cardId)
                                                }
                                            />
                                        ))}
                                    </ul>
                                </section>
                            ))}
                    </div>
                </Fragment>
            ))}
        </div>
    );
}
