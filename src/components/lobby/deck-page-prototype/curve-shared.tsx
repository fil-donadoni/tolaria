// PROTOTYPE — throwaway. What the curve alternatives share: the colour mark
// and the columns, which stand on one unbroken line.
import type { ReactNode } from "react";
import ManaSymbol from "~/components/cards/mana-symbol";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import {
    COLOR_BG,
    COLOR_NAME,
    type ColorKey,
    type DeckModel,
} from "./deck-model";

export interface CurveProps {
    model: DeckModel;
    /** The mana value in the spotlight. */
    lit: number | null;
    onPick: (bucket: number) => void;
    /** Tallest column, px. */
    height: number;
}
export type Bucket = DeckModel["buckets"][number];

/** A colour as the page names it everywhere: its symbol, or the multicolour
 *  disc, which has none. */
export function ColorMark({
    color,
    size = 16,
}: {
    color: ColorKey;
    size?: number;
}) {
    return color === "M" ? (
        <span
            className={cn("block shrink-0 rounded-full", COLOR_BG.M)}
            style={{ width: size, height: size }}
        >
            <span className="sr-only">{COLOR_NAME.M}</span>
        </span>
    ) : (
        <span
            className="block shrink-0 [&>img]:block [&>img]:size-full"
            style={{ width: size, height: size }}
        >
            <ManaSymbol symbol={color} />
        </span>
    );
}

export function CurveColumns({
    model,
    lit,
    onPick,
    className,
    children,
}: Omit<CurveProps, "height"> & {
    /** The plot's own surface, behind the columns. */
    className?: string;
    children: (bucket: Bucket) => ReactNode;
}) {
    return (
        <div
            role="group"
            aria-label="Mana curve"
            className="relative grid grid-cols-8"
        >
            <span
                aria-hidden
                className={cn(
                    "absolute inset-x-0 top-0 bottom-8 border-b border-border-strong",
                    className
                )}
            />
            {model.buckets.map((b) =>
                b.count === 0 ? (
                    <span
                        key={b.index}
                        className="relative flex h-8 items-center justify-center self-end type-secondary text-text-disabled"
                    >
                        {b.label}
                    </span>
                ) : (
                    <Button
                        key={b.index}
                        variant="ghost"
                        size="regular"
                        aria-label={`Mana value ${b.label}: ${b.count} cards`}
                        aria-pressed={lit === b.index}
                        onClick={() => onPick(b.index)}
                        className={cn(
                            "relative h-full w-full flex-col justify-end gap-0 px-0 pt-2 pb-0 transition-opacity",
                            lit !== null && lit !== b.index && "opacity-35"
                        )}
                    >
                        <span className="mb-1.5 type-body leading-none font-semibold text-parchment tabular-nums">
                            {b.count}
                        </span>
                        {children(b)}
                        <span className="flex h-8 items-center type-secondary font-semibold text-parchment">
                            {b.label}
                        </span>
                    </Button>
                )
            )}
        </div>
    );
}
