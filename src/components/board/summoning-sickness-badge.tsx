import { Hourglass } from "lucide-react";
import type { CardInstance } from "~/types/game";
import { isCreature } from "~/lib/card-utils";
import { ControlTooltip } from "~/components/ui/control-tooltip";

/** CR 302.6 — persistent "this creature is summoning sick" marker.
 *
 *  Summoning sickness used to be legible only during DECLARE_ATTACKERS, where
 *  the attacker-selection pass dims ineligible creatures. Outside combat the
 *  board gave no signal at all, so a player could not tell a freshly-resolved
 *  creature from one that had been there a turn (it matters all turn: {T}/{Q}
 *  activated abilities are locked too, CR 302.1). This badge is the persistent
 *  turn-long signal.
 *
 *  CR 702.10b — haste lifts the restriction entirely, so a hasty creature is
 *  NOT marked even while `isSummoningSick` is still true. Reads
 *  `staticAbilities` directly so `grantAbility`-granted haste counts, mirroring
 *  `isTapLockedBySummoningSickness` and the attacker check in `combat.ts`.
 *
 *  Presentational: it takes
 *  the pointer only for its tooltip, and as a child of the card its clicks
 *  still reach the card's own gestures. */
export default function SummoningSicknessBadge({
    card,
}: {
    card: CardInstance;
}) {
    if (!card.isSummoningSick || !isCreature(card)) return null;
    if (card.staticAbilities?.includes("haste")) return null;

    return (
        <ControlTooltip
            label="Summoning sick — can't attack or use tap abilities this turn"
            trigger={
                <div
                    data-summoning-sick="true"
                    className="absolute top-1 left-1 z-20 rounded-full bg-black/70 p-1 ring-1 ring-white/30 drop-shadow-[0_0_2px_rgba(0,0,0,0.9)]"
                    aria-label="Summoning sick"
                >
                    <Hourglass className="w-3 h-3 text-text-muted" />
                </div>
            }
        />
    );
}
