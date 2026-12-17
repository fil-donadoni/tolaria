// surface-form: dialog
import { useEffect, useState, type ReactNode } from "react";
import type { Player } from "~/types/game";
import type { PlayerInteraction } from "~/hooks/usePlayerInteraction";
import { useGameContext } from "~/hooks/useGameContext";
import { Sheet, SheetContent } from "~/components/ui/sheet";
import { V4_EYEBROW } from "~/lib/board-chrome-v4";
import { seatMatchScoreSentence } from "~/lib/seat-match-score";
import { seatCounterRows, type SeatCounterKind } from "~/lib/seat-counter-rows";
import SeatMatchPips from "./seat-match-pips";
import PlayerPoisonCounters from "./player-poison-counters";
import PlayerSpeed from "./player-speed";
import PlayerEnergyCounters from "./player-energy-counters";
import PlayerExperienceCounters from "./player-experience-counters";
import PlayerLifeGainLock from "./player-life-gain-lock";
import PlayerCastLock from "./player-cast-lock";
import PlayerMatchClock from "./player-match-clock";

const TICK_MS = 1000;

type SeatCountersSheetProps = {
    player: Player;
    /** The seat's interaction — a Manual Board's life stepper and seat verbs
     *  ride here on a phone, where the plaque that carried them is gone. */
    interaction: PlayerInteraction;
    /** Landscape: a panel beside the left rail; portrait: a bottom sheet. */
    landscape: boolean;
    onClose: () => void;
};

/** The badge a counter row leads with: the same badge the desktop plaque
 *  shows, so the two read as one thing. */
function counterBadge(kind: SeatCounterKind, player: Player): ReactNode {
    switch (kind) {
        case "poison":
            return <PlayerPoisonCounters count={player.poisonCounters} />;
        case "speed":
            return <PlayerSpeed speed={player.speed} />;
        case "energy":
            return <PlayerEnergyCounters count={player.energyCounters} />;
        case "experience":
            return (
                <PlayerExperienceCounters count={player.experienceCounters} />
            );
        case "lifeGainLock":
            return <PlayerLifeGainLock playerId={player.id} />;
        case "castLock":
            return <PlayerCastLock playerId={player.id} />;
        case "matchClock":
            return <PlayerMatchClock playerId={player.id} />;
    }
}

/** A phone's answer to the desktop counter tooltip (issue #13112): a phone has
 *  no hover, so a tap on the seat's ring opens this sheet — one 48px row per
 *  live counter, its badge and the sentence the desktop tooltip says
 *  ({@link seatCounterRows}). Portrait: the shared bottom sheet. Landscape: a
 *  side panel docked beside the 4rem seat rail, so the rings stay visible. */
export default function SeatCountersSheet({
    player,
    interaction,
    landscape,
    onClose,
}: SeatCountersSheetProps) {
    const { playerRestrictions, matchClock, matchScore } = useGameContext();
    const clockRunning = matchClock?.runningPlayerId === player.id;
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!clockRunning) return;
        const id = setInterval(() => setNow(Date.now()), TICK_MS);
        return () => clearInterval(id);
    }, [clockRunning]);

    const rows = seatCounterRows(
        player,
        { playerRestrictions, matchClock },
        now
    );
    const onLifeStep = interaction.onLifeStep;
    const menuActions = interaction.menuActions ?? [];
    const rowClass =
        "flex min-h-12 items-center gap-3 border-b border-[var(--hairline)] last:border-b-0";
    const actionClass = `${rowClass} w-full text-left text-sm text-text`;

    return (
        <Sheet open onOpenChange={(next) => !next && onClose()}>
            <SheetContent
                side={landscape ? "left" : "bottom"}
                title={landscape ? undefined : "Counters"}
                aria-label="Counters"
                data-seat-counters-sheet={player.id}
                className={
                    landscape
                        ? "gap-0 overflow-y-auto border-[var(--hairline)] bg-surface data-[side=left]:left-16 data-[side=left]:w-[min(26rem,60vw)]"
                        : undefined
                }
            >
                <section className="px-4 pb-3">
                    {landscape && (
                        <p className={`flex h-11 items-center ${V4_EYEBROW}`}>
                            Counters
                        </p>
                    )}
                    <div className="flex items-baseline gap-2 border-b border-[var(--hairline)] pb-1.5">
                        <span className="truncate text-sm font-semibold text-text">
                            {player.name}
                        </span>
                        <span className="ml-auto text-sm tabular-nums text-text-muted">
                            life {player.life}
                        </span>
                    </div>
                    {matchScore && (
                        <div className={rowClass} data-seat-match-score>
                            <span className="flex w-20 shrink-0 justify-center">
                                <SeatMatchPips playerId={player.id} />
                            </span>
                            <span className="text-sm leading-snug text-text-muted">
                                {seatMatchScoreSentence(matchScore, player.id)}
                            </span>
                        </div>
                    )}
                    {onLifeStep && (
                        <div className={rowClass} data-seat-life-steps>
                            <button
                                type="button"
                                aria-label="Lose 1 life"
                                className="flex size-11 items-center justify-center rounded-md text-lg text-text-muted"
                                onClick={() => onLifeStep(-1)}
                            >
                                −
                            </button>
                            <span className="text-sm text-text-muted">
                                Life
                            </span>
                            <button
                                type="button"
                                aria-label="Gain 1 life"
                                className="flex size-11 items-center justify-center rounded-md text-lg text-text-muted"
                                onClick={() => onLifeStep(1)}
                            >
                                +
                            </button>
                        </div>
                    )}
                    {rows.map((row) => (
                        <div
                            key={row.kind}
                            data-seat-counter-row={row.kind}
                            className={rowClass}
                        >
                            <span className="flex w-20 shrink-0 justify-center">
                                {counterBadge(row.kind, player)}
                            </span>
                            <span className="text-sm leading-snug text-text-muted">
                                {row.sentence}
                            </span>
                        </div>
                    ))}
                    {rows.length === 0 && (
                        <p className="flex min-h-12 items-center text-sm text-text-muted">
                            No counters
                        </p>
                    )}
                    {menuActions.map((action) => (
                        <button
                            key={action.key}
                            type="button"
                            className={actionClass}
                            onClick={() => {
                                action.onSelect();
                                onClose();
                            }}
                        >
                            {action.label}
                        </button>
                    ))}
                </section>
            </SheetContent>
        </Sheet>
    );
}
