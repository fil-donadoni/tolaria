import type { ReactNode } from "react";
import type { Avatar } from "@convex/lib/avatar";
import PlayerAvatar from "~/components/avatar/player-avatar";
import { seatRingStyle, V4_EYEBROW } from "~/lib/board-chrome-v4";

type SeatMedallionProps = {
    /** The player's name, written under the ring's eyebrow. */
    name: string;
    /** The life total, rendered by the caller (the plaque's animated, maybe
     *  editable total) in the display text step. */
    life: ReactNode;
    /** Which hue the ring is lit in — `seatMedallionRing` in
     *  `~/lib/board-chrome-v4`, from the projected turn state; `null` = dark. */
    ring: "self" | "opponent" | null;
    /** The player's chosen art (issue #11678); `null` = the initial. */
    avatar?: Avatar | null;
    /** The seat's counter pills (issue #11677), rendered by the caller in
     *  their own fixed, non-wrapping row; sits under the name, right of the
     *  ring. */
    counters?: ReactNode;
};

/** The seat medallion (PRD #11670; the owner's variant A of the
 *  prototype, issue #13134): an 88 px portrait inside a ring, the life total
 *  in the display step on a pill that overlaps the ring's lower edge, and to
 *  the right the player's name over the counter pills. The ring lights in the
 *  seat's hue on that seat's turn. With no avatar chosen the player's initial
 *  sits in the ring; a chosen card art (issue #11678) fills it instead.
 *
 *  ONE component for both seats, with a FIXED footprint (`h-28 w-72`): a long
 *  name truncates and a three-digit life fits (with the manual board's −/+
 *  steppers beside it), so nothing around the seat
 *  moves when either changes. It lives on the FULL plaque only: a phone
 *  draws the seat as a ring alone (`phone-seat-ring.tsx`).
 *
 *  The ring is `aria-hidden`: the initial restates the name beside it, so a
 *  screen reader would otherwise read the seat out twice ("J, Jace"). */
export default function SeatMedallion({
    name,
    life,
    ring,
    avatar = null,
    counters = null,
}: SeatMedallionProps) {
    const initial = (name.trim()[0] ?? "?").toUpperCase();
    return (
        <div
            data-seat-medallion
            className="flex h-28 w-72 shrink-0 items-center gap-4"
        >
            <div className="relative shrink-0">
                <span
                    aria-hidden
                    data-seat-medallion-ring={ring ?? "none"}
                    data-arrow-anchor-point
                    className="relative flex size-[88px] shrink-0 items-center justify-center rounded-round border-[3px] bg-surface-elevated type-section-title text-text-muted"
                    style={seatRingStyle(ring)}
                >
                    <PlayerAvatar avatar={avatar} initial={initial} />
                </span>
                <div
                    data-seat-medallion-life
                    className="absolute -bottom-3 left-0 flex h-14 w-[88px] items-center justify-center rounded-round border border-[var(--hairline-strong)] bg-surface px-1 shadow-[var(--shadow-resting)] inset-shadow-bevel"
                >
                    {life}
                </div>
            </div>
            <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
                <span
                    className={`max-w-full truncate ${V4_EYEBROW}`}
                    data-plaque-name
                >
                    {name}
                </span>
                {counters}
            </div>
        </div>
    );
}
