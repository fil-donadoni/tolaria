// PROTOTYPE — throwaway. One distinct card as a text row over its own art.
import FeaturedDeckArt from "~/components/lobby/featured-deck-art";
import { Button } from "~/components/ui/button";
import { formatOracleText } from "~/lib/oracle-text";
import { cn } from "~/lib/utils";
import type { Row } from "./deck-model";
import type { CardReader } from "./use-card-reader";

export default function ListRow({
    row,
    reader,
    dimmed = false,
}: {
    row: Row;
    reader: CardReader;
    dimmed?: boolean;
}) {
    return (
        <li {...reader.hoverProps(row.cardId)}>
            <Button
                variant="ghost"
                size="regular"
                onClick={() => reader.inspect(row.cardId)}
                className={cn(
                    "relative h-9 w-full justify-start gap-3 overflow-hidden px-2 max-md:h-11",
                    reader.current === row.cardId &&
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
        </li>
    );
}
