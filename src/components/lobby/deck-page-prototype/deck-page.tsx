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
import type { GroupingKind } from "@convex/deckLayout";
import ZoneGroupingSelect from "~/components/deckbuilder/zone-grouping-select";
import ZoneSplitCreaturesToggle from "~/components/deckbuilder/zone-split-creatures-toggle";
import { deckBands } from "./deck-groups";
import { useDeckModel, type Focus } from "./deck-model";
import DeckRail from "./deck-rail";
import ManaCurve, { type CurveKind } from "./mana-curve";
import { jumpTo, litBucket, toggleBucket } from "./curve-focus";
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
    curve,
}: {
    deck: LobbyDeck;
    onBack: () => void;
    actions: React.ReactNode;
    view: DeckView;
    onView: (view: DeckView) => void;
    curve: CurveKind;
}) {
    const model = useDeckModel(deck);
    const [focus, setFocus] = useState<Focus | null>(null);
    const [tab, setTab] = useState<"deck" | "stats">("deck");
    // Tailwind `lg`: from here the preview column is on screen.
    const width = useViewportWidth();
    const railed = width >= 1024;
    const phone = width < 768;
    // One choice for both views; until it is made each opens on its natural
    // one. The real page would remember both, "Split creatures" in the
    // deckbuilder's own preference.
    const [picked, setPicked] = useState<GroupingKind | null>(null);
    const [split, setSplit] = useState(false);
    const grouping = picked ?? (view === "piles" ? "mv" : "type");
    const bands = deckBands(model, grouping, split);
    const reader = useCardReader({
        order: focus
            ? model.main.filter((r) => focus.ids.has(r.cardId))
            : bands.flatMap((b) => b.groups.flatMap((g) => g.rows)),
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
                            <ZoneGroupingSelect
                                value={grouping}
                                onChange={setPicked}
                                zoneLabel="Maindeck"
                            />
                            <ZoneSplitCreaturesToggle
                                on={split}
                                onChange={setSplit}
                                zoneLabel="Maindeck"
                            />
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
                                <div className="flex items-baseline [&>*]:mb-0">
                                    <SideboardZoneLabel count={model.size}>
                                        Maindeck
                                    </SideboardZoneLabel>
                                </div>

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
                        <ManaCurve
                            kind={curve}
                            model={model}
                            lit={litBucket(model, focus)}
                            phone={phone}
                            onPick={(i) =>
                                phone &&
                                view === "piles" &&
                                grouping === "mv" &&
                                !split
                                    ? jumpTo(i)
                                    : toggleBucket(model, focus, setFocus, i)
                            }
                        />
                        {view === "piles" ? (
                            <PilesView {...shared} bands={bands} />
                        ) : (
                            <ListView {...shared} bands={bands} />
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
