import { Button } from "~/components/ui/button";
import { formatOdds } from "~/lib/deck-page/drawOdds";
import { cn } from "~/lib/utils";

/** One line of the odds table: a kind of card, its copies, its chance. */
export default function DeckOddsLine({
    title,
    copies,
    odds,
    pressed,
    onPick,
}: {
    title: string;
    copies: number;
    /** 0 to 1. */
    odds: number;
    pressed: boolean;
    onPick: () => void;
}) {
    return (
        <li>
            <Button
                variant="ghost"
                size="regular"
                aria-pressed={pressed}
                onClick={onPick}
                className={cn(
                    "w-full justify-start gap-3 tabular-nums",
                    pressed && "bg-accent-soft text-parchment"
                )}
            >
                <span className="min-w-0 flex-1 truncate text-left type-body text-text">
                    {title}
                </span>
                <span className="w-8 text-right type-body text-text-muted">
                    {copies}
                </span>
                <span className="flex w-28 items-center gap-2 sm:w-60">
                    <span className="h-2.5 flex-1 bg-surface-elevated">
                        <span
                            className="block h-full rounded-r-sm bg-secondary-accent"
                            style={{ width: `${odds * 100}%` }}
                        />
                    </span>
                    <span className="w-10 text-right type-body text-parchment">
                        {formatOdds(odds)}
                    </span>
                </span>
            </Button>
        </li>
    );
}
