// PROTOTYPE C "Gallery" — the catalogue is the page, the deck is a tray beside
// it. Clicking a curve column narrows the gallery to that mana value.
// Phone: the tray is a bar at the bottom that opens into the list.
import { ChevronUp } from "lucide-react";
import { useState } from "react";
import DeckArea from "./deck-area";
import { Button } from "~/components/ui/button";
import SegmentedControl from "~/components/ui/segmented-control";
import { Sheet, SheetContent } from "~/components/ui/sheet";
import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs";
import DeckFiltersButton from "../deck-filters-button";
import { describeActiveFilters } from "../filterTags";
import CardSheet from "./card-sheet";
import DeckBar, { MiniCurve } from "./deck-bar";
import DeckStatsView from "./deck-stats-view";
import DeckTray from "./deck-tray";
import EditorHeader from "./editor-header";
import Results from "./results";
import SearchField from "./search-field";
import SearchFilters from "./search-filters";
import SearchStatus from "./search-status";
import { useDeckArea } from "./use-deck-area";
import type { ProtoEditor } from "./use-proto-editor";

const SIZES = [
    { value: "8rem", label: "S", ariaLabel: "Small cards" },
    { value: "10.5rem", label: "M", ariaLabel: "Medium cards" },
    { value: "14rem", label: "L", ariaLabel: "Large cards" },
] as const;
type Tab = "cards" | "deck" | "stats";

export default function VariantC({
    editor,
    onClose,
}: {
    editor: ProtoEditor;
    onClose: () => void;
}) {
    // No preview column here: the float beside the card is the preview.
    const area = useDeckArea(editor, {
        columnFrom: Infinity,
        opening: "piles",
    });
    const [size, setSize] =
        useState<(typeof SIZES)[number]["value"]>("10.5rem");
    const [tab, setTab] = useState<Tab>("cards");
    const [tray, setTray] = useState(false);
    const wide = area.width >= 1024;
    return (
        <div className="flex min-h-0 flex-1 flex-col bg-surface-base text-text">
            <div className="shrink-0 border-b border-border-subtle px-4 py-3 short-viewport:py-1">
                <EditorHeader editor={editor} onClose={onClose} />
            </div>
            <div className="flex min-h-0 flex-1">
                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <div className="flex shrink-0 flex-col gap-3 px-4 pt-3 pb-2 lg:px-6">
                        <div className="flex flex-wrap items-center gap-3">
                            <Tabs
                                value={tab}
                                onValueChange={(t) => setTab(t as Tab)}
                            >
                                <TabsList>
                                    <TabsTrigger value="cards">
                                        Cards
                                    </TabsTrigger>
                                    <TabsTrigger value="deck">Deck</TabsTrigger>
                                    <TabsTrigger value="stats">
                                        Stats
                                    </TabsTrigger>
                                </TabsList>
                            </Tabs>
                            {tab === "cards" && (
                                <div className="flex min-w-60 flex-1 items-center gap-2">
                                    <SearchField editor={editor} />
                                    {wide ? (
                                        <SegmentedControl
                                            options={SIZES}
                                            value={size}
                                            onChange={setSize}
                                            ariaLabel="Card size"
                                        />
                                    ) : (
                                        <DeckFiltersButton
                                            activeCount={
                                                describeActiveFilters(
                                                    editor.filters
                                                ).length
                                            }
                                            resultCount={
                                                editor.search.idle
                                                    ? null
                                                    : editor.search.entries
                                                          .length
                                            }
                                        >
                                            <SearchFilters editor={editor} />
                                        </DeckFiltersButton>
                                    )}
                                </div>
                            )}
                        </div>
                        {tab === "cards" && wide && (
                            <SearchFilters editor={editor} />
                        )}
                        {tab === "cards" && <SearchStatus editor={editor} />}
                    </div>
                    <div
                        key={tab}
                        className="min-h-0 flex-1 overflow-y-auto px-4 pt-2 pb-24 lg:px-6"
                    >
                        {tab === "cards" ? (
                            <Results
                                editor={editor}
                                reader={area.reader}
                                width={wide ? size : "7rem"}
                            />
                        ) : tab === "deck" ? (
                            <DeckArea
                                editor={editor}
                                area={area}
                                curve={!wide}
                                onFind={() => setTab("cards")}
                            />
                        ) : (
                            <DeckStatsView editor={editor} area={area} />
                        )}
                    </div>
                </div>
                {wide && (
                    <aside
                        aria-label="Deck tray"
                        className="w-96 shrink-0 overflow-y-auto border-l border-border-subtle p-4 pb-20"
                    >
                        <DeckTray editor={editor} area={area} />
                    </aside>
                )}
            </div>
            {!wide && (
                <DeckBar>
                    <Button
                        variant="secondary"
                        size="large"
                        className="w-full justify-between"
                        onClick={() => setTray(true)}
                    >
                        <span>
                            {editor.model.size} main · {editor.deck.side.length}{" "}
                            side
                        </span>
                        <MiniCurve editor={editor} />
                        <ChevronUp aria-hidden />
                    </Button>
                </DeckBar>
            )}
            <Sheet open={tray} onOpenChange={setTray}>
                <SheetContent side="bottom" title={editor.name}>
                    <div className="px-4 py-2">
                        <DeckTray editor={editor} area={area} />
                    </div>
                </SheetContent>
            </Sheet>
            <CardSheet editor={editor} reader={area.reader} />
        </div>
    );
}
