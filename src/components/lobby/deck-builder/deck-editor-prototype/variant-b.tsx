// PROTOTYPE B "Quick add" — the deck page itself, made editable. You type a
// name and press Enter; the full search opens over the page when needed.
// Phone: the same page, with the quick add at the thumb.
import { Search } from "lucide-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Sheet, SheetContent } from "~/components/ui/sheet";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import DeckFiltersButton from "../deck-filters-button";
import { describeActiveFilters } from "../filterTags";
import CardPanel from "./card-panel";
import CardSheet from "./card-sheet";
import DeckArea from "./deck-area";
import DeckBar from "./deck-bar";
import DeckStatsView from "./deck-stats-view";
import EditorHeader from "./editor-header";
import QuickAdd from "./quick-add";
import Results from "./results";
import SearchField from "./search-field";
import SearchFilters from "./search-filters";
import SearchStatus from "./search-status";
import { useDeckArea } from "./use-deck-area";
import type { ProtoEditor } from "./use-proto-editor";

export default function VariantB({
    editor,
    onClose,
}: {
    editor: ProtoEditor;
    onClose: () => void;
}) {
    const area = useDeckArea(editor, { columnFrom: 1024, opening: "piles" });
    const [peek, setPeek] = useState<DeckRow | null>(null);
    const [open, setOpen] = useState(false);
    const quick = (
        <QuickAdd
            editor={editor}
            onPeek={setPeek}
            up={area.phone}
            onSearch={(words) => {
                editor.setText(words);
                setOpen(true);
            }}
        />
    );
    const browse = (
        <Button variant="secondary" size="large" onClick={() => setOpen(true)}>
            <Search aria-hidden />
            <span className="max-sm:sr-only">Card search</span>
        </Button>
    );
    return (
        <div className="relative flex flex-1 flex-col bg-surface-base text-text">
            <div className="mx-auto flex w-full max-w-[110rem] flex-1 flex-col gap-4 px-4 py-6 sm:px-8 short-viewport:py-2">
                <EditorHeader editor={editor} onClose={onClose} />
                {!area.phone && (
                    <div className="sticky top-0 z-20 -mx-2 flex items-center gap-3 bg-surface-base px-2 py-2">
                        <div className="flex w-full max-w-xl items-center gap-2">
                            {quick}
                            {browse}
                        </div>
                        <span className="type-secondary text-text-muted max-xl:hidden">
                            Point at a card: <kbd>+</kbd> <kbd>−</kbd> copies,{" "}
                            <kbd>S</kbd> sideboard
                        </span>
                    </div>
                )}
                <div className="flex gap-8">
                    <div
                        className="flex min-w-0 flex-1 flex-col gap-10"
                        // The card under the pointer wins over the one last typed.
                        onPointerOver={(e) => {
                            if (
                                (e.target as Element).closest(
                                    "[data-deck-card]"
                                )
                            )
                                setPeek(null);
                        }}
                    >
                        <DeckArea
                            editor={editor}
                            area={area}
                            curve
                            onFind={() => setOpen(true)}
                        />
                        <div>
                            <h2 className="mb-3 type-section-title text-parchment">
                                Stats
                            </h2>
                            <DeckStatsView editor={editor} area={area} />
                        </div>
                    </div>
                    {area.column && (
                        <aside className="w-80 shrink-0">
                            <div className="sticky top-16 flex max-h-[calc(100dvh-17rem)] flex-col">
                                <CardPanel
                                    editor={editor}
                                    reader={area.reader}
                                    row={peek ?? area.shown}
                                />
                            </div>
                        </aside>
                    )}
                </div>
            </div>
            {area.phone && (
                <DeckBar>
                    {quick}
                    {browse}
                </DeckBar>
            )}
            <Sheet open={open} onOpenChange={setOpen} modal={false}>
                <SheetContent
                    side={area.phone ? "bottom" : "left"}
                    title="Card search"
                    showOverlay={area.phone}
                    className={
                        area.phone
                            ? "h-[calc(100dvh-2rem)]"
                            : "gap-0 border-r border-border-strong data-[side=left]:w-[min(46rem,calc(100vw-24rem))] data-[side=left]:max-w-none data-[side=left]:sm:max-w-none"
                    }
                >
                    <div className="flex min-h-0 flex-1 flex-col">
                        <div className="flex shrink-0 flex-col gap-3 p-4 md:pr-14">
                            <div className="flex items-center gap-2">
                                <SearchField editor={editor} />
                                {area.phone && (
                                    <DeckFiltersButton
                                        activeCount={
                                            describeActiveFilters(
                                                editor.filters
                                            ).length
                                        }
                                        resultCount={
                                            editor.search.idle
                                                ? null
                                                : editor.search.entries.length
                                        }
                                    >
                                        <SearchFilters editor={editor} />
                                    </DeckFiltersButton>
                                )}
                            </div>
                            {!area.phone && <SearchFilters editor={editor} />}
                            <SearchStatus editor={editor} />
                        </div>
                        <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-2 pb-24">
                            <Results
                                editor={editor}
                                reader={area.reader}
                                width="8rem"
                            />
                        </div>
                    </div>
                </SheetContent>
            </Sheet>
            <CardSheet editor={editor} reader={area.reader} />
        </div>
    );
}
