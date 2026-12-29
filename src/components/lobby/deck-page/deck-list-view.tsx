import { UNGROUPED_COLUMN_ID } from "@convex/deckLayout";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import { SIDEBOARD_GROUP } from "~/lib/deck-page/deckPageGroups";
import type {
    DeckBand,
    DeckCardExtrasFor,
    DeckFocus,
} from "~/lib/deck-page/deckPageTypes";
import { cn } from "~/lib/utils";
import DeckBands from "./deck-bands";
import DeckGroupHeader from "./deck-group-header";
import DeckListRow from "./deck-list-row";

/** "List": the same groups as text rows, in columns (issue #15161). */
export default function DeckListView({
    bands,
    focus,
    reader,
    extras,
}: {
    bands: readonly DeckBand[];
    focus: DeckFocus | null;
    reader: DeckCardReader;
    extras?: DeckCardExtrasFor;
}) {
    return (
        <DeckBands bands={bands}>
            {(band) => (
                <div className="gap-8 md:columns-2 xl:columns-3">
                    {band.groups
                        .filter((g) => g.rows.length > 0)
                        .map((group) => (
                            <section
                                key={group.key}
                                data-deck-group
                                aria-label={group.title}
                                className={cn(
                                    "mb-5",
                                    group.key !== UNGROUPED_COLUMN_ID &&
                                        "break-inside-avoid"
                                )}
                            >
                                <div className="mb-1 border-b border-border-subtle">
                                    <DeckGroupHeader group={group} />
                                </div>
                                <ul>
                                    {group.rows.map((row) => (
                                        <DeckListRow
                                            key={row.cardId}
                                            row={row}
                                            reader={reader}
                                            dimmed={
                                                !!focus &&
                                                !focus.ids.has(row.cardId)
                                            }
                                            extras={extras?.(
                                                row,
                                                group.key === SIDEBOARD_GROUP
                                                    ? "side"
                                                    : "main",
                                                "row"
                                            )}
                                        />
                                    ))}
                                </ul>
                            </section>
                        ))}
                </div>
            )}
        </DeckBands>
    );
}
