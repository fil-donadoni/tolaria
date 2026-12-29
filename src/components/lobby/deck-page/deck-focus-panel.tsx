import { X } from "lucide-react";
import { Button } from "~/components/ui/button";
import { Panel } from "~/components/ui/panel";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import type { DeckFocus, DeckRow } from "~/lib/deck-page/deckPageTypes";
import DeckFocusList from "./deck-focus-list";

/** The cards picked in a statistic, under the preview column. */
export default function DeckFocusPanel({
    focus,
    rows,
    reader,
    onClear,
}: {
    focus: DeckFocus;
    /** The Maindeck. */
    rows: readonly DeckRow[];
    reader: DeckCardReader;
    onClear: () => void;
}) {
    return (
        <Panel
            density="compact"
            role="region"
            aria-label={`${focus.title} cards`}
            className="min-h-0 flex-1 overflow-y-auto"
        >
            <div className="flex min-h-8 items-center justify-between gap-2 px-2">
                <h3 className="type-panel-title text-parchment">
                    {focus.title}
                </h3>
                <Button
                    variant="ghost"
                    size="icon-regular"
                    aria-label="Clear the selection"
                    onClick={onClear}
                >
                    <X />
                </Button>
            </div>
            <DeckFocusList focus={focus} rows={rows} reader={reader} />
        </Panel>
    );
}
