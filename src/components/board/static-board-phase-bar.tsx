import type { Phase } from "@convex/gre/types";
import { phaseLabel } from "~/lib/phase-labels";
import { landDropsLabel, type LandDrops } from "~/lib/land-drops";

/**
 * The read-only board's phase line: the turn, the step the position stands
 * in, the active seat's land drops, whose turn it is and whether the seat
 * drawn at the bottom is on the play or on the draw. A live board says the
 * turn in the controller pod, which a read-only board does not mount —
 * without it a position reads the same in upkeep as in declare blockers.
 */
export default function StaticBoardPhaseBar({
    phase,
    turn,
    landDrops,
    ownTurn,
    onThePlay,
}: {
    phase: Phase;
    /** The ACTIVE seat's own turn number — what the live pod shows — never
     *  the engine's global sequence (`readPositionTurn`). */
    turn: number;
    /** The ACTIVE seat's land drops this turn: played and the limit;
     *  `null` hides the count. */
    landDrops: LandDrops | null;
    /** Whether the seat drawn at the bottom is the active player. */
    ownTurn: boolean;
    /** Whether the seat drawn at the bottom is the starting player. */
    onThePlay: boolean;
}) {
    return (
        <div
            data-testid="static-board-phase"
            className="flex shrink-0 flex-wrap items-baseline gap-x-2 border-b border-[var(--hairline)] bg-surface px-3 py-1 text-xs"
        >
            <span className="text-text-muted">Turn {turn}</span>
            <span className="font-semibold text-text">{phaseLabel(phase)}</span>
            {landDrops !== null && (
                <span
                    data-testid="static-board-land-drops"
                    className="text-text-muted"
                >
                    {landDropsLabel(landDrops)}
                </span>
            )}
            <span className="text-text-muted">
                {ownTurn ? "Your turn" : "Opponent's turn"}
            </span>
            <span
                data-testid="static-board-play-draw"
                className="text-text-muted"
            >
                {onThePlay ? "You're on the play" : "You're on the draw"}
            </span>
        </div>
    );
}
