import { ControlTooltip } from "~/components/ui/control-tooltip";
import { ScrollText } from "lucide-react";
import type { CardInstance } from "~/types/game";
import { isCreature } from "~/lib/card-utils";
import { Badge } from "@/components/ui/badge";

/** CR 722.3a — persistent "this permanent is PREPARED" marker.
 *
 *  Prepared is "a designation that acts as a marker which rules and effects
 *  can identify", and it is what makes the permanent's prepare spell castable:
 *  while it holds, its controller has a copy of that spell in exile they may
 *  cast (CR 722.3c). Casting it removes the marker, so the board must show
 *  which permanents still have one before a player spends it, or before an
 *  opponent removes the permanent to take the copy away.
 *
 *  Reads the projected `prepared` flag, never the definition: a preparation
 *  card that is not prepared (it already cast its copy) shows nothing.
 *
 *  Sits top-left, the summoning-sickness corner — a creature that enters
 *  prepared is very often sick too, so the badge steps BELOW that one when it
 *  is live (the same predicate `SummoningSicknessBadge` renders on).
 *
 *  Presentational: it takes
 *  the pointer only for its tooltip, and as a child of the card its clicks
 *  still reach the card's own gestures. */
export default function PreparedBadge({ card }: { card: CardInstance }) {
    if (card.prepared !== true) return null;
    const sick =
        card.isSummoningSick === true &&
        isCreature(card) &&
        !card.staticAbilities?.includes("haste");

    return (
        <ControlTooltip
            label="Prepared — you may cast a copy of its prepare spell from exile"
            trigger={
                <Badge
                    variant="icon"
                    data-prepared="true"
                    className={`absolute ${sick ? "top-8" : "top-1"} left-1 z-20`}
                    aria-label="Prepared"
                >
                    <ScrollText className="text-secondary-accent-strong" />
                </Badge>
            }
        />
    );
}
