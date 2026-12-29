import { ArrowDown, LayoutGrid, List, X } from "lucide-react";
import type { GroupingKind } from "@convex/deckLayout";
import SideboardZoneLabel from "~/components/board/sideboarding/sideboard-zone-label";
import ZoneGroupingSelect from "~/components/deckbuilder/zone-grouping-select";
import ZoneSplitCreaturesToggle from "~/components/deckbuilder/zone-split-creatures-toggle";
import { Button } from "~/components/ui/button";
import SegmentedControl from "~/components/ui/segmented-control";
import type { DeckPageView } from "~/lib/deckViewPrefs";

const VIEWS: readonly { value: DeckPageView; label: React.ReactNode }[] = [
    {
        value: "piles",
        label: (
            <span className="flex items-center gap-1.5">
                <LayoutGrid className="size-3.5" aria-hidden />
                Piles
            </span>
        ),
    },
    {
        value: "list",
        label: (
            <span className="flex items-center gap-1.5">
                <List className="size-3.5" aria-hidden />
                List
            </span>
        ),
    },
];

/** How the deck is laid out (issue #15161): Piles or List, then the
 *  deckbuilder's own Group and Split creatures controls, for both views. */
export default function DeckPageToolbar({
    view,
    onViewChange,
    grouping,
    onGroupingChange,
    split,
    onSplitChange,
    chip,
    onClearChip,
    size,
    onShowStats,
}: {
    view: DeckPageView;
    onViewChange: (view: DeckPageView) => void;
    grouping: GroupingKind;
    onGroupingChange: (grouping: GroupingKind) => void;
    split: boolean;
    onSplitChange: (split: boolean) => void;
    /** What is in the spotlight, when nothing else on screen says it. */
    chip: string | null;
    onClearChip: () => void;
    /** Maindeck copies. */
    size: number;
    onShowStats: () => void;
}) {
    return (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <SegmentedControl
                options={VIEWS}
                value={view}
                onChange={onViewChange}
                ariaLabel="Show the deck as"
            />
            <ZoneGroupingSelect
                value={grouping}
                onChange={onGroupingChange}
                zoneLabel="Maindeck"
            />
            <ZoneSplitCreaturesToggle
                on={split}
                onChange={onSplitChange}
                zoneLabel="Maindeck"
            />
            {chip !== null && (
                <Button
                    variant="secondary"
                    size="regular"
                    onClick={onClearChip}
                >
                    {chip}
                    <X aria-hidden />
                </Button>
            )}
            <div className="ml-auto flex items-center gap-3 type-secondary text-text-muted max-md:hidden">
                <div className="flex items-baseline [&>*]:mb-0">
                    <SideboardZoneLabel count={size}>
                        Maindeck
                    </SideboardZoneLabel>
                </div>
                <Button variant="ghost" size="regular" onClick={onShowStats}>
                    Stats
                    <ArrowDown aria-hidden />
                </Button>
            </div>
        </div>
    );
}
