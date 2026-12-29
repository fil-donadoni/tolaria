// PROTOTYPE — throwaway. Curve 2, "One block per card": every block is a card,
// so a column is counted, not estimated. Beside it, the colours as a table
// that ends on the chart's own last line.
import { Button } from "~/components/ui/button";
import { Panel } from "~/components/ui/panel";
import { cn } from "~/lib/utils";
import { COLOR_BG, COLOR_NAME, total } from "./deck-model";
import { ColorMark, CurveHeader, type CurveProps } from "./curve-shared";

export default function CurveBlocks({
    model,
    lit,
    onPick,
    height = 140,
}: CurveProps & { height?: number }) {
    const step = Math.min(10, height / model.max);
    return (
        <Panel
            density="comfortable"
            role="group"
            aria-label="Mana curve"
            className="grid gap-x-12 gap-y-6 md:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]"
        >
            <div className="flex flex-col justify-between gap-4">
                <CurveHeader model={model} />
                <div className="relative grid grid-cols-8">
                    <span
                        aria-hidden
                        className="absolute inset-x-0 bottom-7 border-b border-border-strong"
                    />
                    {model.buckets.map((b) => (
                        <div
                            key={b.index}
                            className={cn(
                                "flex min-w-0 flex-col justify-end transition-opacity",
                                lit !== null && lit !== b.index && "opacity-35"
                            )}
                        >
                            {b.count === 0 ? (
                                <span className="flex h-7 items-center justify-center text-xs text-text-disabled">
                                    {b.label}
                                </span>
                            ) : (
                                <Button
                                    variant="ghost"
                                    size="regular"
                                    aria-label={`Mana value ${b.label}: ${b.count} cards`}
                                    aria-pressed={lit === b.index}
                                    onClick={() => onPick(b.index)}
                                    className="h-auto w-full flex-col justify-end gap-0 px-0 py-0"
                                >
                                    <span className="mb-1 type-secondary font-semibold text-parchment tabular-nums">
                                        {b.count}
                                    </span>
                                    <span className="mb-0.5 flex w-6 flex-col-reverse">
                                        {model.colors.flatMap((c) =>
                                            Array.from(
                                                {
                                                    length: c.perBucket[
                                                        b.index
                                                    ],
                                                },
                                                (_, i) => (
                                                    <span
                                                        key={`${c.key}${i}`}
                                                        className={
                                                            COLOR_BG[c.key]
                                                        }
                                                        style={{
                                                            height: step - 2,
                                                            marginTop: 2,
                                                        }}
                                                    />
                                                )
                                            )
                                        )}
                                    </span>
                                    <span className="flex h-7 items-center text-xs font-semibold text-parchment">
                                        {b.label}
                                    </span>
                                </Button>
                            )}
                        </div>
                    ))}
                </div>
            </div>
            <table className="w-full self-end type-secondary tabular-nums">
                <thead>
                    <tr className="h-7 text-text-muted">
                        <th className="text-left font-normal">Colour</th>
                        <th className="text-right font-normal">Cards</th>
                        <th className="text-right font-normal">Symbols</th>
                        <th className="text-right font-normal">Sources</th>
                    </tr>
                </thead>
                <tbody>
                    {model.colors.map((c) => (
                        <tr
                            key={c.key}
                            className="h-8 border-t border-border-subtle"
                        >
                            <td>
                                <span className="flex items-center gap-2 text-text">
                                    <ColorMark color={c.key} />
                                    <span aria-hidden>{COLOR_NAME[c.key]}</span>
                                </span>
                            </td>
                            <td className="text-right text-parchment">
                                {total(c.rows)}
                            </td>
                            <td className="text-right text-parchment">
                                {c.pips ?? "–"}
                            </td>
                            <td className="text-right text-parchment">
                                {c.sources ?? "–"}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </Panel>
    );
}
