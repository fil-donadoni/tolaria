// PROTOTYPE — throwaway. The curve split into small multiples, one per type or
// colour, all on the same scale.
import { useState } from "react";
import ManaSymbol from "~/components/cards/mana-symbol";
import { Button } from "~/components/ui/button";
import SegmentedControl from "~/components/ui/segmented-control";
import { cn } from "~/lib/utils";
import {
    COLOR_BG,
    COLOR_NAME,
    COLOR_ORDER,
    focusOf,
    total,
    TYPE_BG,
    TYPE_ORDER,
    TYPE_PLURAL,
    type DeckModel,
    type Focus,
    type SetFocus,
} from "./deck-model";
import StatsPanel from "./stats-panel";

type By = "type" | "color";
const BY: readonly { value: By; label: string }[] = [
    { value: "type", label: "Type" },
    { value: "color", label: "Colour" },
];
const BAR_H = 64;

export default function StatsCurves({
    model,
    focus,
    onFocus,
}: {
    model: DeckModel;
    focus: Focus | null;
    onFocus: SetFocus;
}) {
    const [by, setBy] = useState<By>("type");
    const groups = (
        by === "type"
            ? TYPE_ORDER.map((t) => ({
                  title: TYPE_PLURAL[t],
                  fill: TYPE_BG[t],
                  symbol: null as string | null,
                  rows: model.spells.filter((r) => r.type === t),
              }))
            : COLOR_ORDER.map((c) => ({
                  title: COLOR_NAME[c],
                  fill: COLOR_BG[c],
                  symbol: c === "M" ? null : (c as string),
                  rows: model.spells.filter((r) => r.color === c),
              }))
    )
        .filter((g) => g.rows.length > 0)
        .map((g) => ({
            ...g,
            bars: model.buckets.map((b) =>
                total(g.rows.filter((r) => r.bucket === b.index))
            ),
        }));
    const max = Math.max(1, ...groups.flatMap((g) => g.bars));
    return (
        <StatsPanel
            title="Curve by"
            control={
                <SegmentedControl
                    options={BY}
                    value={by}
                    onChange={setBy}
                    ariaLabel="Split the curve by"
                />
            }
        >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {groups.map((g) => (
                    <Button
                        key={g.title}
                        variant="ghost"
                        size="regular"
                        aria-pressed={focus?.title === g.title}
                        aria-label={`${g.title}: ${total(g.rows)} cards`}
                        onClick={() => onFocus(focusOf(g.title, g.rows))}
                        className={cn(
                            "h-auto w-full flex-col items-stretch justify-start gap-2 border-border-subtle p-3",
                            focus?.title === g.title && "border-border-strong"
                        )}
                    >
                        <span className="flex items-center gap-1.5 type-body text-text">
                            {g.symbol ? (
                                <ManaSymbol
                                    symbol={g.symbol}
                                    className="size-4"
                                />
                            ) : (
                                <span className={cn("size-2.5", g.fill)} />
                            )}
                            {g.title}
                            <span className="ml-auto text-text-muted tabular-nums">
                                {total(g.rows)}
                            </span>
                        </span>
                        <span
                            className="grid grid-cols-8 items-end gap-1 border-b border-border-strong"
                            style={{ height: BAR_H + 22 }}
                        >
                            {g.bars.map((n, i) => (
                                <span
                                    key={i}
                                    className="flex flex-col items-center gap-0.5"
                                >
                                    {n > 0 && (
                                        <span className="type-secondary text-text tabular-nums">
                                            {n}
                                        </span>
                                    )}
                                    <span
                                        className={cn(
                                            "w-full rounded-t-sm",
                                            g.fill
                                        )}
                                        style={{ height: (n / max) * BAR_H }}
                                    />
                                </span>
                            ))}
                        </span>
                        <span className="grid grid-cols-8 gap-1 type-secondary font-normal text-text-muted">
                            {model.buckets.map((b) => (
                                <span key={b.index}>{b.label}</span>
                            ))}
                        </span>
                    </Button>
                ))}
            </div>
        </StatsPanel>
    );
}
