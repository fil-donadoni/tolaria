import type { ReactNode } from "react";
import type { Avatar } from "@convex/lib/avatar";
import PlayerAvatar from "~/components/avatar/player-avatar";
import {
    medallionGlowStyle,
    medallionRingStyle,
    SEAT_HUE,
} from "~/lib/board-chrome-v4";

type SeatMedallionProps = {
    /** The player's name, written to the right of the ring. */
    name: string;
    /** The life total, rendered by the caller (the plaque's animated, maybe
     *  editable total). */
    life: ReactNode;
    /** Which hue the ring is lit in — `seatMedallionRing` in
     *  `~/lib/board-chrome-v4`, from the projected turn state; `null` = dark. */
    ring: "self" | "opponent" | null;
    /** The seat's state shadow — attacked, low life, targetable, priority
     *  (`medallionStateShadow`) — painted round the ring. */
    stateShadow?: string;
    /** The player's chosen art (issue #11678); `null` = the initial. */
    avatar?: Avatar | null;
    /** The seat's counter pills (issue #11677), rendered by the caller;
     *  under the name, right of the ring. */
    counters?: ReactNode;
    /** The Bo3 Game-score pips (issue #13135), beside the name; same height
     *  as the name, so the footprint is the same with and without. */
    pips?: ReactNode;
};

/** The seat medallion, as the owner approved it on the prototype (variant A,
 *  `prototype/board-ground` `?medal=A`; issues #13134, #13159): an 88 px
 *  portrait in a ring, the life total on a small pill hooked over the ring's
 *  lower edge, and to the right the player's name over the counter chips. The
 *  ring and the pill's edge light in the seat's hue on that seat's turn. With
 *  no avatar chosen the player's initial sits in the ring; a chosen card art
 *  (issue #11678) fills it instead.
 *
 *  ONE component for both seats, with a FIXED footprint (`h-24 w-72`: the ring
 *  plus the pill's 8 px overhang): a long name truncates, the chips wrap
 *  beside the ring, and the pill grows over it, so nothing around the seat
 *  moves. The footprint is a contract with `desktop-board-bands.ts`. A phone
 *  draws the seat as a ring alone (`phone-seat-ring.tsx`).
 *
 *  The portrait is `aria-hidden`: the initial restates the name beside it, so
 *  a screen reader would otherwise read the seat out twice ("J, Jace"). */
export default function SeatMedallion({
    name,
    life,
    ring,
    stateShadow,
    avatar = null,
    counters = null,
    pips = null,
}: SeatMedallionProps) {
    const initial = (name.trim()[0] ?? "?").toUpperCase();
    return (
        <div
            data-seat-medallion
            className="flex h-24 w-72 shrink-0 items-start gap-3"
        >
            <div
                className="relative size-[88px] shrink-0 rounded-round"
                style={medallionGlowStyle(ring)}
            >
                <div
                    aria-hidden
                    data-seat-medallion-ring={ring ?? "none"}
                    data-arrow-anchor-point
                    className="size-full rounded-round p-[3px]"
                    style={medallionRingStyle(ring, stateShadow)}
                >
                    <div className="relative flex size-full items-center justify-center overflow-hidden rounded-round border-2 border-surface-base bg-surface-elevated pb-4 type-page-title text-text-muted">
                        <PlayerAvatar avatar={avatar} initial={initial} />
                    </div>
                </div>
                <div
                    data-seat-medallion-life
                    className="absolute -bottom-2 left-1/2 flex h-9 min-w-[52px] -translate-x-1/2 items-center justify-center rounded-round border bg-surface px-3 shadow-resting inset-shadow-bevel transition-colors duration-[var(--motion-light)]"
                    style={{
                        borderColor: ring
                            ? SEAT_HUE[ring]
                            : "var(--hairline-strong)",
                    }}
                >
                    {life}
                </div>
            </div>
            <div className="flex h-[88px] min-w-0 flex-1 flex-col items-start justify-center gap-1.5">
                <span className="flex max-w-full items-center gap-2">
                    <span
                        className="max-w-[170px] truncate type-label font-semibold tracking-[0.14em] text-text [text-shadow:0_1px_3px_rgb(0_0_0/0.9)]"
                        data-plaque-name
                    >
                        {name}
                    </span>
                    {pips}
                </span>
                {counters}
            </div>
        </div>
    );
}
