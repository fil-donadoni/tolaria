import { useCallback, useEffect, useRef, useState } from "react";
import type { DeckCard } from "~/types/game";
import { buildPreviewBody } from "~/lib/preview-body";
import CardPreviewBody from "~/components/cards/card-preview-body";
import CardBack from "~/components/cards/card-back";
import { HOVER_GRACE_MS } from "~/components/cards/card-preview";
import { dockWidth } from "~/lib/card-preview-placement";
import DecklistSection from "./decklist-section";

type DecklistViewProps = {
    maindeck: DeckCard[];
    sideboard: DeckCard[];
};

/** Read-only registered decklist (issue #2241): the viewer's current Match
 *  deck copy split into Maindeck and Sideboard. Not the live library.
 *  Issue #7388: a fixed preview column beside the list shows the hovered
 *  card, or the card back when nothing is hovered. */
export default function DecklistView({
    maindeck,
    sideboard,
}: DecklistViewProps) {
    const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);
    // Close grace (same model as the sideboarding dialog and the board dock):
    // leaving a row or the column only clears the preview after
    // `HOVER_GRACE_MS`, and entering either cancels it.
    const graceRef = useRef<number | undefined>(undefined);
    const cancelHoverClose = useCallback(() => {
        window.clearTimeout(graceRef.current);
    }, []);
    const scheduleHoverClose = useCallback(() => {
        window.clearTimeout(graceRef.current);
        graceRef.current = window.setTimeout(
            () => setHoveredCardId(null),
            HOVER_GRACE_MS
        );
    }, []);
    const handleHoverCard = useCallback(
        (cardId: string | null) => {
            if (cardId === null) {
                scheduleHoverClose();
                return;
            }
            cancelHoverClose();
            setHoveredCardId(cardId);
        },
        [cancelHoverClose, scheduleHoverClose]
    );
    useEffect(() => cancelHoverClose, [cancelHoverClose]);

    // Faces the shown preview needs (issue #13996). The column itself stays
    // one dock face wide; a second face overlays the list's right edge, so
    // hovering never moves the list or resizes the dialog.
    const [faces, setFaces] = useState(1);
    const hoveredBody = hoveredCardId ? buildPreviewBody(hoveredCardId) : null;

    return (
        // Fixed height: a long-oracle preview scrolls inside its column and
        // never grows the dialog (same fix as the sideboarding dialog).
        <div className="flex h-[min(36rem,calc(100dvh-14rem))] gap-4">
            <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
                <DecklistSection
                    title="Maindeck"
                    cards={maindeck}
                    onHoverCard={handleHoverCard}
                />
                <DecklistSection
                    title="Sideboard"
                    cards={sideboard}
                    onHoverCard={handleHoverCard}
                />
            </div>
            <div
                className="relative hidden h-full shrink-0 sm:block"
                style={{ width: dockWidth(1) }}
                data-testid="decklist-preview-column"
                onPointerEnter={cancelHoverClose}
                onPointerLeave={scheduleHoverClose}
            >
                {hoveredBody ? (
                    <div
                        className="card-preview-dock panel-physical hairline absolute top-0 right-0 z-10 max-h-full max-w-[calc(100vw-4rem)] overflow-y-auto rounded-panel"
                        style={{ width: dockWidth(faces) }}
                    >
                        <CardPreviewBody
                            {...hoveredBody}
                            size="md"
                            onFaceCountChange={setFaces}
                            compactEngineView
                        />
                    </div>
                ) : (
                    <div
                        className="aspect-[5/7] w-full"
                        data-testid="decklist-card-back"
                    >
                        <CardBack />
                    </div>
                )}
            </div>
        </div>
    );
}
