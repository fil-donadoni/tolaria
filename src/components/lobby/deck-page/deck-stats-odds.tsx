import { useState } from "react";
import NumberStepper from "~/components/ui/number-stepper";
import SegmentedControl from "~/components/ui/segmented-control";
import { focusOn } from "~/lib/deck-page/deckFocus";
import { groupDeckRows } from "~/lib/deck-page/deckPageGroups";
import type { DeckPageModel } from "~/lib/deck-page/deckPageModel";
import type { DeckFocus, DeckRow } from "~/lib/deck-page/deckPageTypes";
import { totalCopies } from "~/lib/deck-page/deckRows";
import {
    clampCount,
    describeCardsSeen,
    oddsAtLeast,
    OPENING_HAND,
} from "~/lib/deck-page/drawOdds";
import DeckOddsLine from "./deck-odds-line";
import DeckStatsBlock from "./deck-stats-block";

type OddsBy = "type" | "mv" | "card";
const ODDS_BY: readonly { value: OddsBy; label: string }[] = [
    { value: "type", label: "Type" },
    { value: "mv", label: "Mana value" },
    { value: "card", label: "Card" },
];

function linesOf(
    model: DeckPageModel,
    by: OddsBy
): { key: string; title: string; rows: readonly DeckRow[] }[] {
    if (by === "type") return groupDeckRows(model.main, "type", model.lookup);
    if (by === "mv")
        return model.buckets
            .filter((b) => b.count > 0)
            .map((b) => ({
                key: b.label,
                title: `Mana value ${b.label}`,
                rows: b.rows,
            }));
    // By name: two printings of a card are the same draw.
    return [...new Set(model.main.map((r) => r.name))]
        .map((name) => ({
            key: name,
            title: name,
            rows: model.main.filter((r) => r.name === name),
        }))
        .sort((a, b) => totalCopies(b.rows) - totalCopies(a.rows));
}

/** "At least N of these in M cards", for every type, mana value or card. */
export default function DeckStatsOdds({
    model,
    focus,
    onFocus,
}: {
    model: DeckPageModel;
    focus: DeckFocus | null;
    onFocus: (focus: DeckFocus) => void;
}) {
    const [by, setBy] = useState<OddsBy>("type");
    const [want, setWant] = useState("1");
    const [seen, setSeen] = useState(String(OPENING_HAND));
    const cards = clampCount(seen, model.size);
    const wanted = clampCount(want, cards);
    return (
        <DeckStatsBlock
            title="Odds of drawing"
            control={
                <SegmentedControl
                    options={ODDS_BY}
                    value={by}
                    onChange={setBy}
                    ariaLabel="List the odds by"
                />
            }
        >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 type-body text-text">
                At least
                <span className="w-32">
                    <NumberStepper
                        value={want}
                        onChange={setWant}
                        min={1}
                        max={cards}
                        aria-label="Copies wanted"
                    />
                </span>
                in
                <span className="w-32">
                    <NumberStepper
                        value={seen}
                        onChange={setSeen}
                        min={1}
                        max={model.size}
                        aria-label="Cards seen"
                    />
                </span>
                cards
                <span className="type-secondary text-text-muted">
                    {describeCardsSeen(cards)}
                </span>
            </div>
            <div>
                <div className="flex gap-3 px-3 pb-1 type-secondary text-text-muted">
                    <span className="flex-1">
                        {ODDS_BY.find((b) => b.value === by)?.label}
                    </span>
                    <span className="w-8 text-right">Qty</span>
                    <span className="w-28 sm:w-60">Odds</span>
                </div>
                <ul>
                    {linesOf(model, by).map((line) => {
                        const copies = totalCopies(line.rows);
                        return (
                            <DeckOddsLine
                                key={line.key}
                                title={line.title}
                                copies={copies}
                                odds={oddsAtLeast(
                                    model.size,
                                    copies,
                                    cards,
                                    wanted
                                )}
                                pressed={focus?.title === line.title}
                                onPick={() =>
                                    onFocus(focusOn(line.title, line.rows))
                                }
                            />
                        );
                    })}
                </ul>
            </div>
        </DeckStatsBlock>
    );
}
