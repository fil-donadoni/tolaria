// PROTOTYPE — throwaway. THE mana curve of the deck page, the same in both
// views. Lands, 0..7+ and the Sideboard share one column template, so in Piles
// every bar stands on the cards it counts.
import ManaSymbol from "~/components/cards/mana-symbol";
import { Button } from "~/components/ui/button";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { cn } from "~/lib/utils";
import { curveColumns } from "./curve-columns";
import {
    COLOR_BG,
    COLOR_NAME,
    COLOR_ORDER,
    focusOf,
    total,
    type DeckModel,
    type Focus,
    type Row,
    type SetFocus,
} from "./deck-model";

const BAR_H = 128;

export function ColorBar({
    rows,
    count,
    max,
    height,
}: {
    rows: Row[];
    count: number;
    max: number;
    height: number;
}) {
    const segments = COLOR_ORDER.map((c) => ({
        c,
        n: total(rows.filter((r) => r.color === c)),
    })).filter((s) => s.n > 0);
    return (
        <div className="flex w-full flex-col items-center justify-end gap-1">
            <span className="type-body font-semibold text-parchment tabular-nums">
                {count}
            </span>
            <div
                className="flex w-full flex-col-reverse gap-[2px] overflow-hidden rounded-t-sm"
                style={{ height: (count / max) * height }}
            >
                {segments.map((s) => (
                    <ControlTooltip
                        key={s.c}
                        side="right"
                        label={`${COLOR_NAME[s.c]}: ${s.n}`}
                        trigger={
                            <div
                                className={cn(
                                    "flex min-h-[3px] w-full items-center justify-center",
                                    COLOR_BG[s.c]
                                )}
                                style={{ flexGrow: s.n, flexBasis: 0 }}
                            >
                                {(s.n / max) * height >= 20 && s.c !== "M" && (
                                    <ManaSymbol
                                        symbol={s.c}
                                        className="size-4"
                                    />
                                )}
                            </div>
                        }
                    />
                ))}
            </div>
        </div>
    );
}

export function ColorLegend({ model }: { model: DeckModel }) {
    return (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 type-secondary text-text-muted">
            {COLOR_ORDER.filter((c) =>
                model.spells.some((r) => r.color === c)
            ).map((c) => (
                <li key={c} className="flex items-center gap-1.5">
                    <span className={cn("size-2", COLOR_BG[c])} />
                    {COLOR_NAME[c]}
                </li>
            ))}
        </ul>
    );
}

export default function ManaCurve({
    model,
    focus,
    setFocus,
    inline,
}: {
    model: DeckModel;
    focus: Focus | null;
    setFocus: SetFocus;
    /** Lands and Sideboard have a column beside the curve. */
    inline: boolean;
}) {
    return (
        <div
            role="group"
            aria-label="Mana curve"
            className="hidden gap-x-5 md:grid"
            style={curveColumns(model, inline)}
        >
            {inline && (
                <div className="flex flex-col justify-end gap-1 pb-1">
                    {model.mana
                        .filter((m) => m.sources > 0)
                        .map((m) => (
                            <span
                                key={m.color}
                                className="flex items-center gap-1.5 type-secondary whitespace-nowrap text-text-muted"
                            >
                                <ManaSymbol
                                    symbol={m.color}
                                    className="size-4"
                                />
                                {m.sources} sources
                            </span>
                        ))}
                </div>
            )}
            {model.buckets.map((b) => {
                const title = `Mana value ${b.label}`;
                const on = focus?.title === title;
                return (
                    <div key={b.index} className="flex h-44 flex-col">
                        <div className="min-h-0 flex-1 border-b border-border-strong">
                            {b.count > 0 && (
                                <Button
                                    variant="ghost"
                                    size="regular"
                                    aria-label={`${title}: ${b.count} cards`}
                                    aria-pressed={on}
                                    onClick={() =>
                                        setFocus(
                                            on
                                                ? null
                                                : {
                                                      ...focusOf(title, b.rows),
                                                      inPlace: true,
                                                  }
                                        )
                                    }
                                    className={cn(
                                        "h-full w-full items-end rounded-b-none px-[18%] py-0",
                                        on && "bg-accent-soft"
                                    )}
                                >
                                    <ColorBar
                                        rows={b.rows}
                                        count={b.count}
                                        max={model.max}
                                        height={BAR_H}
                                    />
                                </Button>
                            )}
                        </div>
                        <span
                            className={cn(
                                "pt-1.5 text-center text-xs",
                                b.count > 0
                                    ? "font-semibold text-parchment"
                                    : "text-text-disabled"
                            )}
                        >
                            {b.label}
                        </span>
                    </div>
                );
            })}
        </div>
    );
}
