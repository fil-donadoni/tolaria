import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import type { Phase } from "@convex/gre/types";
import { Button } from "~/components/ui/button";
import { phaseLabel } from "~/lib/phase-labels";
import { SHOW_PHASE_STOP_COUNT } from "~/lib/phase-stop-count";

/** The pod's middle line (issue #11645): whose turn it is, the step the game
 *  is in — pressing it opens the stop panel — and the service buttons. */
export default function ControllerPodPhaseLine({
    phase,
    turn,
    isMyTurn,
    expanded,
    onToggle,
    services,
    stopCount,
}: {
    phase: Phase;
    turn: number;
    isMyTurn: boolean;
    expanded: boolean;
    onToggle: () => void;
    services: ReactNode;
    /** Active stops (issue #11654); shown only while `SHOW_PHASE_STOP_COUNT`. */
    stopCount: number;
}) {
    return (
        <div className="flex h-13 shrink-0 items-center gap-1 px-1.5">
            <Button
                type="button"
                variant="ghost"
                size="large"
                onClick={onToggle}
                aria-expanded={expanded}
                aria-label="Toggle phase list"
                className="min-w-0 flex-1 justify-start px-1.5 py-1 text-left"
            >
                <span className="flex min-w-0 flex-1 flex-col">
                    <span
                        data-controller-turn-strip
                        className={`truncate type-label ${
                            isMyTurn
                                ? "text-signal-self-strong"
                                : "text-signal-opponent-strong"
                        }`}
                    >
                        T{turn} · {isMyTurn ? "Your turn" : "Opponent's turn"}
                    </span>
                    <span className="truncate type-body font-semibold text-text">
                        {phaseLabel(phase)}
                        {SHOW_PHASE_STOP_COUNT && (
                            <span
                                data-stop-count={stopCount}
                                title="Steps where you always get priority"
                                className="ml-1.5 type-label font-normal text-text-muted"
                            >
                                {stopCount} {stopCount === 1 ? "stop" : "stops"}
                            </span>
                        )}
                    </span>
                </span>
                <ChevronRight
                    className={`size-4 transition-transform ${
                        expanded ? "rotate-90" : ""
                    }`}
                    aria-hidden
                />
            </Button>
            <div
                data-controller-pod-controls
                className="flex shrink-0 items-center gap-0.5"
            >
                {services}
            </div>
        </div>
    );
}
