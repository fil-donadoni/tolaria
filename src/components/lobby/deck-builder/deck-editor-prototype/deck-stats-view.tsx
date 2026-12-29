// PROTOTYPE — the deck page's stats, live on the working deck.
import DeckStatsSection from "~/components/lobby/deck-page/deck-stats-section";
import EmptyState from "~/components/ui/empty-state";
import type { DeckAreaState } from "./use-deck-area";
import type { ProtoEditor } from "./use-proto-editor";

export default function DeckStatsView({
    editor,
    area,
}: {
    editor: ProtoEditor;
    area: DeckAreaState;
}) {
    if (editor.model.size === 0) return <EmptyState message="No cards yet." />;
    return (
        <DeckStatsSection
            id="deck-stats"
            cards={editor.deck.main}
            model={editor.model}
            focus={area.focus}
            onFocus={(f) =>
                area.setFocus(f.title === area.focus?.title ? null : f)
            }
            reader={area.reader}
        />
    );
}
