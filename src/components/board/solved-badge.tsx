import type { CardInstance } from "~/types/game";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { Badge } from "@/components/ui/badge";

/** CR 720.3b — "this Case is SOLVED" marker.
 *
 *  Solved is a designation, never a counter, so `CounterBadges` cannot show
 *  it, and it is what turns the Case's "Solved" ability on (CR 702.169): both
 *  players need to see it. Reads the projected `solved` flag; an unsolved Case
 *  shows nothing.
 *
 *  Sits in `SaddledBadge`'s corner. They cannot collide: a Case is an
 *  enchantment and a Mount a creature. */
export default function SolvedBadge({ card }: { card: CardInstance }) {
    if (card.solved !== true) return null;

    return (
        <ControlTooltip
            label="Solved until it leaves the battlefield"
            trigger={
                <Badge
                    variant="count"
                    data-solved="true"
                    className="absolute bottom-1 left-1 z-20"
                    aria-label="Solved"
                >
                    Solved
                </Badge>
            }
        />
    );
}
