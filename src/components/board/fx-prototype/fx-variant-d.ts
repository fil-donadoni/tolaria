// PROTOTYPE (throwaway) — grammar D "Owner mix" (verdict 2026-12-02):
//   - damage  = A (in place: flash + number), NO tracer line;
//   - destroy / exile / bounce = A's mark on the card FIRST, then B's travel to
//     the real destination zone, no trail line. The move must always be
//     followable by eye: the card stays opaque and readable until it lands.
import {
    box,
    centre,
    cloneCard,
    COLOR,
    done,
    type FxCtx,
    leave,
    pulse,
    zoneRect,
} from "./fx-dom";
import { damage as damageA } from "./fx-variant-a";

export const NAME = "Owner mix (mark, then travel)";

export const damage = damageA;

function markThenTravel(
    ctx: FxCtx,
    zone: "graveyard" | "exile" | "hand",
    color: string,
    mark: string
) {
    const c = cloneCard(ctx);
    const to = zoneRect(zone, ctx.mine);
    const a = centre(ctx.rect);
    const b = centre(to);
    const dur = ctx.ms(520);
    leave(ctx, dur);
    const endScale =
        zone === "hand" ? 0.9 : Math.min(1, to.width / ctx.rect.width);
    const lift = "translate(0,0) scale(1.06)";
    void done(
        c.animate(
            [
                {
                    transform: "translate(0,0) scale(1)",
                    filter: "none",
                    opacity: 1,
                },
                // the mark: the card says WHAT happened, still in place
                { transform: lift, filter: mark, opacity: 1, offset: 0.26 },
                // the travel: it says WHERE it goes — opaque all the way
                {
                    transform: `translate(${b.x - a.x}px, ${b.y - a.y}px) scale(${endScale})`,
                    filter: mark,
                    opacity: 1,
                    offset: 0.94,
                },
                {
                    transform: `translate(${b.x - a.x}px, ${b.y - a.y}px) scale(${endScale})`,
                    filter: mark,
                    opacity: 0,
                },
            ],
            { duration: dur, easing: "cubic-bezier(0.45, 0, 0.3, 1)" }
        ),
        c
    );
    window.setTimeout(() => {
        if (zone === "hand") {
            const bar = box(
                new DOMRect(b.x - 45, b.y - 6, 90, 12),
                `border-radius:6px;background:${color};opacity:0`
            );
            void done(
                bar.animate([{ opacity: 0.9 }, { opacity: 0 }], {
                    duration: ctx.ms(320),
                }),
                bar
            );
        } else pulse(to, color, ctx.ms(360));
    }, dur * 0.92);
}

export function destroy(ctx: FxCtx) {
    markThenTravel(
        ctx,
        "graveyard",
        COLOR.destroy,
        "grayscale(1) brightness(0.55)"
    );
}

export function exile(ctx: FxCtx) {
    markThenTravel(ctx, "exile", COLOR.exile, "brightness(2.2) saturate(0)");
}

export function bounce(ctx: FxCtx) {
    markThenTravel(
        ctx,
        "hand",
        COLOR.bounce,
        `drop-shadow(0 0 10px ${COLOR.bounce})`
    );
}
