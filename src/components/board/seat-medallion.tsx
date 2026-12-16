import type { ReactNode } from "react";
import { V4_EYEBROW } from "~/lib/board-chrome-v4";

/** The ring's lit hue, by seat — the seat-coloured signal tokens (ADR 0103
 *  §3: the signal hues carry meaning; here, "it is this seat's turn"). */
const RING_HUE = {
    self: "var(--color-signal-self)",
    opponent: "var(--color-signal-opponent)",
} as const;

/** The one top-lit edge (`--inset-shadow-bevel`, issue #11671). Spelled in
 *  the inline shadow rather than as the `inset-shadow-bevel` class: an inline
 *  `box-shadow` replaces the class's whole value. */
const BEVEL = "var(--inset-shadow-bevel)";

/** The ring's border + glow for one lit state. Dark: the strong hairline and
 *  no glow. Lit: the seat's hue and a soft halo in it. Both move on the
 *  `--motion-light` token (a light coming on or going off), which collapses to
 *  1ms under reduced motion. */
function ringStyle(ring: "self" | "opponent" | null) {
    const transition =
        "border-color var(--motion-light) var(--motion-ease-standard), box-shadow var(--motion-light) var(--motion-ease-standard)";
    if (!ring) {
        return {
            borderColor: "var(--hairline-strong)",
            boxShadow: `${BEVEL}, var(--shadow-resting)`,
            transition,
        };
    }
    const hue = RING_HUE[ring];
    return {
        borderColor: hue,
        boxShadow: `${BEVEL}, var(--shadow-resting), 0 0 14px 1px color-mix(in oklab, ${hue} 45%, transparent)`,
        transition,
    };
}

type SeatMedallionProps = {
    /** The player's name, written under the ring's eyebrow. */
    name: string;
    /** The life total, rendered by the caller (the plaque's animated, maybe
     *  editable total) in the display text step. */
    life: ReactNode;
    /** Which hue the ring is lit in — `seatMedallionRing` in
     *  `~/lib/board-chrome-v4`, from the projected turn state; `null` = dark. */
    ring: "self" | "opponent" | null;
};

/** The seat medallion (PRD #11670, issue #11676): a round portrait inside a
 *  ring, the player's name over their life total in the display step. The
 *  ring lights in the seat's hue on that seat's turn. No avatar can be chosen
 *  yet (issue #11678), so the player's initial sits in the ring.
 *
 *  ONE component for both seats, with a FIXED footprint (`h-16 w-52`): a long
 *  name truncates and a three-digit life fits (with the manual board's −/+
 *  steppers beside it), so nothing around the plaque
 *  moves when either changes. It lives on the FULL plaque only — the compact
 *  plaque (portrait, landscape-compact) is 24px tall by contract
 *  (`PORTRAIT_NAMEPLATE_MAX_H`, `portrait-board-bands.ts`).
 *
 *  The ring is `aria-hidden`: the initial restates the name beside it, so a
 *  screen reader would otherwise read the seat out twice ("J, Jace"). */
export default function SeatMedallion({
    name,
    life,
    ring,
}: SeatMedallionProps) {
    const initial = (name.trim()[0] ?? "?").toUpperCase();
    return (
        <div
            data-seat-medallion
            className="flex h-16 w-52 shrink-0 items-center gap-3"
        >
            <span
                aria-hidden
                data-seat-medallion-ring={ring ?? "none"}
                className="flex size-14 shrink-0 items-center justify-center rounded-round border-2 bg-surface-elevated type-section-title text-text-muted"
                style={ringStyle(ring)}
            >
                {initial}
            </span>
            <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                <span
                    className={`max-w-full truncate ${V4_EYEBROW}`}
                    data-plaque-name
                >
                    {name}
                </span>
                {life}
            </div>
        </div>
    );
}
