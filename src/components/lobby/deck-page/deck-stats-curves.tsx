import { useState } from "react";
import SegmentedControl from "~/components/ui/segmented-control";
import { CARD_TYPE_CHART_BG } from "~/lib/cardTypeChart";
import { focusOn } from "~/lib/deck-page/deckFocus";
import { groupDeckRows } from "~/lib/deck-page/deckPageGroups";
import { DECK_COLOR_BG } from "~/lib/deck-page/deckPageLabels";
import type { DeckPageModel } from "~/lib/deck-page/deckPageModel";
import type { DeckFocus, DeckGroup } from "~/lib/deck-page/deckPageTypes";
import { totalCopies } from "~/lib/deck-page/deckRows";
import DeckSmallCurve from "./deck-small-curve";
import DeckStatsBlock from "./deck-stats-block";

type CurvesBy = "type" | "color";
const CURVES_BY: readonly { value: CurvesBy; label: string }[] = [
    { value: "type", label: "Type" },
    { value: "color", label: "Colour" },
];

const fillOf = (group: DeckGroup): string =>
    (group.color && DECK_COLOR_BG[group.color]) ??
    (group.type && CARD_TYPE_CHART_BG[group.type]) ??
    "bg-border-strong";

/** The curve taken apart: one small curve per type or colour, on one scale. */
export default function DeckStatsCurves({
    model,
    focus,
    onFocus,
}: {
    model: DeckPageModel;
    focus: DeckFocus | null;
    onFocus: (focus: DeckFocus) => void;
}) {
    const [by, setBy] = useState<CurvesBy>("type");
    const curves = groupDeckRows(model.spells, by, model.lookup).map(
        (group) => ({
            group,
            bars: model.buckets.map((b) =>
                totalCopies(group.rows.filter((r) => r.bucket === b.index))
            ),
        })
    );
    const max = Math.max(1, ...curves.flatMap((c) => c.bars));
    return (
        <DeckStatsBlock
            title="Curve by"
            control={
                <SegmentedControl
                    options={CURVES_BY}
                    value={by}
                    onChange={setBy}
                    ariaLabel="Split the curve by"
                />
            }
        >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {curves.map(({ group, bars }) => (
                    <DeckSmallCurve
                        key={group.key}
                        title={group.title}
                        color={group.color}
                        fill={fillOf(group)}
                        copies={totalCopies(group.rows)}
                        bars={bars}
                        max={max}
                        pressed={focus?.title === group.title}
                        onPick={() => onFocus(focusOn(group.title, group.rows))}
                    />
                ))}
            </div>
        </DeckStatsBlock>
    );
}
