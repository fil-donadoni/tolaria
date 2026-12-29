import type { CSSProperties } from "react";
import { PILE_PEEK_PX } from "~/components/cards/pile-card-button";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import type { DeckFocus, DeckGroup } from "~/lib/deck-page/deckPageTypes";
import { cn } from "~/lib/utils";
import { DeckZoneContext } from "~/components/lobby/deck-builder/deck-editor-prototype/deck-edit-context";
import DeckCardTile from "./deck-card-tile";
import DeckGroupHeader from "./deck-group-header";

/** One group of the Piles: a cascade, or a grid of whole cards on a phone and
 *  for a deck shown ungrouped (`flat`). */
export default function DeckPileGroup({
    id,
    group,
    flat,
    focus,
    reader,
}: {
    /** The element the curve scrolls to. */
    id: string;
    group: DeckGroup;
    flat: boolean;
    focus: DeckFocus | null;
    reader: DeckCardReader;
}) {
    return (
        <section
            id={id}
            data-deck-group
            aria-label={group.title}
            className={cn("scroll-mt-36", flat && "md:col-span-full")}
        >
            <DeckGroupHeader group={group} />
            <ol
                className={cn(
                    "grid grid-cols-3 gap-x-5 gap-y-3 pr-2 md:pr-0",
                    flat
                        ? "md:grid-cols-[repeat(auto-fill,minmax(8rem,1fr))]"
                        : "md:flex md:flex-col md:gap-0"
                )}
                style={{ "--peek": `${PILE_PEEK_PX}px` } as CSSProperties}
            >
                <DeckZoneContext.Provider
                    value={group.key === "side" ? "side" : "main"}
                >
                    {group.rows.map((row) => (
                        <li
                            key={row.cardId}
                            className={
                                flat ? undefined : "md:not-last:h-(--peek)"
                            }
                        >
                            <DeckCardTile
                                row={row}
                                reader={reader}
                                dimmed={!!focus && !focus.ids.has(row.cardId)}
                            />
                        </li>
                    ))}
                </DeckZoneContext.Provider>
            </ol>
        </section>
    );
}
