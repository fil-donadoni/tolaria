import { CURVE_LABELS } from "~/lib/deckStats";
import { Button } from "~/components/ui/button";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { cn } from "~/lib/utils";

/** One mana value of the curve: its count, its bar, its label. An empty one
 *  keeps only the label. A button when the chart can be picked from. */
export default function DeckStatsCurveColumn({
    index,
    count,
    max,
    lit,
    onPick,
}: {
    index: number;
    count: number;
    max: number;
    lit: number | null;
    onPick?: (bucket: number) => void;
}) {
    const label = CURVE_LABELS[index];
    const hint = `Mana value ${label}: ${count} card${count === 1 ? "" : "s"}`;
    if (count === 0)
        return (
            <span className="relative flex h-6 items-center justify-center self-end type-secondary text-text-disabled">
                {label}
            </span>
        );
    const column = (
        <>
            <span className="flex h-5 items-start type-secondary leading-none font-semibold text-parchment tabular-nums">
                {count}
            </span>
            <span className="flex h-(--curve-h) items-end">
                <span
                    className="w-7 rounded-t-sm bg-accent/40"
                    style={{
                        height: `calc(${count} / ${max} * var(--curve-h))`,
                    }}
                />
            </span>
            <span className="flex h-6 items-center type-secondary font-semibold text-parchment">
                {label}
            </span>
        </>
    );
    if (!onPick)
        return (
            <ControlTooltip
                label={hint}
                trigger={
                    <div className="relative flex h-full flex-col items-center justify-end">
                        {column}
                    </div>
                }
            />
        );
    return (
        <Button
            variant="ghost"
            size="regular"
            aria-label={hint}
            aria-pressed={lit === index}
            onClick={() => onPick(index)}
            className={cn(
                "relative h-full w-full flex-col justify-end gap-0 p-0 transition-opacity",
                lit !== null && lit !== index && "opacity-35"
            )}
        >
            {column}
        </Button>
    );
}
