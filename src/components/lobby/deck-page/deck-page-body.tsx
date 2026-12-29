import { useMemo, useState } from "react";
import type { GroupingKind } from "@convex/deckLayout";
import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { useDeckCardReader } from "~/hooks/useDeckCardReader";
import { useSplitCreatures } from "~/hooks/useSplitCreatures";
import { useViewportWidth } from "~/hooks/useViewportWidth";
import {
    deckGroupElementId,
    toggleBucketFocus,
} from "~/lib/deck-page/deckFocus";
import { deckBands } from "~/lib/deck-page/deckPageGroups";
import { buildDeckPageModel } from "~/lib/deck-page/deckPageModel";
import { illegalCardNames } from "~/lib/deck-page/illegalCards";
import type {
    DeckCardExtrasFor,
    DeckFocus,
} from "~/lib/deck-page/deckPageTypes";
import { useDeckCardShapeResolver } from "~/lib/deckCardShape";
import type { LobbyDeck } from "~/lib/deckTypes";
import {
    loadDeckPageGrouping,
    saveDeckPageGrouping,
    type DeckPageView,
} from "~/lib/deckViewPrefs";
import { cn } from "~/lib/utils";
import DeckCurvePanel from "./deck-curve-panel";
import DeckFocusSheet from "./deck-focus-sheet";
import DeckListView from "./deck-list-view";
import DeckPageToolbar from "./deck-page-toolbar";
import DeckPilesView from "./deck-piles-view";
import DeckRail from "./deck-rail";
import DeckReaderLayer from "./deck-reader-layer";
import DeckStatsSection from "./deck-stats-section";

/** Tailwind `lg`: from here the preview column is on screen. */
const COLUMN_FROM = 1024;
/** Tailwind `md`: below it, the phone layout. */
const PHONE_BELOW = 768;

const STATS_ID = "deck-stats";
const scrollTo = (id: string) =>
    document
        .getElementById(id)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });

/** The grouping each view opens on, until the viewer picks one for both. */
const OPENING_GROUPING: Record<DeckPageView, GroupingKind> = {
    piles: "mv",
    list: "type",
};

/** Everything under the deck page's header (issue #15161): the deck as Piles
 *  or as a List under one set of layout controls, its curve, the preview
 *  column and the statistics. Reads the deck, never writes it. */
export default function DeckPageBody({
    deck,
    view,
    onViewChange,
}: {
    deck: LobbyDeck;
    view: DeckPageView;
    onViewChange: (view: DeckPageView) => void;
}) {
    const resolve = useDeckCardShapeResolver(deck.format === "manual");
    const model = useMemo(
        () => buildDeckPageModel(deck.cards, deck.sideboard ?? [], resolve),
        [deck.cards, deck.sideboard, resolve]
    );
    const [picked, setPicked] = useState(() => loadDeckPageGrouping());
    const [split, setSplit] = useSplitCreatures();
    const [focus, setFocus] = useState<DeckFocus | null>(null);
    const [tab, setTab] = useState<"deck" | "stats">("deck");
    const width = useViewportWidth();
    const column = width >= COLUMN_FROM;
    const phone = width < PHONE_BELOW;

    const grouping = picked ?? OPENING_GROUPING[view];
    const bands = useMemo(
        () => deckBands(model, grouping, split),
        [model, grouping, split]
    );
    const extras = useMemo((): DeckCardExtrasFor => {
        const refused = illegalCardNames(deck.reasons);
        return (row) => ({ illegal: refused.has(row.name) });
    }, [deck.reasons]);
    const inPlace = focus?.bucket !== undefined;
    const order = useMemo(() => {
        if (focus && focus.bucket === undefined)
            return model.main.filter((r) => focus.ids.has(r.cardId));
        return bands.flatMap((b) => b.groups.flatMap((g) => g.rows));
    }, [bands, focus, model.main]);
    const reader = useDeckCardReader({ order, column });

    if (model.main.length + model.side.length === 0)
        return (
            <p className="text-sm text-text-muted">This deck has no cards.</p>
        );

    const pickBucket = (bucket: number) => {
        // The one layout with a group per bar: a phone goes there.
        if (phone && view === "piles" && grouping === "mv" && !split)
            scrollTo(deckGroupElementId("all", `mv:${bucket}`));
        else setFocus(toggleBucketFocus(focus, model.buckets[bucket]));
    };
    // Under the column, picking the same line again lets go; the sheet has
    // its own close.
    const pickCards = (next: DeckFocus) =>
        setFocus(column && next.title === focus?.title ? null : next);
    const View = view === "piles" ? DeckPilesView : DeckListView;

    return (
        <>
            <Tabs
                value={tab}
                onValueChange={(next) => {
                    setFocus(null);
                    setTab(next as "deck" | "stats");
                }}
                className="md:hidden"
            >
                <TabsList>
                    <TabsTrigger value="deck">Deck</TabsTrigger>
                    <TabsTrigger value="stats">Stats</TabsTrigger>
                </TabsList>
            </Tabs>
            <div className="flex gap-8">
                <div className="flex min-w-0 flex-1 flex-col gap-10">
                    <div
                        className={cn(
                            "flex flex-col gap-4",
                            tab !== "deck" && "max-md:hidden"
                        )}
                    >
                        <DeckPageToolbar
                            view={view}
                            onViewChange={onViewChange}
                            grouping={grouping}
                            onGroupingChange={(next) => {
                                saveDeckPageGrouping(next);
                                setPicked(next);
                            }}
                            split={split}
                            onSplitChange={setSplit}
                            chip={inPlace ? focus.title : null}
                            onClearChip={() => setFocus(null)}
                            size={model.size}
                            onShowStats={() => scrollTo(STATS_ID)}
                        />
                        {model.size > 0 && (
                            <DeckCurvePanel
                                model={model}
                                lit={focus?.bucket ?? null}
                                phone={phone}
                                onPick={pickBucket}
                            />
                        )}
                        <View
                            bands={bands}
                            focus={focus}
                            reader={reader}
                            extras={extras}
                        />
                    </div>
                    {model.size > 0 && (
                        <div className={cn(tab !== "stats" && "max-md:hidden")}>
                            <h2 className="mb-3 type-section-title text-parchment max-md:hidden">
                                Stats
                            </h2>
                            <DeckStatsSection
                                id={STATS_ID}
                                cards={deck.cards}
                                model={model}
                                focus={focus}
                                onFocus={pickCards}
                                reader={reader}
                            />
                        </div>
                    )}
                </div>
                <DeckRail
                    rows={model.main}
                    focus={focus}
                    onClearFocus={() => setFocus(null)}
                    reader={reader}
                    fallback={
                        model.main.find(
                            (r) => r.cardId === deck.featuredCardId
                        ) ?? [...model.main, ...model.side][0]
                    }
                />
            </div>
            <DeckFocusSheet
                focus={column || inPlace ? null : focus}
                rows={model.main}
                reader={reader}
                onClose={() => setFocus(null)}
            />
            <DeckReaderLayer reader={reader} />
        </>
    );
}
