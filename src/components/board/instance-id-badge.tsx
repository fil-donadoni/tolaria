import { Badge } from "@/components/ui/badge";
import { useShowsCardId } from "~/hooks/cardIdBadgeContext";

/**
 * A permanent's instance id, on a read-only review board (issue #11967): the
 * id a Playbook candidate label names it by when a same-named permanent sits
 * beside it ("Ugin's Labyrinth [127]"). Renders only for the ids the board's
 * `CardIdBadgeContext` provides, so it never appears in a game.
 *
 * Placed top-centre, the slot `ManualNoteBadge` uses on a Manual Game board;
 * the review board is a GRE board, where that note never renders. Purely
 * presentational: pointer-events are off.
 */
export default function InstanceIdBadge({ cardId }: { cardId: string }) {
    if (!useShowsCardId(cardId)) return null;
    return (
        <div className="absolute inset-x-1 top-1 z-20 flex justify-center pointer-events-none">
            <Badge
                variant="count"
                data-instance-id-badge={cardId}
                title={`Named [${cardId}] in the candidates`}
            >
                {cardId}
            </Badge>
        </div>
    );
}
