// PROTOTYPE — throwaway. The combined page: Piles | List over shared stats.
// Phone: Deck | Stats tabs. The view lives in ?view= (the real page would
// remember it per user).
import { useState } from "react";
import { ArrowDown, LayoutGrid, List, X } from "lucide-react";
import DeckDetailMeta from "~/components/lobby/deck-detail-meta";
import { Button } from "~/components/ui/button";
import PageContainer from "~/components/ui/page-container";
import SegmentedControl from "~/components/ui/segmented-control";
import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs";
import type { LobbyDeck } from "~/lib/deckTypes";
import { cn } from "~/lib/utils";
import SideboardZoneLabel from "~/components/board/sideboarding/sideboard-zone-label";
import DeckExportButton from "~/components/lobby/deck-builder/deck-export-button";
import { useViewportWidth } from "~/hooks/useViewportWidth";
import { useDeckModel, type Focus } from "./deck-model";
import { INLINE_PX } from "./curve-columns";
import DeckRail from "./deck-rail";
import ManaCurve, { ColorLegend } from "./mana-curve";
import { useCardReader } from "./use-card-reader";
import DeckStatsSection from "./deck-stats-section";
import ListView from "./list-view";
import PilesView from "./piles-view";
import { Illegal } from "./proto-bits";

export type DeckView = "piles" | "list";
const VIEWS = [
    {
        value: "piles" as const,
        label: (
            <span className="flex items-center gap-1.5">
                <LayoutGrid className="size-3.5" aria-hidden />
                Piles
            </span>
        ),
    },
    {
        value: "list" as const,
        label: (
            <span className="flex items-center gap-1.5">
                <List className="size-3.5" aria-hidden />
                List
            </span>
        ),
    },
];

export default function DeckPage({
    deck,
    onBack,
    actions,
    view,
    onView,
}: {
    deck: LobbyDeck;
    onBack: () => void;
    actions: React.ReactNode;
    view: DeckView;
    onView: (view: DeckView) => void;
}) {
    const model = useDeckModel(deck);
    const [focus, setFocus] = useState<Focus | null>(null);
    const [tab, setTab] = useState<"deck" | "stats">("deck");
    // Tailwind `lg`: from here the preview column is on screen.
    const width = useViewportWidth();
    const railed = width >= 1024;
    const inline = view === "piles" && width >= INLINE_PX;
    const reader = useCardReader({
        order: focus
            ? model.main.filter((r) => focus.ids.has(r.cardId))
            : view === "piles"
              ? [...model.lands, ...model.spells, ...model.side]
              : [...model.byType.flatMap((g) => g.rows), ...model.side],
        floating: !railed,
    });
    const shared = { model, focus, setFocus, reader };
    return (
        <PageContainer
            width="full"
            title={deck.name}
            back={{ label: "Back", onBack }}
            subtitle={<DeckDetailMeta deck={deck} provenance="" />}
            actions={
                <>
                    <DeckExportButton
                        deck={{
                            cards: deck.cards,
                            sideboard: deck.sideboard ?? [],
                        }}
                    />
                    {actions}
                </>
            }
        >
            <Illegal deck={deck} />
            <Tabs
                value={tab}
                onValueChange={(v) => {
                    setFocus(null);
                    setTab(v as "deck" | "stats");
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
                        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                            <SegmentedControl
                                options={VIEWS}
                                value={view}
                                onChange={onView}
                                ariaLabel="Show the deck as"
                            />
                            <div className="flex items-baseline max-md:hidden [&>*]:mb-0">
                                <SideboardZoneLabel count={model.size}>
                                    Maindeck
                                </SideboardZoneLabel>
                            </div>
                            <div className="max-md:hidden">
                                <ColorLegend model={model} />
                            </div>
                            {focus && (focus.inPlace || !railed) && (
                                <Button
                                    variant="secondary"
                                    size="regular"
                                    onClick={() => setFocus(null)}
                                >
                                    {focus.title}
                                    <X aria-hidden />
                                </Button>
                            )}
                            <span className="ml-auto flex items-center gap-3 type-secondary text-text-muted max-md:hidden">
                                <span>
                                    Average mana value{" "}
                                    <strong className="text-parchment">
                                        {model.average.toFixed(2)}
                                    </strong>
                                </span>
                                <Button
                                    variant="ghost"
                                    size="regular"
                                    onClick={() =>
                                        document
                                            .getElementById("deck-stats")
                                            ?.scrollIntoView({
                                                behavior: "smooth",
                                            })
                                    }
                                >
                                    Stats
                                    <ArrowDown aria-hidden />
                                </Button>
                            </span>
                        </div>
                        <ManaCurve {...shared} inline={inline} />
                        {view === "piles" ? (
                            <PilesView {...shared} inline={inline} />
                        ) : (
                            <ListView {...shared} />
                        )}
                    </div>
                    <div className={cn(tab !== "stats" && "max-md:hidden")}>
                        <h2 className="mb-3 type-section-title text-parchment max-md:hidden">
                            Stats
                        </h2>
                        <DeckStatsSection
                            deck={deck}
                            railed={railed}
                            {...shared}
                        />
                    </div>
                </div>
                <DeckRail
                    {...shared}
                    fallbackId={deck.featuredCardId ?? model.main[0]?.cardId}
                />
            </div>
            {reader.layer}
        </PageContainer>
    );
}
