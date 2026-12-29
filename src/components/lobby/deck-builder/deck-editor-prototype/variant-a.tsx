// PROTOTYPE A "Workbench" — search, deck and card side by side, always open.
// Phone: three tabs, Search | Deck | Stats.
import { useState } from "react";
import DeckStatsCurveChart from "~/components/deckbuilder/deck-stats-curve-chart";
import { Panel } from "~/components/ui/panel";
import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { toggleBucketFocus } from "~/lib/deck-page/deckFocus";
import { cn } from "~/lib/utils";
import DeckFiltersButton from "../deck-filters-button";
import { describeActiveFilters } from "../filterTags";
import CardPanel from "./card-panel";
import CardSheet from "./card-sheet";
import DeckArea from "./deck-area";
import DeckStatsView from "./deck-stats-view";
import EditorHeader from "./editor-header";
import Results from "./results";
import SearchField from "./search-field";
import SearchFilters from "./search-filters";
import SearchStatus from "./search-status";
import { useDeckArea } from "./use-deck-area";
import type { ProtoEditor } from "./use-proto-editor";

type Tab = "search" | "deck" | "stats";
const CARD_COLUMN_FROM = 1400;

export default function VariantA({
    editor,
    onClose,
}: {
    editor: ProtoEditor;
    onClose: () => void;
}) {
    const area = useDeckArea(editor, {
        columnFrom: CARD_COLUMN_FROM,
        opening: "piles",
    });
    const [tab, setTab] = useState<Tab>("deck");
    const dock = area.width >= 1024;
    const active = describeActiveFilters(editor.filters).length;
    return (
        <div className="flex min-h-0 flex-1 flex-col bg-surface-base text-text">
            <div className="shrink-0 border-b border-border-subtle px-4 py-3 short-viewport:py-1">
                <EditorHeader editor={editor} onClose={onClose} />
            </div>
            <Tabs
                value={tab}
                onValueChange={(t) => setTab(t as Tab)}
                className="shrink-0 px-4 pt-2 lg:hidden"
            >
                <TabsList>
                    <TabsTrigger value="search">Search</TabsTrigger>
                    <TabsTrigger value="deck">Deck</TabsTrigger>
                    <TabsTrigger value="stats">Stats</TabsTrigger>
                </TabsList>
            </Tabs>
            <div className="flex min-h-0 flex-1">
                <section
                    aria-label="Card search"
                    className={cn(
                        "flex min-h-0 w-full flex-col lg:w-96 lg:shrink-0 lg:border-r lg:border-border-subtle",
                        tab !== "search" && "max-lg:hidden"
                    )}
                >
                    <div className="flex shrink-0 flex-col gap-3 px-4 pt-3 pb-2">
                        <div className="flex items-center gap-2">
                            <SearchField editor={editor} />
                            {!dock && (
                                <DeckFiltersButton
                                    activeCount={active}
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
                        {dock && <SearchFilters editor={editor} />}
                        <SearchStatus editor={editor} />
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-2 pb-24">
                        <Results
                            editor={editor}
                            reader={area.reader}
                            width={dock ? "6.5rem" : "7rem"}
                        />
                    </div>
                </section>
                <section
                    aria-label="Deck"
                    className={cn(
                        "min-h-0 min-w-0 flex-1 overflow-y-auto px-4 pt-3 pb-24 lg:px-6",
                        tab === "search" && "max-lg:hidden"
                    )}
                >
                    <Tabs
                        value={tab === "stats" ? "stats" : "deck"}
                        onValueChange={(t) => setTab(t as Tab)}
                        className="mb-3 max-lg:hidden"
                    >
                        <TabsList>
                            <TabsTrigger value="deck">Deck</TabsTrigger>
                            <TabsTrigger value="stats">Stats</TabsTrigger>
                        </TabsList>
                    </Tabs>
                    {tab === "stats" ? (
                        <DeckStatsView editor={editor} area={area} />
                    ) : (
                        <DeckArea
                            editor={editor}
                            area={area}
                            curve={!area.column}
                            onFind={() => !dock && setTab("search")}
                        />
                    )}
                </section>
                {area.column && (
                    <aside className="flex w-80 shrink-0 flex-col gap-3 overflow-y-auto border-l border-border-subtle p-4 pb-16">
                        <Panel density="compact" className="shrink-0">
                            <div className="flex items-baseline justify-between pb-1">
                                <h2 className="type-panel-title text-parchment">
                                    Mana curve
                                </h2>
                                <span className="type-secondary text-text-muted tabular-nums">
                                    Average {editor.model.average.toFixed(2)}
                                </span>
                            </div>
                            <DeckStatsCurveChart
                                curve={editor.model.buckets.map((b) => b.count)}
                                lit={area.focus?.bucket ?? null}
                                onPick={(b) =>
                                    area.setFocus(
                                        toggleBucketFocus(
                                            area.focus,
                                            editor.model.buckets[b]
                                        )
                                    )
                                }
                                className="[--curve-h:64px]"
                            />
                        </Panel>
                        <CardPanel
                            editor={editor}
                            reader={area.reader}
                            row={area.shown}
                        />
                    </aside>
                )}
            </div>
            <CardSheet editor={editor} reader={area.reader} />
        </div>
    );
}
