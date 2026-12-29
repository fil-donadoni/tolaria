import { Search } from "lucide-react";
import { useState } from "react";
import DeckSaveError from "~/components/deckbuilder/deck-save-error";
import DeckFocusSheet from "~/components/lobby/deck-page/deck-focus-sheet";
import DeckStatsSection from "~/components/lobby/deck-page/deck-stats-section";
import { Button } from "~/components/ui/button";
import { hasAnyFilter } from "../useCardSearch";
import CardPanel from "./card-panel";
import CardSheet from "./card-sheet";
import DeckArea from "./deck-area";
import DropTargets from "./drop-targets";
import EditorHeader from "./editor-header";
import type { DeckEditorProps } from "./editorProps";
import QuickAdd from "./quick-add";
import ResumeDraftDialog from "./resume-draft-dialog";
import SearchDrawer from "./search-drawer";
import { useDeckEditor } from "./useDeckEditor";
import { useEditorView } from "./useEditorView";

/**
 * The Constructed deck editor (issue #15196): the deck page made editable. A
 * name typed in the quick add and Enter is a card in the deck; the full card
 * search opens beside it when a name is not enough. On a phone the quick add
 * sits at the thumb.
 */
export default function DeckEditor(props: DeckEditorProps) {
    const editor = useDeckEditor(props);
    const view = useEditorView(editor);
    // A link that carries filters asks for the search.
    const [searching, setSearching] = useState(() =>
        hasAnyFilter(editor.search.filters)
    );
    const { model, search, saveError } = editor;
    const { focus, setFocus, reader } = view;
    const openSearch = () => setSearching(true);
    const adding = (
        <>
            <QuickAdd
                editor={editor}
                view={view}
                searching={searching}
                onSearch={(words) => {
                    search.setText(words);
                    openSearch();
                }}
            />
            <Button variant="secondary" size="large" onClick={openSearch}>
                <Search aria-hidden />
                <span className="max-sm:sr-only">Card search</span>
            </Button>
        </>
    );
    return (
        <div className="relative flex flex-1 flex-col bg-surface-base text-text">
            <div className="mx-auto flex w-full max-w-[110rem] flex-1 flex-col gap-4 px-4 py-6 sm:px-8 short-viewport:py-2">
                {saveError !== null && (
                    <DeckSaveError
                        error={saveError}
                        retry="Save"
                        onLeave={editor.leaveWithoutSaving}
                    />
                )}
                <EditorHeader editor={editor} onDelete={props.onDelete} />
                {!view.phone && (
                    <div className="sticky top-0 z-20 -mx-2 flex items-center gap-3 bg-surface-base px-2 py-2">
                        <div className="flex w-full max-w-xl items-center gap-2">
                            {adding}
                        </div>
                        <span className="type-secondary text-text-muted max-xl:hidden">
                            Selected card: <kbd>+</kbd> <kbd>−</kbd> copies,{" "}
                            <kbd>S</kbd> sideboard
                        </span>
                    </div>
                )}
                <div className="flex gap-8">
                    <div className="flex min-w-0 flex-1 flex-col gap-10">
                        <DeckArea
                            editor={editor}
                            view={view}
                            onSearch={openSearch}
                        />
                        {model.size > 0 && (
                            <div>
                                <h2 className="mb-3 type-section-title text-parchment">
                                    Stats
                                </h2>
                                <DeckStatsSection
                                    id="deck-stats"
                                    cards={editor.deck.cards}
                                    model={model}
                                    focus={focus}
                                    onFocus={(next) =>
                                        setFocus(
                                            view.column &&
                                                next.title === focus?.title
                                                ? null
                                                : next
                                        )
                                    }
                                    reader={reader}
                                />
                            </div>
                        )}
                    </div>
                    {view.column && <CardPanel editor={editor} view={view} />}
                </div>
            </div>
            {view.phone && (
                <div className="sticky bottom-0 z-30 flex shrink-0 items-center gap-3 border-t border-border-subtle bg-surface-base px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
                    {adding}
                </div>
            )}
            <SearchDrawer
                editor={editor}
                view={view}
                open={searching}
                onOpenChange={setSearching}
            />
            {!view.column && (
                <DeckFocusSheet
                    focus={focus?.bucket === undefined ? focus : null}
                    rows={model.main}
                    reader={reader}
                    onClose={() => setFocus(null)}
                />
            )}
            <CardSheet editor={editor} view={view} />
            <DropTargets drag={view.drag} />
            <ResumeDraftDialog editor={editor} />
        </div>
    );
}
