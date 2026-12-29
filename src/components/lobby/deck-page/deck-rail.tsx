import SideboardCardPreview from "~/components/board/sideboarding/sideboard-card-preview";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import type { DeckFocus, DeckRow } from "~/lib/deck-page/deckPageTypes";
import { deckRowIdentity } from "~/lib/deck-page/deckRows";
import { cn } from "~/lib/utils";
import DeckFocusPanel from "./deck-focus-panel";

/** The preview column: Sideboarding's inspector, showing the last card
 *  clicked, and under it the cards picked in a statistic. */
export default function DeckRail({
    rows,
    focus,
    onClearFocus,
    reader,
    fallback,
}: {
    /** The Maindeck. */
    rows: readonly DeckRow[];
    focus: DeckFocus | null;
    onClearFocus: () => void;
    reader: DeckCardReader;
    /** Shown until a card is clicked. */
    fallback: DeckRow | undefined;
}) {
    // A bar of the curve lights its cards where they are: no list.
    const listed = focus?.bucket === undefined ? focus : null;
    const shown = reader.current ?? fallback;
    return (
        <aside className="hidden w-80 shrink-0 lg:block">
            <div
                className={cn(
                    "sticky top-4 flex flex-col gap-3",
                    listed
                        ? "h-[calc(100dvh-8rem)]"
                        : "max-h-[calc(100dvh-17rem)]"
                )}
            >
                {shown && (
                    <SideboardCardPreview
                        cardId={shown.cardId}
                        identity={deckRowIdentity(shown)}
                        view={reader.view}
                        onViewChange={reader.setView}
                        className={cn(
                            "min-h-0",
                            listed && "max-h-[60%] shrink-0"
                        )}
                    />
                )}
                {listed && (
                    <DeckFocusPanel
                        focus={listed}
                        rows={rows}
                        reader={reader}
                        onClear={onClearFocus}
                    />
                )}
            </div>
        </aside>
    );
}
