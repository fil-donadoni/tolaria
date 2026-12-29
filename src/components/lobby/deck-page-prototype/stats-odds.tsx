// PROTOTYPE — throwaway. Draw odds: at least N of a kind in the cards seen.
import { useState } from "react";
import NumberStepper from "~/components/ui/number-stepper";
import SegmentedControl from "~/components/ui/segmented-control";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import {
    focusOf,
    total,
    TYPE_PLURAL,
    type DeckModel,
    type Focus,
    type SetFocus,
} from "./deck-model";
import { oddsAtLeast, percent } from "./draw-odds";
import StatsPanel from "./stats-panel";

type By = "type" | "mv" | "card";
const BY: readonly { value: By; label: string }[] = [
    { value: "type", label: "Type" },
    { value: "mv", label: "Mana value" },
    { value: "card", label: "Card" },
];

const HAND = 7;
function when(seen: number): string {
    if (seen < HAND) return `after a mulligan to ${seen}`;
    if (seen === HAND) return "your opening hand";
    return `turn ${seen - HAND + 1} on the play, turn ${seen - HAND} on the draw`;
}

const clamp = (raw: string, max: number) =>
    Math.min(max, Math.max(1, Number.parseInt(raw, 10) || 1));

export default function StatsOdds({
    model,
    focus,
    onFocus,
}: {
    model: DeckModel;
    focus: Focus | null;
    onFocus: SetFocus;
}) {
    const [by, setBy] = useState<By>("type");
    const [want, setWant] = useState("1");
    const [seen, setSeen] = useState(String(HAND));
    const n = clamp(seen, model.size);
    const k = clamp(want, n);
    const lines =
        by === "type"
            ? model.byType.map((g) => ({
                  title: TYPE_PLURAL[g.type],
                  rows: g.rows,
              }))
            : by === "mv"
              ? model.buckets.map((b) => ({
                    title: `Mana value ${b.label}`,
                    rows: b.rows,
                }))
              : [...model.main]
                    .sort((a, b) => b.count - a.count)
                    .map((r) => ({ title: r.name, rows: [r] }));
    return (
        <StatsPanel
            title="Odds of drawing"
            control={
                <SegmentedControl
                    options={BY}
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
                        max={n}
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
                    {when(n)}
                </span>
            </div>
            <div>
                <div className="flex gap-3 px-3 pb-1 type-secondary text-text-muted">
                    <span className="flex-1">
                        {BY.find((b) => b.value === by)?.label}
                    </span>
                    <span className="w-8 text-right">Qty</span>
                    <span className="w-28 sm:w-60">Odds</span>
                </div>
                <ul>
                    {lines
                        .filter((l) => l.rows.length > 0)
                        .map((l) => {
                            const qty = total(l.rows);
                            const p = oddsAtLeast(model.size, qty, n, k);
                            return (
                                <li key={l.title}>
                                    <Button
                                        variant="ghost"
                                        size="regular"
                                        aria-pressed={focus?.title === l.title}
                                        onClick={() =>
                                            onFocus(focusOf(l.title, l.rows))
                                        }
                                        className={cn(
                                            "w-full justify-start gap-3 tabular-nums",
                                            focus?.title === l.title &&
                                                "bg-accent-soft text-parchment"
                                        )}
                                    >
                                        <span className="min-w-0 flex-1 truncate text-left type-body text-text">
                                            {l.title}
                                        </span>
                                        <span className="w-8 text-right type-body text-text-muted">
                                            {qty}
                                        </span>
                                        <span className="flex w-28 items-center gap-2 sm:w-60">
                                            <span className="h-2.5 flex-1 bg-surface-elevated">
                                                <span
                                                    className="block h-full rounded-r-sm bg-secondary-accent"
                                                    style={{
                                                        width: `${p * 100}%`,
                                                    }}
                                                />
                                            </span>
                                            <span className="w-10 text-right type-body text-parchment">
                                                {percent(p)}
                                            </span>
                                        </span>
                                    </Button>
                                </li>
                            );
                        })}
                </ul>
            </div>
        </StatsPanel>
    );
}
