import { Search, X } from "lucide-react";
import DeckCurvePanel from "~/components/lobby/deck-page/deck-curve-panel";
import { Button } from "~/components/ui/button";
import { toggleBucketFocus } from "~/lib/deck-page/deckFocus";
import DeckCards from "./deck-cards";
import DeckToolbar from "./deck-toolbar";
import StartPanel from "./start-panel";
import TextView from "./text-view";
import type { DeckEditor } from "./useDeckEditor";
import type { EditorView } from "./useEditorView";

/** The deck page's body as an editor: the same curve, Piles and List, plus
 *  the deck as text. With no cards, the first screen of a new deck. */
export default function DeckArea({
    editor,
    view,
    onSearch,
}: {
    editor: DeckEditor;
    view: EditorView;
    /** Opens the card search. */
    onSearch: () => void;
}) {
    const { model, search } = editor;
    const { focus, setFocus } = view;
    const text = view.view === "text";
    if (editor.empty && !text)
        return (
            <StartPanel
                editor={editor}
                onType={() => view.quickAdd.current?.focus()}
                onSearch={onSearch}
                onPaste={() => view.setView("text")}
            />
        );
    const bucket = focus?.bucket;
    return (
        <div className="flex flex-col gap-4">
            <DeckToolbar editor={editor} view={view} />
            {!text && model.size > 0 && (
                <DeckCurvePanel
                    model={model}
                    lit={bucket ?? null}
                    phone={view.phone}
                    onPick={(b) =>
                        setFocus(toggleBucketFocus(focus, model.buckets[b]))
                    }
                />
            )}
            {!text && focus && bucket !== undefined && (
                <div className="flex items-center gap-2">
                    <Button variant="secondary" onClick={() => setFocus(null)}>
                        {focus.title}
                        <X aria-hidden />
                    </Button>
                    <Button
                        variant="ghost"
                        onClick={() => {
                            search.setFilters((f) => ({
                                ...f,
                                ...(editor.colors.length > 0 &&
                                    search.inColors),
                                manaValues: [bucket],
                            }));
                            onSearch();
                        }}
                    >
                        <Search aria-hidden />
                        Find more at {focus.title}
                    </Button>
                </div>
            )}
            {text ? (
                <TextView
                    editor={editor}
                    onDone={() => view.setView("piles")}
                />
            ) : (
                <DeckCards editor={editor} view={view} />
            )}
        </div>
    );
}
