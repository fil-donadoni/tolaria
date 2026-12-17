import {
    playerHasRestriction,
    playerRestrictionIsGameLong,
} from "@convex/gre/playerRestrictions";
import { useGameContext } from "~/hooks/useGameContext";
import { Badge } from "@/components/ui/badge";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { SEAT_COUNTER_CHIP } from "~/lib/board-chrome-v4";
import { lifeGainLockSentence } from "~/lib/seat-counter-rows";

/** "Can't gain life" badge shown beside the life total in
 *  {@link PlayerNameplate} — CR 119.7 / 611.2a: the player is under a
 *  game-long life-gain lock (Screaming Nemesis, Stigma Lasher) or a "this
 *  turn" one (CR 514.2 — Skullcrack), a player-scoped effect no permanent
 *  carries, so nothing on the battlefield would otherwise tell anyone it is
 *  there. The tooltip names the boundary that ends it. Reads `playerRestrictions` from the
 *  shared {@link useGameContext} (never prop-drilled GameState) through the
 *  engine's own reader, and renders nothing for an unlocked player. The glyph
 *  is a crossed-out heart on the one seat-counter chip
 *  (`SEAT_COUNTER_CHIP`). */
type PlayerLifeGainLockProps = {
    playerId: string;
    /** Portrait compact nameplate — mirrors {@link PlayerPoisonCounters}'s
     *  `compact`: inline in the life row, no own `mt-0.5`. */
    compact?: boolean;
};

export default function PlayerLifeGainLock({
    playerId,
    compact = false,
}: PlayerLifeGainLockProps) {
    const { playerRestrictions } = useGameContext();
    if (!playerHasRestriction({ playerRestrictions }, playerId, "cantGainLife"))
        return null;
    const gameLong = playerRestrictionIsGameLong(
        { playerRestrictions },
        playerId,
        "cantGainLife"
    );

    return (
        <ControlTooltip
            label={lifeGainLockSentence(gameLong)}
            trigger={
                <Badge
                    variant="count"
                    className={`${compact ? "" : "mt-0.5"} ${SEAT_COUNTER_CHIP}`}
                    aria-label="Can't gain life"
                    data-testid={`life-gain-lock-${playerId}`}
                >
                    <svg
                        viewBox="0 0 16 16"
                        width="11"
                        height="11"
                        role="img"
                        aria-hidden="true"
                        fill="none"
                    >
                        {/* Heart outline (life). */}
                        <path
                            d="M8 13.5 2.6 8.3a3.2 3.2 0 0 1 4.6-4.5L8 4.6l.8-.8a3.2 3.2 0 0 1 4.6 4.5Z"
                            fill="currentColor"
                            opacity="0.22"
                            stroke="currentColor"
                            strokeWidth="1.2"
                            strokeLinejoin="round"
                        />
                        {/* The strike-through: no gain. */}
                        <path
                            d="M2.5 13.5 13.5 2.5"
                            stroke="currentColor"
                            strokeWidth="1.4"
                            strokeLinecap="round"
                        />
                    </svg>
                </Badge>
            }
        />
    );
}
