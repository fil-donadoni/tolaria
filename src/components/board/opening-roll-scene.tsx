// surface-form: dialog
import { useEffect, useRef, type ReactNode } from "react";
import { SECOND_DIE_DELAY_MS } from "~/hooks/useOpeningRoll";
import { useViewportMode } from "~/hooks/useViewportMode";
import type { OpeningRoll } from "~/lib/opening-roll";
import { cn } from "~/lib/utils";
import OpeningRollSeat from "./opening-roll-seat";

type Seat = { id: string; name: string };

/** Who starts, as its own scene (CR 103.1; issue #11681): each seat rolls a
 *  d20, the higher chooses. It only shows a decision the server has made. A
 *  click anywhere ends the throw; once the dice are down the result and the
 *  caller's `children` (the choice, the wait) appear in a row whose height is
 *  kept from the start, so nothing moves under the pointer. The keyboard focus
 *  starts on the scene and passes to the first action when it appears. */
export default function OpeningRollScene({
    me,
    opponent,
    chooserId,
    roll,
    landed,
    result,
    onSkip,
    focusElsewhere = false,
    children,
}: {
    /** The viewer's seat, drawn last; the other seat first. */
    me: Seat;
    opponent: Seat;
    chooserId: string;
    roll: OpeningRoll;
    landed: boolean;
    /** The sentence that states the result. */
    result: string;
    onSkip: () => void;
    /** A choice opened over the scene takes the keyboard focus itself. */
    focusElsewhere?: boolean;
    children?: ReactNode;
}) {
    const compact = useViewportMode() === "landscape-compact";
    const scene = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (landed && focusElsewhere) return;
        const action = landed && scene.current?.querySelector("button");
        (action || scene.current)?.focus();
    }, [landed, focusElsewhere]);
    const seats = [
        { ...opponent, seat: "opponent", delayMs: SECOND_DIE_DELAY_MS },
        { ...me, seat: "self", delayMs: 0 },
    ] as const;
    return (
        <div
            ref={scene}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Who goes first"
            onClick={landed ? undefined : onSkip}
            className="fixed inset-0 z-chip overflow-y-auto overflow-x-hidden bg-background outline-none!"
        >
            <div
                className={cn(
                    "flex min-h-full flex-col items-center justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))]",
                    compact ? "gap-2" : "gap-6"
                )}
            >
                <p className="type-section-title text-text">Who goes first</p>
                <div className="flex items-start justify-center gap-3 sm:gap-24">
                    {seats.map((s) => (
                        <OpeningRollSeat
                            key={s.id}
                            seatId={s.id}
                            name={s.name}
                            seat={s.seat}
                            value={roll.of(s.id)}
                            landed={landed}
                            won={s.id === chooserId}
                            delayMs={s.delayMs}
                            compact={compact}
                        />
                    ))}
                </div>
                <div
                    className={cn(
                        "flex flex-col items-center gap-3 text-center",
                        compact ? "min-h-20" : "min-h-32 sm:min-h-24"
                    )}
                >
                    <p role="status" className="type-section-title text-text">
                        {landed ? result : ""}
                    </p>
                    {landed && children}
                </div>
            </div>
        </div>
    );
}
