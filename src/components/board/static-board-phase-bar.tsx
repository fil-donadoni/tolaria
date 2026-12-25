import { Fragment } from "react";
import type { Phase } from "@convex/gre/types";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { phaseLabel } from "~/lib/phase-labels";
import { landDropsLabel, type LandDrops } from "~/lib/land-drops";

/**
 * The read-only board's header, five facts in the owner's order (issue
 * #13801): whose turn it is, the step the position stands in, the turn's
 * number, whether the seat drawn at the bottom is on the play or on the draw,
 * and the active seat's land drops. A live board says the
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
    const facts = [
        <span
            key="turn-owner"
            className={cn(
                "font-semibold",
                ownTurn ? "text-signal-self" : "text-signal-opponent"
            )}
        >
            {ownTurn ? "Your turn" : "Their turn"}
        </span>,
        <span key="phase" className="font-semibold">
            {phaseLabel(phase)}
        </span>,
        <span key="turn">Turn {turn}</span>,
        <span key="play-draw" data-testid="static-board-play-draw">
            {onThePlay ? "You're on the play" : "You're on the draw"}
        </span>,
        ...(landDrops === null
            ? []
            : [
                  <span key="land-drops" data-testid="static-board-land-drops">
                      {landDropsLabel(landDrops)}
                  </span>,
              ]),
    ];
    return (
        <div
            data-testid="static-board-phase"
            className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--hairline)] bg-surface px-3 py-2 type-body text-text"
        >
            {facts.map((fact, i) => (
                <Fragment key={fact.key}>
                    {i > 0 && (
                        <Separator
                            orientation="vertical"
                            className="h-4 self-center"
                        />
                    )}
                    {fact}
                </Fragment>
            ))}
        </div>
    );
}
