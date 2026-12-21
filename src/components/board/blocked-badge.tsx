import type { CardInstance } from "~/types/game";
import { useGameContext } from "~/hooks/useGameContext";
import { blockedWithoutBlockerLabel } from "~/lib/blocked-status";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { Badge } from "@/components/ui/badge";

/** CR 509.1h — "blocked" marker on an attacker that stays blocked after every
 *  creature blocking it left combat (issue #13826). Such an attacker has no
 *  blocker to draw an arrow from, so without the marker it reads as unblocked.
 *  An attacker with a live blocker gets none: its arrow already says it.
 *
 *  Sits top-centre: in a GRE game that slot is free (the manual note, its
 *  other tenant, exists only in a Manual Game); top-left is summoning
 *  sickness, top-right the combat index, bottom-centre the exert marker an
 *  attacker may also carry. Presentational: it takes the pointer only for its
 *  tooltip, and as a child of the card its clicks still reach the card's own
 *  gestures. */
export default function BlockedBadge({ card }: { card: CardInstance }) {
    const ctx = useGameContext();
    const label = blockedWithoutBlockerLabel(
        card.id,
        ctx?.combat,
        ctx?.allPlayers ?? []
    );
    if (!label) return null;
    return (
        <div className="absolute inset-x-1 top-1 z-20 flex justify-center pointer-events-none">
            <ControlTooltip
                label={label}
                trigger={
                    <Badge
                        data-blocked
                        aria-label={label}
                        className="pointer-events-auto"
                    >
                        Blocked
                    </Badge>
                }
            />
        </div>
    );
}
