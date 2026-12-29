import FeaturedDeckArt from "~/components/lobby/featured-deck-art";
import { Button } from "~/components/ui/button";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import { formatOracleText } from "~/lib/oracle-text";
import { cn } from "~/lib/utils";

/** One answer of the quick add: the List's row, with the copies the deck
 *  already plays. */
export default function QuickAddOption({
    id,
    row,
    main,
    side,
    active,
    onPoint,
    onPick,
}: {
    id: string;
    row: DeckRow;
    main: number;
    side: number;
    /** Enter adds this one. */
    active: boolean;
    onPoint: () => void;
    onPick: (toSideboard: boolean) => void;
}) {
    const owned = [
        main > 0 && `${main} in deck`,
        side > 0 && `${side} side`,
    ].filter(Boolean);
    return (
        <li id={id} role="option" aria-selected={active}>
            <Button
                variant="ghost"
                tabIndex={-1}
                onPointerMove={onPoint}
                onClick={(e) => onPick(e.shiftKey)}
                className={cn(
                    "relative w-full justify-start gap-3 overflow-hidden rounded-none pointer-coarse:h-11",
                    active && "bg-accent-soft text-parchment"
                )}
            >
                <span
                    aria-hidden
                    className="absolute inset-y-0 right-0 w-2/5 opacity-35 [mask-image:linear-gradient(to_right,transparent,black)]"
                >
                    <FeaturedDeckArt
                        featuredCardId={row.cardId}
                        className="size-full"
                        objectPosition="object-[50%_30%]"
                    />
                </span>
                <span className="relative min-w-0 flex-1 truncate text-left type-body">
                    {row.name}
                </span>
                {owned.length > 0 && (
                    <span className="relative type-secondary text-success-strong tabular-nums">
                        {owned.join(", ")}
                    </span>
                )}
                <span className="relative type-body">
                    {formatOracleText(row.cost)}
                </span>
            </Button>
        </li>
    );
}
