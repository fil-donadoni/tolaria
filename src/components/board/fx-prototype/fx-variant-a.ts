// PROTOTYPE (throwaway) — grammar A "Mark": everything happens IN PLACE, on
// the card. Quietest. The destination zone only answers with a pulse.
import {
    cloneCard,
    COLOR,
    done,
    flash,
    type FxCtx,
    leave,
    numberAt,
    pulse,
    zoneRect,
} from "./fx-dom";

export const NAME = "Mark (in place, zone answers)";

export function damage(ctx: FxCtx) {
    flash(ctx.rect, COLOR.damage, ctx.ms(380), ctx.rot);
    const n = numberAt(ctx.rect, ctx.amount ?? "−3", COLOR.damage);
    void done(
        n.animate(
            [
                { opacity: 0, transform: "translateY(6px) scale(0.9)" },
                {
                    opacity: 1,
                    transform: "translateY(0) scale(1)",
                    offset: 0.18,
                },
                {
                    opacity: 1,
                    transform: "translateY(-14px) scale(1)",
                    offset: 0.7,
                },
                { opacity: 0, transform: "translateY(-26px) scale(1)" },
            ],
            { duration: ctx.ms(650), easing: "ease-out" }
        ),
        n
    );
}

export function destroy(ctx: FxCtx) {
    const c = cloneCard(ctx);
    leave(ctx, ctx.ms(420));
    void done(
        c.animate(
            [
                { filter: "none", opacity: 1, transform: "translateY(0)" },
                {
                    filter: "grayscale(1) brightness(0.55)",
                    opacity: 1,
                    transform: "translateY(2px)",
                    offset: 0.45,
                },
                {
                    filter: "grayscale(1) brightness(0.3)",
                    opacity: 0,
                    transform: "translateY(16px)",
                },
            ],
            { duration: ctx.ms(420), easing: "ease-in" }
        ),
        c
    );
    window.setTimeout(
        () =>
            pulse(zoneRect("graveyard", ctx.mine), COLOR.destroy, ctx.ms(360)),
        ctx.ms(300)
    );
}

export function exile(ctx: FxCtx) {
    const c = cloneCard(ctx);
    leave(ctx, ctx.ms(420));
    void done(
        c.animate(
            [
                { filter: "brightness(1)", opacity: 1, transform: "scale(1)" },
                {
                    filter: "brightness(2.6) saturate(0)",
                    opacity: 1,
                    transform: "scale(1.04)",
                    offset: 0.5,
                },
                {
                    filter: "brightness(4) saturate(0) blur(3px)",
                    opacity: 0,
                    transform: "scale(1.1)",
                },
            ],
            { duration: ctx.ms(420), easing: "ease-out" }
        ),
        c
    );
    window.setTimeout(
        () => pulse(zoneRect("exile", ctx.mine), COLOR.exile, ctx.ms(360)),
        ctx.ms(300)
    );
}

export function bounce(ctx: FxCtx) {
    const c = cloneCard(ctx);
    leave(ctx, ctx.ms(400));
    const dir = ctx.mine ? 1 : -1;
    void done(
        c.animate(
            [
                {
                    opacity: 1,
                    transform: "translateY(0) scale(1)",
                    filter: "none",
                },
                {
                    opacity: 1,
                    transform: `translateY(${-8 * dir}px) scale(1.07)`,
                    filter: `drop-shadow(0 0 10px ${COLOR.bounce})`,
                    offset: 0.4,
                },
                {
                    opacity: 0,
                    transform: `translateY(${46 * dir}px) scale(1.02)`,
                    filter: `drop-shadow(0 0 10px ${COLOR.bounce})`,
                },
            ],
            { duration: ctx.ms(400), easing: "ease-in" }
        ),
        c
    );
}
