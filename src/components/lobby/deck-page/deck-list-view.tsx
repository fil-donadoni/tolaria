import { UNGROUPED_COLUMN_ID } from "@convex/deckLayout";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import type { DeckBand, DeckFocus } from "~/lib/deck-page/deckPageTypes";
import { cn } from "~/lib/utils";
import { DeckZoneContext } from "~/components/lobby/deck-builder/deck-editor-prototype/deck-edit-context";
import DeckBands from "./deck-bands";
import DeckGroupHeader from "./deck-group-header";
import DeckListRow from "./deck-list-row";

/** "List": the same groups as text rows, in columns (issue #15161). */
export default function DeckListView({
    bands,
    focus,
    reader,
}: {
    bands: readonly DeckBand[];
    focus: DeckFocus | null;
    reader: DeckCardReader;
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
                                <DeckZoneContext.Provider
                                    value={
                                        group.key === "side" ? "side" : "main"
                                    }
                                >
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
                                            />
                                        ))}
                                    </ul>
                                </DeckZoneContext.Provider>
                            </section>
                        ))}
                </div>
            )}
        </DeckBands>
    );
}
