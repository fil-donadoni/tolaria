// PROTOTYPE (throwaway) — grammar B "Path": everything TRAVELS. Damage comes
// from its source along a tracer; a card that leaves flies to the real zone it
// goes to, and the colour of the trail says which one.
import {
    box,
    centre,
    cloneCard,
    COLOR,
    done,
    flash,
    type FxCtx,
    leave,
    numberAt,
    pulse,
    tracer,
    zoneRect,
} from "./fx-dom";

export const NAME = "Path (source → target, card → zone)";

export function damage(ctx: FxCtx) {
    void tracer(ctx.source, ctx.rect, COLOR.damage, ctx.ms(140)).then(() => {
        flash(ctx.rect, COLOR.damage, ctx.ms(300));
        const n = numberAt(ctx.rect, "−3", COLOR.damage);
        void done(
            n.animate(
                [
                    { opacity: 0, transform: "scale(1.5)" },
                    { opacity: 1, transform: "scale(1)", offset: 0.2 },
                    { opacity: 1, transform: "scale(1)", offset: 0.75 },
                    { opacity: 0, transform: "scale(1)" },
                ],
                { duration: ctx.ms(560), easing: "ease-out" }
            ),
            n
        );
    });
}

function flyTo(
    ctx: FxCtx,
    zone: "graveyard" | "exile" | "hand",
    color: string,
    filterEnd: string
) {
    const c = cloneCard(ctx);
    const to = zoneRect(zone, ctx.mine);
    const a = centre(ctx.rect);
    const b = centre(to);
    const dur = ctx.ms(420);
    leave(ctx, dur);
    // the trail: a fading streak from where the card was to where it goes
    void tracer(ctx.rect, to, color, dur * 0.7);
    const endScale =
        zone === "hand" ? 0.8 : Math.min(1, to.width / ctx.rect.width);
    void done(
        c.animate(
            [
                {
                    transform: "translate(0,0) scale(1)",
                    filter: "none",
                    opacity: 1,
                },
                {
                    transform: "translate(0,0) scale(1.06)",
                    filter: `drop-shadow(0 0 10px ${color})`,
                    opacity: 1,
                    offset: 0.18,
                },
                {
                    transform: `translate(${b.x - a.x}px, ${b.y - a.y}px) scale(${endScale})`,
                    filter: filterEnd,
                    opacity: 0.25,
                },
            ],
            { duration: dur, easing: "cubic-bezier(0.5, 0, 0.75, 0.6)" }
        ),
        c
    );
    window.setTimeout(() => {
        const spot =
            zone === "hand" ? new DOMRect(b.x - 45, b.y - 6, 90, 12) : to;
        if (zone === "hand") {
            const bar = box(
                spot,
                `border-radius:6px;background:${color};opacity:0`
            );
            void done(
                bar.animate([{ opacity: 0.9 }, { opacity: 0 }], {
                    duration: ctx.ms(320),
                }),
                bar
            );
        } else pulse(spot, color, ctx.ms(360));
    }, dur * 0.92);
}

export function destroy(ctx: FxCtx) {
    flyTo(ctx, "graveyard", COLOR.destroy, "grayscale(1) brightness(0.45)");
}

export function exile(ctx: FxCtx) {
    flyTo(ctx, "exile", COLOR.exile, "brightness(2.4) saturate(0)");
}

export function bounce(ctx: FxCtx) {
    flyTo(ctx, "hand", COLOR.bounce, `drop-shadow(0 0 10px ${COLOR.bounce})`);
}
