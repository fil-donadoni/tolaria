// PROTOTYPE — throwaway. The portrait phone's curve: compact, stuck to the top.
// Piles jumps to the section tapped; List puts its cards in the spotlight.
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import type { DeckModel } from "./deck-model";
import { ColorBar } from "./mana-curve";

export const LANDS = 99;

export default function PhoneCurve({
    model,
    active,
    onPick,
}: {
    model: DeckModel;
    active: number | null;
    onPick: (bucket: number) => void;
}) {
    const tick = (i: number) =>
        cn(
            "w-full border-t border-border-strong pt-1",
            active === i && "border-accent text-parchment"
        );
    return (
        <div className="sticky top-0 z-20 -mx-4 border-b border-border-subtle bg-surface-base px-4 pt-2 md:hidden">
            <div className="grid grid-cols-9 gap-1">
                {model.buckets.map((b) =>
                    b.count === 0 ? (
                        <span
                            key={b.index}
                            className="flex h-28 flex-col justify-end pb-1 text-center text-xs font-semibold text-text-disabled"
                        >
                            <span className="border-t border-border-strong pt-1">
                                {b.label}
                            </span>
                        </span>
                    ) : (
                        <Button
                            key={b.index}
                            variant="ghost"
                            size="regular"
                            aria-label={`Mana value ${b.label}: ${b.count} cards`}
                            onClick={() => onPick(b.index)}
                            className="h-28 flex-col justify-end gap-1 px-0 pb-1"
                        >
                            <ColorBar
                                rows={b.rows}
                                count={b.count}
                                max={model.max}
                                height={58}
                            />
                            <span className={tick(b.index)}>{b.label}</span>
                        </Button>
                    )
                )}
                <Button
                    variant="ghost"
                    size="regular"
                    aria-label={`Lands: ${model.landCount}`}
                    onClick={() => onPick(LANDS)}
                    className="h-28 flex-col justify-end gap-1 px-0 pb-1"
                >
                    <span className="type-body font-semibold">
                        {model.landCount}
                    </span>
                    <span className={tick(LANDS)}>Land</span>
                </Button>
            </div>
        </div>
    );
}
