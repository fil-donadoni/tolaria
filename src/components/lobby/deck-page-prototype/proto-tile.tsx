// PROTOTYPE — throwaway. One distinct card: the shared CardTile, a copies
// badge, hover preview and click-to-read.
import CardTile from "~/components/cards/card-tile";
import { Badge } from "~/components/ui/badge";
import { cn } from "~/lib/utils";
import type { Row } from "./deck-model";
import type { CardReader } from "./use-card-reader";

export default function ProtoTile({
    row,
    reader,
    dimmed = false,
    badgeAt = "corner",
}: {
    row: Row;
    reader: CardReader;
    dimmed?: boolean;
    /** `strip`: on the art slice that stays visible in an overlapped pile. */
    badgeAt?: "corner" | "strip";
}) {
    return (
        <div
            {...reader.hoverProps(row.cardId)}
            className={cn(
                "relative transition-opacity duration-(--motion-fast)",
                dimmed && "opacity-25"
            )}
        >
            <CardTile
                cardId={row.cardId}
                fallback={{ name: row.name }}
                size="medium"
                context="preview"
                fill
                selected={reader.hovered === row.cardId}
                ariaLabel={`${row.count} ${row.name}`}
                onClick={() => reader.inspect(row.cardId)}
            />
            {row.count > 1 && (
                <Badge
                    variant="count"
                    className={cn(
                        "pointer-events-none absolute z-10",
                        badgeAt === "strip"
                            ? "top-5 right-1.5"
                            : "right-1.5 bottom-1.5"
                    )}
                >
                    ×{row.count}
                </Badge>
            )}
        </div>
    );
}
