// PROTOTYPE — throwaway. Curve 3, "One row per colour": each colour has its
// own small curve on its own line, and its cards and sources end that line.
import { Button } from "~/components/ui/button";
import { Panel } from "~/components/ui/panel";
import { cn } from "~/lib/utils";
import { COLOR_BG, COLOR_NAME, total } from "./deck-model";
import { ColorMark, CurveHeader, type CurveProps } from "./curve-shared";

const BAR_H = 28;

export default function CurveRows({ model, lit, onPick }: CurveProps) {
    const max = Math.max(1, ...model.colors.flatMap((c) => c.perBucket));
    const last = model.colors.length + 2;
    const dim = (i: number) => lit !== null && lit !== i && "opacity-35";
    return (
        <Panel
            density="comfortable"
            role="group"
            aria-label="Mana curve"
            className="flex flex-col gap-3"
        >
            <CurveHeader model={model} />
            <div className="grid grid-cols-[1.75rem_repeat(8,minmax(0,1fr))_3.5rem] type-secondary tabular-nums md:grid-cols-[8rem_repeat(8,minmax(0,1fr))_5rem_5rem]">
                {model.buckets.map((b) => (
                    <span
                        key={b.index}
                        className={cn(
                            "flex h-7 items-center justify-center text-xs",
                            b.count > 0
                                ? "font-semibold text-parchment"
                                : "text-text-disabled",
                            dim(b.index)
                        )}
                        style={{ gridRow: 1, gridColumn: b.index + 2 }}
                    >
                        {b.label}
                    </span>
                ))}
                <span className="col-start-10 row-start-1 hidden h-7 items-center justify-end text-text-muted md:flex">
                    Cards
                </span>
                <span className="col-start-10 row-start-1 flex h-7 items-center justify-end text-text-muted md:col-start-11">
                    Sources
                </span>
                {model.colors.map((c, r) => (
                    <div key={c.key} className="contents">
                        <span
                            aria-hidden
                            className="self-end border-b border-border-strong"
                            style={{ gridRow: r + 2, gridColumn: "1 / -1" }}
                        />
                        <span
                            className="flex h-13 items-end gap-2 pb-1.5 text-text"
                            style={{ gridRow: r + 2, gridColumn: 1 }}
                        >
                            <ColorMark color={c.key} />
                            <span aria-hidden className="max-md:hidden">
                                {COLOR_NAME[c.key]}
                            </span>
                        </span>
                        {c.perBucket.map(
                            (n, i) =>
                                n > 0 && (
                                    <span
                                        key={i}
                                        className={cn(
                                            "flex flex-col items-center justify-end transition-opacity",
                                            dim(i)
                                        )}
                                        style={{
                                            gridRow: r + 2,
                                            gridColumn: i + 2,
                                        }}
                                    >
                                        <span className="mb-0.5 text-xs text-text">
                                            {n}
                                        </span>
                                        <span
                                            className={cn(
                                                "w-4 rounded-t-sm md:w-6",
                                                COLOR_BG[c.key]
                                            )}
                                            style={{
                                                height: (n / max) * BAR_H,
                                            }}
                                        />
                                    </span>
                                )
                        )}
                        <span
                            className="hidden items-end justify-end pb-1.5 text-parchment md:flex"
                            style={{ gridRow: r + 2, gridColumn: 10 }}
                        >
                            {total(c.rows)}
                        </span>
                        <span
                            className="col-start-10 flex items-end justify-end pb-1.5 text-parchment md:col-start-11"
                            style={{ gridRow: r + 2 }}
                        >
                            {c.sources ?? "–"}
                        </span>
                    </div>
                ))}
                <span
                    className="flex h-8 items-center text-text-muted"
                    style={{ gridRow: last, gridColumn: 1 }}
                >
                    All
                </span>
                {model.buckets.map((b) => (
                    <span
                        key={b.index}
                        className={cn(
                            "flex h-8 items-center justify-center font-semibold text-parchment",
                            dim(b.index)
                        )}
                        style={{ gridRow: last, gridColumn: b.index + 2 }}
                    >
                        {b.count || ""}
                    </span>
                ))}
                <span
                    className="hidden h-8 items-center justify-end font-semibold text-parchment md:flex"
                    style={{ gridRow: last, gridColumn: 10 }}
                >
                    {model.spellCount}
                </span>
                {model.buckets.map(
                    (b) =>
                        b.count > 0 && (
                            <Button
                                key={b.index}
                                variant="ghost"
                                size="regular"
                                aria-label={`Mana value ${b.label}: ${b.count} cards`}
                                aria-pressed={lit === b.index}
                                onClick={() => onPick(b.index)}
                                className="h-full w-full px-0"
                                style={{
                                    gridRow: `1 / ${last + 1}`,
                                    gridColumn: b.index + 2,
                                }}
                            />
                        )
                )}
            </div>
        </Panel>
    );
}
