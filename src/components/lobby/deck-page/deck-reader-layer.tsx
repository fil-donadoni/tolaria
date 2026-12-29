import CardPreviewAnchored from "~/components/cards/card-preview-anchored";
import InspectOverlay from "~/components/editing/inspect-overlay";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import { deckRowIdentity } from "~/lib/deck-page/deckRows";
import { buildDeckPreviewBody } from "~/lib/deckPreviewBody";

/** What opens over the deck page to read a card where it has no preview
 *  column: the preview beside the pointer, or the touch overlay. */
export default function DeckReaderLayer({
    reader,
}: {
    reader: DeckCardReader;
}) {
    const { hovered, inspected } = reader;
    if (inspected)
        return (
            <InspectOverlay
                cardId={inspected.cardId}
                identity={deckRowIdentity(inspected)}
                onClose={reader.closeInspect}
                view={reader.view}
                onViewChange={reader.setView}
                onStep={reader.onStep}
            />
        );
    if (!hovered) return null;
    return (
        <CardPreviewAnchored
            key={hovered.cardId}
            {...buildDeckPreviewBody(hovered.cardId, deckRowIdentity(hovered))}
            size="md"
            anchorRef={reader.anchorRef}
            view={reader.view}
            onViewChange={reader.setView}
        />
    );
}
