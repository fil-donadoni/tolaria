import SideboardCardPreview from "~/components/board/sideboarding/sideboard-card-preview";
import DeckFocusPanel from "~/components/lobby/deck-page/deck-focus-panel";
import { Panel } from "~/components/ui/panel";
import { deckRowIdentity } from "~/lib/deck-page/deckRows";
import { cn } from "~/lib/utils";
import CardActions from "./card-actions";
import type { DeckEditor } from "./useDeckEditor";
import type { EditorView } from "./useEditorView";

/** The preview column of the deck page, with the card's controls under it. */
export default function CardPanel({
    editor,
    view,
}: {
    editor: DeckEditor;
    view: EditorView;
}) {
    const { reader, shown, focus } = view;
    // A bar of the curve lights its cards where they are: no list.
    const listed = focus?.bucket === undefined ? focus : null;
    return (
        <aside className="w-80 shrink-0">
            <div
                className={cn(
                    "sticky top-16 flex flex-col gap-3",
                    listed
                        ? "h-[calc(100dvh-11rem)]"
                        : "max-h-[calc(100dvh-17rem)]"
                )}
            >
                {shown ? (
                    <>
                        <SideboardCardPreview
                            cardId={shown.cardId}
                            identity={deckRowIdentity(shown)}
                            view={reader.view}
                            onViewChange={reader.setView}
                            className={cn(
                                "min-h-0",
                                listed && "max-h-[45%] shrink-0"
                            )}
                        />
                        <Panel density="compact" className="shrink-0">
                            <CardActions
                                editor={editor}
                                row={shown}
                                onReprinted={reader.select}
                            />
                        </Panel>
                    </>
                ) : (
                    <Panel
                        density="comfortable"
                        className="flex aspect-[488/680] items-center justify-center text-center type-body text-text-muted"
                    >
                        Click a card to see it here and change it.
                    </Panel>
                )}
                {listed && (
                    <DeckFocusPanel
                        focus={listed}
                        rows={editor.model.main}
                        reader={reader}
                        onClear={() => view.setFocus(null)}
                    />
                )}
            </div>
        </aside>
    );
}
