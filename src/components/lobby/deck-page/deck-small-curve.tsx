import ColorMark from "~/components/cards/color-mark";
import { Button } from "~/components/ui/button";
import { CURVE_LABELS } from "~/lib/deckStats";
import { cn } from "~/lib/utils";
import type { DeckColorKey } from "~/lib/deck-page/deckPageTypes";

/** The tallest bar, px, and the room its count needs above it. */
const BAR_H = 64;
const COUNT_H = 22;

/** One of the small curves: a type's or a colour's share of the deck's. */
export default function DeckSmallCurve({
    title,
    color,
    fill,
    copies,
    bars,
    max,
    pressed,
    onPick,
}: {
    title: string;
    /** Marks a colour's curve with its symbol. */
    color?: DeckColorKey;
    /** The bars' background class. */
    fill: string;
    copies: number;
    /** One count per curve bucket. */
    bars: readonly number[];
    /** The tallest bar of ALL the small curves: one scale for every one. */
    max: number;
    pressed: boolean;
    onPick: () => void;
}) {
    return (
        <Button
            variant="ghost"
            size="regular"
            aria-pressed={pressed}
            aria-label={`${title}: ${copies} cards`}
            onClick={onPick}
            className={cn(
                "h-auto w-full flex-col items-stretch justify-start gap-2 border-border-subtle p-3",
                pressed && "border-border-strong"
            )}
        >
            <span className="flex items-center gap-1.5 type-body text-text">
                {color && color !== "M" ? (
                    <ColorMark color={color} />
                ) : (
                    <span className={cn("size-2.5", fill)} />
                )}
                {title}
                <span className="ml-auto text-text-muted tabular-nums">
                    {copies}
                </span>
            </span>
            <span
                className="grid grid-cols-8 items-end gap-1 border-b border-border-strong"
                style={{ height: BAR_H + COUNT_H }}
            >
                {bars.map((n, i) => (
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
                            className={cn("w-full rounded-t-sm", fill)}
                            style={{ height: (n / max) * BAR_H }}
                        />
                    </span>
                ))}
            </span>
            <span className="grid grid-cols-8 gap-1 type-secondary font-normal text-text-muted">
                {CURVE_LABELS.map((label) => (
                    <span key={label}>{label}</span>
                ))}
            </span>
        </Button>
    );
}
