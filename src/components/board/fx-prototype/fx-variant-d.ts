// PROTOTYPE (throwaway) — grammar D "Owner mix" (verdict 2026-12-02):
//   - damage  = A (in place: flash + number), NO tracer line;
//   - destroy / exile / bounce = A's mark on the card FIRST, then B's travel to
//     the real destination zone, no trail line. The move must always be
//     followable by eye: the card stays opaque and readable until it lands.
// RULE: every zone change is a visible journey of the card to its real
// destination — never a fade in place.
import {
    box,
    centre,
    cloneCard,
    COLOR,
    done,
    flash,
    type FxCtx,
    leave,
    pulse,
    type ZoneKind,
    zoneRect,
} from "./fx-dom";
import { damage as damageA } from "./fx-variant-a";

export const NAME = "Owner mix (mark, then travel)";

export const damage = damageA;

interface MarkOpts {
    /** filter held from the mark to the landing */
    mark: string;
    /** the card's pose at the end of the mark */
    pose: string;
    color: string;
    /** hostile events also flash the card's edge */
    hostile?: boolean;
}

export function markThenTravel(ctx: FxCtx, zone: ZoneKind, o: MarkOpts) {
    const c = cloneCard(ctx);
    const to = zoneRect(zone, ctx.mine);
    const a = centre(ctx.rect);
    const b = centre(to);
    const dur = ctx.ms(520);
    leave(ctx, dur);
    if (o.hostile) flash(ctx.rect, o.color, ctx.ms(220), ctx.rot);
    const endScale =
        zone === "hand" ? 0.9 : Math.min(1, to.width / ctx.rect.width);
    const end = `translate(${b.x - a.x}px, ${b.y - a.y}px) scale(${endScale})`;
    void done(
        c.animate(
            [
                {
                    transform: "translate(0,0) scale(1)",
                    filter: "none",
                    opacity: 1,
                },
                // the mark: the card says WHAT happened, still in place
                { transform: o.pose, filter: o.mark, opacity: 1, offset: 0.26 },
                // the travel: it says WHERE it goes — opaque all the way
                { transform: end, filter: o.mark, opacity: 1, offset: 0.94 },
                { transform: end, filter: o.mark, opacity: 0 },
            ],
            { duration: dur, easing: "cubic-bezier(0.45, 0, 0.3, 1)" }
        ),
        c
    );
    window.setTimeout(() => {
        if (zone === "hand") {
            const bar = box(
                new DOMRect(b.x - 45, b.y - 6, 90, 12),
                `border-radius:6px;background:${o.color};opacity:0`
            );
            void done(
                bar.animate([{ opacity: 0.9 }, { opacity: 0 }], {
                    duration: ctx.ms(320),
                }),
                bar
            );
        } else pulse(to, o.color, ctx.ms(360));
    }, dur * 0.92);
}

const LIFT = "scale(1.06)";

/** The mark of each way of leaving the battlefield — shared with the live
 *  driver (fx-live.ts), which plays it on the REAL zone change. */
export const MARKS = {
    destroy: {
        zone: "graveyard",
        mark: "grayscale(1) brightness(0.55)",
        pose: LIFT,
        color: COLOR.destroy,
        hostile: true,
    },
    sacrifice: {
        zone: "graveyard",
        mark: "saturate(0.35) brightness(0.7)",
        pose: "scale(0.9)",
        color: "var(--color-text-secondary, #9aa0a8)",
    },
    exile: {
        zone: "exile",
        mark: "brightness(2.2) saturate(0)",
        pose: LIFT,
        color: COLOR.exile,
    },
    bounce: {
        zone: "hand",
        mark: `drop-shadow(0 0 10px ${COLOR.bounce})`,
        pose: LIFT,
        color: COLOR.bounce,
    },
    library: {
        zone: "library",
        mark: "brightness(1.5)",
        pose: LIFT,
        color: COLOR.exile,
    },
} as const satisfies Record<string, MarkOpts & { zone: ZoneKind }>;
export type LeaveKind = keyof typeof MARKS;

export function destroy(ctx: FxCtx) {
    markThenTravel(ctx, "graveyard", MARKS.destroy);
}

/** Sacrifice: same journey as destroy, a different mark — nobody hit the
 *  card, its controller gives it up: it presses DOWN and dims, no red. */
export function sacrifice(ctx: FxCtx) {
    markThenTravel(ctx, "graveyard", {
        mark: "saturate(0.35) brightness(0.7)",
        pose: "translate(0,0) scale(0.9)",
        color: "var(--color-text-secondary, #9aa0a8)",
    });
}

export function exile(ctx: FxCtx) {
    markThenTravel(ctx, "exile", {
        mark: "brightness(2.2) saturate(0)",
        pose: LIFT,
        color: COLOR.exile,
    });
}

export function bounce(ctx: FxCtx) {
    markThenTravel(ctx, "hand", {
        mark: `drop-shadow(0 0 10px ${COLOR.bounce})`,
        pose: LIFT,
        color: COLOR.bounce,
    });
}
