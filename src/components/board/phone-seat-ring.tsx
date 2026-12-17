import { useState } from "react";
import type { Player } from "~/types/game";
import type { PlayerInteraction } from "~/hooks/usePlayerInteraction";
import { useArrowNodeHover } from "~/hooks/useArrowNodeHover";
import { useGameContext } from "~/hooks/useGameContext";
import { useSeatAvatar } from "~/hooks/useSeatAvatar";
import PlayerAvatar from "~/components/avatar/player-avatar";
import {
    plaqueShadow,
    plaqueState,
    seatRingStyle,
} from "~/lib/board-chrome-v4";
import { seatMatchScoreSentence } from "~/lib/seat-match-score";
import { seatCounterRows } from "~/lib/seat-counter-rows";
import AnimatedLifeTotal from "./animated-life-total";
import SeatMatchPips from "./seat-match-pips";
import SeatCountersSheet from "./seat-counters-sheet";

type PhoneSeatRingProps = {
    player: Player;
    interaction: PlayerInteraction;
    /** Which hue the ring is lit in (`seatMedallionRing`); `null` = dark. */
    ring: "self" | "opponent" | null;
    /** `inside`: the life total sits in the ring (portrait). `below`: the
     *  player's initial sits in the ring and the life total in a pill hooked
     *  under it (landscape). */
    lifeAt: "inside" | "below";
    /** CR 506.2 — this seat is the defending player (`isUnderAttack`). */
    underAttack?: boolean;
    /** Sizing from the host: the bar's life tab makes the ring fill its cell. */
    className?: string;
};

/** The seat medallion on a phone (PRD #11670, issue #13112): ONE button, at
 *  least 44px both ways, drawing the seat's ring — lit in the seat's hue on
 *  that seat's turn — with the life total inside it or in a pill under it.
 *
 *  It is the seat's player surface: it carries `data-arrow-anchor-player`
 *  (the target arrows land on it) and the hover seed, and a tap TARGETS the
 *  seat while it is a legal target or a damage-target candidate — the same
 *  `handleClick` the desktop plaque dispatches. Any other tap opens the
 *  counters sheet: a phone has no hover, so the badge count on the ring says
 *  there is something to read and the sheet says what each counter is. */
export default function PhoneSeatRing({
    player,
    interaction,
    ring,
    lifeAt,
    underAttack = false,
    className = "",
}: PhoneSeatRingProps) {
    const { playerRestrictions, matchClock, matchScore } = useGameContext();
    const [sheetOpen, setSheetOpen] = useState(false);
    const nodeHover = useArrowNodeHover(player.id);
    const avatar = useSeatAvatar(player.id);
    // How many counters are live never depends on the clock's time, so the
    // badge reads the rows at a fixed instant (the sheet ticks its own).
    const counters = seatCounterRows(
        player,
        { playerRestrictions, matchClock },
        0
    ).length;
    const {
        hasPriority,
        isTargetable,
        isDamageTargetPickable,
        isDivideTarget,
        isPlayerPicked,
    } = interaction;
    const targets = (isTargetable && !isDivideTarget) || isDamageTargetPickable;
    const state = plaqueState({ hasPriority, underAttack, life: player.life });
    const outer = plaqueShadow(
        state,
        isTargetable,
        isDamageTargetPickable,
        isPlayerPicked
    );
    const initial = (player.name.trim()[0] ?? "?").toUpperCase();
    const label = `${player.name}: life ${player.life}${
        counters > 0 ? `, ${counters} counter${counters === 1 ? "" : "s"}` : ""
    }${matchScore ? `, ${seatMatchScoreSentence(matchScore, player.id)}` : ""}`;
    const life = (
        <AnimatedLifeTotal key={player.id} life={player.life} compact />
    );

    return (
        <>
            <button
                type="button"
                data-seat-ring={player.id}
                data-seat-ring-life={lifeAt}
                data-arrow-anchor-player={player.id}
                data-plaque-state={state ?? undefined}
                {...nodeHover}
                aria-label={label}
                onClick={() =>
                    targets ? interaction.handleClick() : setSheetOpen(true)
                }
                className={`relative flex min-h-11 min-w-11 flex-col items-center justify-center ${className}`}
            >
                <span
                    data-seat-medallion-ring={ring ?? "none"}
                    data-arrow-anchor-point
                    className={`relative flex size-11 shrink-0 items-center justify-center rounded-round border-2 bg-surface-elevated ${
                        lifeAt === "inside"
                            ? "text-text"
                            : "type-section-title text-text-muted"
                    }`}
                    style={seatRingStyle(ring, outer)}
                >
                    {/* The chosen art (issue #11678); the life total sits over
                     *  it on a scrim in portrait. No art → the initial. */}
                    {lifeAt === "below" ? (
                        <PlayerAvatar avatar={avatar} initial={initial} />
                    ) : (
                        avatar && (
                            <PlayerAvatar
                                avatar={avatar}
                                initial={initial}
                                scrim
                            />
                        )
                    )}
                    {lifeAt === "inside" && (
                        <span className="relative">{life}</span>
                    )}
                    <SeatMatchPips
                        playerId={player.id}
                        className="absolute -top-2 left-0 rounded-full bg-surface px-1 py-0.5"
                    />
                    {counters > 0 && (
                        <span
                            data-seat-ring-count
                            aria-hidden
                            className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full border border-[var(--hairline-strong)] bg-surface px-1 text-[10px] font-bold leading-none text-text"
                        >
                            {counters}
                        </span>
                    )}
                </span>
                {lifeAt === "below" && (
                    <span
                        data-seat-ring-pill
                        className="relative z-10 -mt-2 flex h-6 min-w-10 items-center justify-center rounded-full border border-[var(--hairline-strong)] bg-surface px-2"
                    >
                        {life}
                    </span>
                )}
            </button>
            {sheetOpen && (
                <SeatCountersSheet
                    player={player}
                    interaction={interaction}
                    landscape={lifeAt === "below"}
                    onClose={() => setSheetOpen(false)}
                />
            )}
        </>
    );
}
