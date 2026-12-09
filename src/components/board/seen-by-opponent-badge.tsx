import { Eye } from "lucide-react";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { Badge } from "@/components/ui/badge";

/** ADR 0026 / PRD #338 (slice 3) — the Arena-style "an opponent knows this
 *  card" eye icon. Rendered per-card, ONLY on the specific cards in the viewer's
 *  own hand that at least one opponent legitimately knows (derived
 *  `seenByOpponent` flag) — never generically on the whole hand. Presentational: it takes
 *  the pointer only for its tooltip, and as a child of the card its clicks
 *  still reach the card's own gestures. */
export default function SeenByOpponentBadge() {
    return (
        <ControlTooltip
            label="An opponent knows this card"
            trigger={
                <Badge
                    variant="icon"
                    data-seen-by-opponent="true"
                    className="absolute top-1 left-1 z-30"
                    aria-label="An opponent knows this card"
                >
                    <Eye className="text-text" />
                </Badge>
            }
        />
    );
}
