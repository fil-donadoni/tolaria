import { useDeckCardEdit } from "~/components/lobby/deck-builder/deck-editor-prototype/deck-card-edit";
import FeaturedDeckArt from "~/components/lobby/featured-deck-art";
import { Button } from "~/components/ui/button";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import { formatOracleText } from "~/lib/oracle-text";
import { cn } from "~/lib/utils";

/** One card of the deck as a line of text over its own art. */
export default function DeckListRow({
    row,
    reader,
    dimmed = false,
}: {
    row: DeckRow;
    reader: DeckCardReader;
    /** Out of the spotlight. */
    dimmed?: boolean;
}) {
    const edit = useDeckCardEdit(row, "row");
    return (
        <li className="group/edit relative">
            <Button
                {...reader.cardProps(row)}
                {...edit?.drag}
                variant="ghost"
                size="regular"
                aria-label={`${row.count} ${row.name}${edit?.illegal ? ", not legal" : ""}`}
                data-dimmed={dimmed || undefined}
                className={cn(
                    "relative h-9 w-full justify-start gap-3 overflow-hidden px-2 max-md:h-11",
                    reader.current?.cardId === row.cardId &&
                        "bg-accent-soft text-parchment",
                    dimmed && "opacity-25"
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
                {edit?.illegal && (
                    <span
                        aria-hidden
                        data-illegal
                        className="pointer-events-none absolute inset-0 rounded-[inherit] border-2 border-danger bg-danger/40"
                    />
                )}
                <span className="relative w-5 text-right text-text-muted tabular-nums">
                    {row.count}
                </span>
                <span className="relative min-w-0 flex-1 truncate text-left type-body text-text">
                    {row.name}
                </span>
                <span className="relative type-body">
                    {formatOracleText(row.cost)}
                </span>
            </Button>
            {edit?.controls}
        </li>
    );
}
