// surface-form: dialog
import { ChevronLeft, ChevronRight } from "lucide-react";
import SideboardCardImage from "~/components/board/sideboarding/sideboard-card-image";
import CardPreviewAnchored from "~/components/cards/card-preview-anchored";
import { Button } from "~/components/ui/button";
import { Sheet, SheetContent } from "~/components/ui/sheet";
import { deckRowIdentity } from "~/lib/deck-page/deckRows";
import { buildDeckPreviewBody } from "~/lib/deckPreviewBody";
import CardActions from "./card-actions";
import type { DeckEditor } from "./useDeckEditor";
import type { EditorView } from "./useEditorView";

/** Where there is no preview column: a mouse click shows the card beside it,
 *  a tap opens it in a bottom sheet that edits it too. */
export default function CardSheet({
    editor,
    view,
}: {
    editor: DeckEditor;
    view: EditorView;
}) {
    const { reader, drag } = view;
    const { floating, inspected, onStep } = reader;
    return (
        <>
            {floating && !drag.dragged && (
                <CardPreviewAnchored
                    key={floating.cardId}
                    {...buildDeckPreviewBody(
                        floating.cardId,
                        deckRowIdentity(floating)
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
                                    className="w-[max(7rem,min(14rem,34dvh))] short-viewport:w-[max(7rem,min(10rem,42dvh))]"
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
                                <CardActions
                                    editor={editor}
                                    row={inspected}
                                    onReprinted={reader.select}
                                />
                            </div>
                        </div>
                    )}
                </SheetContent>
            </Sheet>
        </>
    );
}
