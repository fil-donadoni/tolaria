import type { CardInstance } from "~/types/game";
import { isYourRingBearer } from "@convex/cards/theRing";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { Badge } from "@/components/ui/badge";

/** CR 701.54 — "this creature is its controller's RING-BEARER" marker.
 *
 *  Ring-bearer is a designation (CR 701.54b), never a counter, so
 *  `CounterBadges` cannot show it; The Ring emblem's abilities name it ("your
 *  Ring-bearer is legendary and can't be blocked by creatures with greater
 *  power"), so both players need to see which creature holds it.
 *
 *  Reads the projected `ringBearerOf`, through the engine's own
 *  `isYourRingBearer` (CR 701.54e): the designation counts only under the
 *  control of the player whose Ring-bearer it is.
 *
 *  Sits above the `SaddledBadge` corner, which a Ring-bearer Mount can wear
 *  too. Presentational: it takes the pointer only for its tooltip. */
export default function RingBearerBadge({ card }: { card: CardInstance }) {
    if (!isYourRingBearer(card, card.controllerId)) return null;

    return (
        <ControlTooltip
            label="Ring-bearer: legendary, and can't be blocked by creatures with greater power"
            trigger={
                <Badge
                    variant="count"
                    data-ring-bearer="true"
                    className="absolute bottom-7 left-1 z-20"
                    aria-label="Ring-bearer"
                >
                    Ring-bearer
                </Badge>
            }
        />
    );
}
