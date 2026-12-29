// surface-form: dialog
import { Sheet, SheetContent } from "~/components/ui/sheet";
import DeckFiltersButton from "../deck-filters-button";
import { describeActiveFilters } from "../filterTags";
import Results from "./results";
import SearchField from "./search-field";
import SearchFilters from "./search-filters";
import SearchStatus from "./search-status";
import type { DeckEditor } from "./useDeckEditor";
import type { EditorView } from "./useEditorView";

/** The card search: a drawer beside the deck, a bottom sheet on a phone. A
 *  click anywhere else closes it and still does its own job. */
export default function SearchDrawer({
    editor,
    view,
    open,
    onOpenChange,
}: {
    editor: DeckEditor;
    view: EditorView;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const { search } = editor;
    const { phone } = view;
    return (
        <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
            <SheetContent
                side={phone ? "bottom" : "left"}
                title="Card search"
                showOverlay={phone}
                className={
                    phone
                        ? "h-[calc(100dvh-2rem)]"
                        : "gap-0 border-r border-border-strong data-[side=left]:w-[min(46rem,calc(100vw-24rem))] data-[side=left]:max-w-none data-[side=left]:sm:max-w-none"
                }
            >
                <div className="flex min-h-0 flex-1 flex-col">
                    <div className="flex shrink-0 flex-col gap-3 p-4 md:pr-14">
                        <div className="flex items-center gap-2">
                            <SearchField search={search} />
                            {phone && (
                                <DeckFiltersButton
                                    activeCount={
                                        describeActiveFilters({
                                            ...search.filters,
                                            text: "",
                                        }).length
                                    }
                                    resultCount={
                                        search.idle
                                            ? null
                                            : search.entries.length
                                    }
                                >
                                    <SearchFilters editor={editor} />
                                </DeckFiltersButton>
                            )}
                        </div>
                        {!phone && <SearchFilters editor={editor} />}
                        <SearchStatus search={search} />
                    </div>
                    <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto pt-6 pr-8 pb-24 pl-6 max-md:px-4 max-md:pt-2">
                        <Results editor={editor} view={view} />
                    </div>
                </div>
            </SheetContent>
        </Sheet>
    );
}
