import { X } from "lucide-react";
import SideboardCardPreview from "~/components/board/sideboarding/sideboard-card-preview";
import { Button } from "~/components/ui/button";
import { Panel } from "~/components/ui/panel";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import type { DeckFocus, DeckRow } from "~/lib/deck-page/deckPageTypes";
import { deckRowIdentity } from "~/lib/deck-page/deckRows";
import { cn } from "~/lib/utils";
import DeckFocusList from "./deck-focus-list";

/** The preview column: Sideboarding's inspector, showing the last card
 *  pointed at, and under it the cards picked in a statistic. */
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
    /** Shown until a card is pointed at. */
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
                    <Panel
                        density="compact"
                        role="region"
                        aria-label={`${listed.title} cards`}
                        className="min-h-0 flex-1 overflow-y-auto"
                    >
                        <div className="flex min-h-8 items-center justify-between gap-2 px-2">
                            <h3 className="type-panel-title text-parchment">
                                {listed.title}
                            </h3>
                            <Button
                                variant="ghost"
                                size="icon-regular"
                                aria-label="Clear the selection"
                                onClick={onClearFocus}
                            >
                                <X />
                            </Button>
                        </div>
                        <DeckFocusList
                            focus={listed}
                            rows={rows}
                            reader={reader}
                        />
                    </Panel>
                )}
            </div>
        </aside>
    );
}
