import { Tabs, TabsList } from "~/components/ui/tabs";
import type { DeckPane } from "./deckPanes";
import DeckPaneTab from "./deck-pane-tab";

/**
 * The phone PANE TABS (issue #2584, PRD #2405 slice 5, ADR 0101).
 *
 * One `DeckPaneTab` per pane of {@link DeckPane} (that component owns the
 * count, the drop target and the drop-id contract).
 *
 * Tapping a tab scrolls its pane into view rather than switching a rendered
 * branch: in portrait the panes are a snap-scroller (so this is a programmatic
 * swipe), and in landscape they are laid out side by side (so it is a scroll to
 * a pane that is already on the page). One behaviour, both arrangements.
 */
export default function DeckPaneTabs({
    panes,
    activeId,
    onSelect,
}: {
    panes: readonly DeckPane[];
    activeId: string | null;
    onSelect: (pane: DeckPane) => void;
}) {
    return (
        <Tabs
            value={activeId}
            onValueChange={(next) => {
                const pane = panes.find((p) => p.id === next);
                if (pane) onSelect(pane);
            }}
            className="shrink-0"
        >
            <TabsList
                aria-label="Deck panes"
                data-deck-pane-tabs
                className="items-stretch gap-1 bg-surface/60 px-2"
            >
                {panes.map((pane) => (
                    <DeckPaneTab
                        key={pane.id}
                        pane={pane}
                        active={pane.id === activeId}
                        onSelect={() => onSelect(pane)}
                    />
                ))}
            </TabsList>
        </Tabs>
    );
}
