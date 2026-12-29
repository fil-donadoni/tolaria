import { UNGROUPED_COLUMN_ID } from "@convex/deckLayout";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import { deckGroupElementId } from "~/lib/deck-page/deckFocus";
import type {
    DeckBand,
    DeckCardExtrasFor,
    DeckFocus,
    DeckGroup,
    DeckGroupExtras,
} from "~/lib/deck-page/deckPageTypes";
import DeckBands from "./deck-bands";
import DeckPileGroup from "./deck-pile-group";

/** "Piles": one cascade of printed cards per group (issue #15161). */
export default function DeckPilesView({
    bands,
    focus,
    reader,
    extras,
    groupExtras,
}: {
    bands: readonly DeckBand[];
    focus: DeckFocus | null;
    reader: DeckCardReader;
    extras?: DeckCardExtrasFor;
    groupExtras?: (group: DeckGroup) => DeckGroupExtras;
}) {
    return (
        <DeckBands bands={bands}>
            {(band) => (
                <div className="grid gap-x-5 gap-y-6 md:grid-cols-[repeat(auto-fill,minmax(10rem,11.25rem))]">
                    {band.groups.map((group) =>
                        group.rows.length === 0 && !group.manual ? (
                            // Holds the column, so the bands line up.
                            <div
                                key={group.key}
                                aria-hidden
                                className="max-md:hidden"
                            />
                        ) : (
                            <DeckPileGroup
                                key={group.key}
                                id={deckGroupElementId(band.key, group.key)}
                                group={group}
                                flat={group.key === UNGROUPED_COLUMN_ID}
                                focus={focus}
                                reader={reader}
                                extras={extras}
                                groupExtras={groupExtras?.(group)}
                            />
                        )
                    )}
                </div>
            )}
        </DeckBands>
    );
}
