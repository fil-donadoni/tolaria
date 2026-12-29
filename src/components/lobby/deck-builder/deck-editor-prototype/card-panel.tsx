// PROTOTYPE — the shared preview column, now with the card's controls under it.
import SideboardCardPreview from "~/components/board/sideboarding/sideboard-card-preview";
import { Panel } from "~/components/ui/panel";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import { deckRowIdentity } from "~/lib/deck-page/deckRows";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import CardActions from "./card-actions";
import type { ProtoEditor } from "./use-proto-editor";

export default function CardPanel({
    editor,
    reader,
    row,
}: {
    editor: ProtoEditor;
    reader: DeckCardReader;
    row: DeckRow | undefined;
}) {
    if (!row)
        return (
            <Panel
                density="comfortable"
                className="flex aspect-[488/680] items-center justify-center text-center type-body text-text-muted"
            >
                Click a card to see it here and change it.
            </Panel>
        );
    return (
        <div className="flex min-h-0 flex-col gap-3">
            <SideboardCardPreview
                cardId={row.cardId}
                identity={deckRowIdentity(row)}
                view={reader.view}
                onViewChange={reader.setView}
                className="min-h-0"
            />
            <Panel density="compact" className="shrink-0">
                <CardActions editor={editor} row={row} />
            </Panel>
        </div>
    );
}
