import { CAST_OUTSIDE_HAND_LOCK_SENTENCE } from "~/lib/seat-counter-rows";
import {
    playerHasRestriction,
    playerRestrictionIsGameLong,
} from "@convex/gre/playerRestrictions";
import type { PlayerRestrictionKind } from "@convex/gre/state/declarations";
import { useGameContext } from "~/hooks/useGameContext";
import { Badge } from "@/components/ui/badge";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { SEAT_COUNTER_CHIP } from "~/lib/board-chrome-v4";

/** "Can't cast spells" badge shown beside the life total in
 *  {@link PlayerNameplate} — CR 702.50b: the player resolved an epic spell, a
 *  game-long lock no permanent carries, so nothing on the battlefield would
 *  otherwise tell anyone it is there. Renders nothing for an unlocked player. */
type PlayerCastLockProps = {
    playerId: string;
    /** Inline in a row whose `gap` supplies the spacing: no own `mt-0.5`. */
    compact?: boolean;
};

export default function PlayerCastLock({
    playerId,
    compact = false,
}: PlayerCastLockProps) {
    const { playerRestrictions } = useGameContext();
    const holds = (kind: PlayerRestrictionKind) =>
        playerHasRestriction({ playerRestrictions }, playerId, kind);
    const locked = holds("cantCastSpells");
    // CR 601.3 — the narrower lock: spells from hand stay castable.
    if (!locked && !holds("cantCastOutsideHand")) return null;
    // CR 611.2a / CR 514.2 — the tooltip states how long the lock lasts.
    const gameLong = playerRestrictionIsGameLong(
        { playerRestrictions },
        playerId,
        "cantCastSpells"
    );

    return (
        <ControlTooltip
            label={
                !locked
                    ? CAST_OUTSIDE_HAND_LOCK_SENTENCE
                    : gameLong
                      ? "Can't cast spells for the rest of the game"
                      : "Can't cast spells this turn"
            }
            trigger={
                <Badge
                    variant="count"
                    className={`${compact ? "" : "mt-0.5"} ${SEAT_COUNTER_CHIP}`}
                    aria-label={
                        locked
                            ? "Can't cast spells"
                            : "Can only cast spells from hand"
                    }
                    data-testid={`cast-lock-${playerId}`}
                >
                    <svg
                        viewBox="0 0 16 16"
                        width="11"
                        height="11"
                        role="img"
                        aria-hidden="true"
                        fill="none"
                    >
                        {/* Card outline (a spell). */}
                        <rect
                            x="3.5"
                            y="2"
                            width="9"
                            height="12"
                            rx="1.2"
                            fill="currentColor"
                            opacity="0.22"
                            stroke="currentColor"
                            strokeWidth="1.2"
                        />
                        {/* The strike-through: no cast. */}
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
