import { ChevronsDown } from "lucide-react";
import type { CardInstance } from "~/types/game";
import { useGameContext } from "~/hooks/useGameContext";
import { exertStatus } from "~/lib/exert-status";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { Badge } from "@/components/ui/badge";

/** CR 701.43a — persistent "this permanent will not untap" marker.
 *
 *  Two states, one icon: a REVOCABLE exert chosen for the declaration being
 *  made (`combat.exertedIds`, dashed muted border) and a locked-in cost (the
 *  permanent's own `skipNextUntap` flag, solid red ring — which also carries
 *  non-exert causes). Reads projected state, never the card name or art.
 *
 *  Sits bottom-centre: top-left is summoning sickness / prepared, top-centre
 *  the manual note, top-right the combat index, centre the counters,
 *  bottom-left the noted-mana / class / token stack and bottom-right the P/T
 *  stack. Presentational: it takes
 *  the pointer only for its tooltip, and as a child of the card its clicks
 *  still reach the card's own gestures. */
export default function ExertBadge({ card }: { card: CardInstance }) {
    const ctx = useGameContext();
    const status = exertStatus(card, ctx?.combat);
    if (!status) return null;
    const pending = status === "pending";

    return (
        <ControlTooltip
            label={
                pending
                    ? "Exert chosen — won't untap next untap step (revocable until you confirm attackers)"
                    : "Won't untap during its controller's next untap step"
            }
            trigger={
                <Badge
                    variant="icon"
                    tone={pending ? "neutral" : "danger"}
                    data-exert={status}
                    className={`absolute bottom-1 left-1/2 -translate-x-1/2 z-20 ${
                        pending ? "border-dashed border-text-muted" : ""
                    }`}
                    aria-label={pending ? "Exert pending" : "Exerted"}
                >
                    <ChevronsDown
                        className={
                            pending ? "text-text-muted" : "text-danger-strong"
                        }
                    />
                </Badge>
            }
        />
    );
}
