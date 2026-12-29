// PROTOTYPE — throwaway. Curve 1, "Slim columns": thin bars standing on one
// unbroken line, each centred over the pile it counts. The sources ride the
// colour legend, on the title's own line.
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { COLOR_BG, COLOR_NAME } from "./deck-model";
import { ColorMark, CurveHeader, type CurveProps } from "./curve-shared";

export default function CurveSlim({
    model,
    lit,
    onPick,
    columns,
    first = 1,
    height = 120,
}: CurveProps & {
    /** The piles' own column template; omitted, eight equal columns. */
    columns?: React.CSSProperties;
    /** Grid column of mana value 0. */
    first?: number;
    height?: number;
}) {
    return (
        <div role="group" aria-label="Mana curve" className="max-md:contents">
            <CurveHeader model={model}>
                <ul className="flex flex-wrap gap-x-5 gap-y-1 type-secondary text-text-muted md:ml-auto">
                    {model.colors.map((c) => (
                        <li key={c.key} className="flex items-center gap-1.5">
                            <ColorMark color={c.key} />
                            {c.sources === null
                                ? COLOR_NAME[c.key]
                                : `${c.sources} sources`}
                        </li>
                    ))}
                </ul>
            </CurveHeader>
            <div
                className="grid grid-cols-8 max-md:sticky max-md:top-0 max-md:z-20 max-md:-mx-4 max-md:bg-surface-base max-md:px-4 max-md:pt-1 md:mt-3 md:gap-x-5"
                style={columns}
            >
                <span
                    aria-hidden
                    className="mb-7 self-end border-b border-border-strong"
                    style={{ gridRow: 1, gridColumn: `${first} / span 8` }}
                />
                {model.buckets.map((b) => (
                    <div
                        key={b.index}
                        className={cn(
                            "flex min-w-0 flex-col justify-end transition-opacity",
                            lit !== null && lit !== b.index && "opacity-35"
                        )}
                        style={{ gridRow: 1, gridColumn: first + b.index }}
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
                                <span
                                    className="flex w-5 flex-col-reverse gap-px overflow-hidden rounded-t-sm md:w-7"
                                    style={{
                                        height: (b.count / model.max) * height,
                                    }}
                                >
                                    {model.colors.map(
                                        (c) =>
                                            c.perBucket[b.index] > 0 && (
                                                <span
                                                    key={c.key}
                                                    className={COLOR_BG[c.key]}
                                                    style={{
                                                        flex: c.perBucket[
                                                            b.index
                                                        ],
                                                    }}
                                                />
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
    );
}
