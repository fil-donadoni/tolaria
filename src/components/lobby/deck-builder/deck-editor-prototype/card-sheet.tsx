// PROTOTYPE — touch: a tap looks at the card and edits it, in one bottom sheet.
import { ChevronLeft, ChevronRight } from "lucide-react";
import SideboardCardImage from "~/components/board/sideboarding/sideboard-card-image";
import CardPreviewAnchored from "~/components/cards/card-preview-anchored";
import { Button } from "~/components/ui/button";
import { Sheet, SheetContent } from "~/components/ui/sheet";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import { deckRowIdentity } from "~/lib/deck-page/deckRows";
import { buildDeckPreviewBody } from "~/lib/deckPreviewBody";
import CardActions from "./card-actions";
import type { ProtoEditor } from "./use-proto-editor";

export default function CardSheet({
    editor,
    reader,
}: {
    editor: ProtoEditor;
    reader: DeckCardReader;
}) {
    const { hovered, inspected, onStep } = reader;
    return (
        <>
            {hovered && !inspected && !editor.drag && (
                <CardPreviewAnchored
                    key={hovered.cardId}
                    {...buildDeckPreviewBody(
                        hovered.cardId,
                        deckRowIdentity(hovered)
                    )}
                    size="md"
                    anchorRef={reader.anchorRef}
                    view={reader.view}
                    onViewChange={reader.setView}
                />
            )}
            <Sheet
                open={inspected !== null}
                onOpenChange={(open) => !open && reader.closeInspect()}
            >
                <SheetContent side="bottom" title={inspected?.name ?? "Card"}>
                    {inspected && (
                        <div className="flex flex-col items-center gap-4 px-4 pb-2 short-viewport:flex-row short-viewport:items-start">
                            <div className="flex items-center gap-2">
                                <Button
                                    variant="ghost"
                                    size="icon-large"
                                    aria-label="Previous card"
                                    disabled={!onStep.previous}
                                    onClick={onStep.previous}
                                >
                                    <ChevronLeft />
                                </Button>
                                <SideboardCardImage
                                    cardId={inspected.cardId}
                                    name={inspected.name}
                                    className="w-[min(15rem,34dvh)] short-viewport:w-[min(10rem,42dvh)]"
                                />
                                <Button
                                    variant="ghost"
                                    size="icon-large"
                                    aria-label="Next card"
                                    disabled={!onStep.next}
                                    onClick={onStep.next}
                                >
                                    <ChevronRight />
                                </Button>
                            </div>
                            <div className="w-full">
                                <CardActions editor={editor} row={inspected} />
                            </div>
                        </div>
                    )}
                </SheetContent>
            </Sheet>
        </>
    );
}
