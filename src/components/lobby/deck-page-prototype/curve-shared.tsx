// PROTOTYPE — throwaway. What the three curve alternatives share.
import ManaSymbol from "~/components/cards/mana-symbol";
import { cn } from "~/lib/utils";
import { COLOR_BG, COLOR_NAME, type ColorKey } from "./deck-model";

export interface CurveProps {
    model: import("./deck-model").DeckModel;
    /** The mana value in the spotlight. */
    lit: number | null;
    onPick: (bucket: number) => void;
}

export function CurveHeader({
    model,
    children,
}: {
    model: CurveProps["model"];
    children?: React.ReactNode;
}) {
    return (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <h2 className="type-panel-title text-parchment">Mana curve</h2>
            <span className="type-secondary text-text-muted">
                Average{" "}
                <strong className="text-parchment tabular-nums">
                    {model.average.toFixed(2)}
                </strong>
            </span>
            {children}
        </div>
    );
}

/** A colour as the page names it everywhere: its symbol, or the multicolour
 *  swatch, which has none. */
export function ColorMark({ color }: { color: ColorKey }) {
    return (
        <span className="flex size-4 shrink-0 items-center justify-center">
            {color === "M" ? (
                <span className={cn("size-3 rounded-full", COLOR_BG.M)} />
            ) : (
                <ManaSymbol symbol={color} className="size-4" />
            )}
            <span className="sr-only">{COLOR_NAME[color]}</span>
        </span>
    );
}
