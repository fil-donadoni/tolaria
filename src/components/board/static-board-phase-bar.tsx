import type { Phase } from "@convex/gre/types";
import { phaseLabel } from "~/lib/phase-labels";

/**
 * The read-only board's phase line: the turn, the step the position stands
 * in, and whose turn it is from the seat drawn at the bottom. A live board
 * says this in the controller pod, which a read-only board does not mount —
 * without it a position reads the same in upkeep as in declare blockers.
 */
export default function StaticBoardPhaseBar({
    phase,
    turn,
    ownTurn,
}: {
    phase: Phase;
    /** The game's turn number — what a position's spec states — not the
     *  active seat's own count the live pod shows: a position rebuilt from a
     *  spec carries no per-seat turn history. */
    turn: number;
    /** Whether the seat drawn at the bottom is the active player. */
    ownTurn: boolean;
}) {
    return (
        <div
            data-testid="static-board-phase"
            className="flex shrink-0 flex-wrap items-baseline gap-x-2 border-b border-[var(--hairline)] bg-surface px-3 py-1 text-xs"
        >
            <span className="text-text-muted">Turn {turn}</span>
            <span className="font-semibold text-text">{phaseLabel(phase)}</span>
            <span className="text-text-muted">
                {ownTurn ? "Your turn" : "Opponent's turn"}
            </span>
        </div>
    );
}
