// PROTOTYPE (throwaway) — grammar C "Impact": each event has its own SHAPE,
// in place and loud. Hit = shake + stamp, destroy = the card is cut in two,
// exile = it collapses into a line of light, bounce = it flips and shoots off.
import {
    box,
    cloneCard,
    COLOR,
    done,
    type FxCtx,
    leave,
    numberAt,
} from "./fx-dom";

export const NAME = "Impact (one shape per event)";

export function damage(ctx: FxCtx) {
    void ctx.card.animate(
        { translate: ["0 0", "-6px 0", "5px 0", "-4px 0", "3px 0", "0 0"] },
        { duration: ctx.ms(260), easing: "linear" }
    );
    const ring = box(
        ctx.rect,
        `border-radius:50%;box-shadow:0 0 0 3px ${COLOR.damage};opacity:0`
    );
    void done(
        ring.animate(
            [
                { opacity: 0.9, transform: "scale(0.35)" },
                { opacity: 0, transform: "scale(1.5)" },
            ],
            { duration: ctx.ms(380), easing: "ease-out" }
        ),
        ring
    );
    const n = numberAt(ctx.rect, "−3", COLOR.damage);
    n.style.fontSize = "46px";
    void done(
        n.animate(
            [
                { opacity: 0, transform: "scale(2.1) rotate(-6deg)" },
                {
                    opacity: 1,
                    transform: "scale(1) rotate(-6deg)",
                    offset: 0.14,
                },
                // hit-stop: the stamp holds still
                {
                    opacity: 1,
                    transform: "scale(1) rotate(-6deg)",
                    offset: 0.72,
                },
                { opacity: 0, transform: "scale(0.9) rotate(-6deg)" },
            ],
            { duration: ctx.ms(620), easing: "ease-out" }
        ),
        n
    );
}

export function destroy(ctx: FxCtx) {
    const dur = ctx.ms(440);
    leave(ctx, dur);
    const halves: [string, string, number][] = [
        ["polygon(0 0, 100% 0, 100% 38%, 0 62%)", "-10px, -6px", -5],
        ["polygon(0 62%, 100% 38%, 100% 100%, 0 100%)", "10px, 26px", 6],
    ];
    for (const [clip, shift, rot] of halves) {
        const c = cloneCard(ctx);
        c.style.clipPath = clip;
        void done(
            c.animate(
                [
                    {
                        transform: "translate(0,0) rotate(0)",
                        opacity: 1,
                        filter: "none",
                    },
                    {
                        transform: `translate(${shift.split(",")[0]}, 0) rotate(${rot / 3}deg)`,
                        opacity: 1,
                        filter: "grayscale(0.6) brightness(0.8)",
                        offset: 0.3,
                    },
                    {
                        transform: `translate(${shift}) rotate(${rot}deg)`,
                        opacity: 0,
                        filter: "grayscale(1) brightness(0.4)",
                    },
                ],
                { duration: dur, easing: "ease-in" }
            ),
            c
        );
    }
    // the cut
    const cut = box(
        ctx.rect,
        `background:linear-gradient(to bottom right, transparent 49%, ${COLOR.damage} 49.5%, ${COLOR.damage} 50.5%, transparent 51%);opacity:0`
    );
    void done(
        cut.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: ctx.ms(220),
        }),
        cut
    );
}

export function exile(ctx: FxCtx) {
    const dur = ctx.ms(420);
    const c = cloneCard(ctx);
    leave(ctx, dur);
    void done(
        c.animate(
            [
                {
                    transform: "scale(1,1)",
                    filter: "brightness(1)",
                    opacity: 1,
                },
                {
                    transform: "scale(0.04,1.08)",
                    filter: "brightness(5) saturate(0)",
                    opacity: 1,
                    offset: 0.55,
                },
                {
                    transform: "scale(0.04,0)",
                    filter: "brightness(5) saturate(0)",
                    opacity: 1,
                },
            ],
            { duration: dur, easing: "ease-in" }
        ),
        c
    );
    const beam = box(
        new DOMRect(
            ctx.rect.left + ctx.rect.width / 2 - 1.5,
            ctx.rect.top - 8,
            3,
            ctx.rect.height + 16
        ),
        `background:${COLOR.exile};box-shadow:0 0 14px 3px ${COLOR.exile};opacity:0`
    );
    void done(
        beam.animate(
            [
                { opacity: 0, transform: "scaleY(1)" },
                { opacity: 1, transform: "scaleY(1)", offset: 0.5 },
                { opacity: 0, transform: "scaleY(0)" },
            ],
            { duration: dur, easing: "ease-in" }
        ),
        beam
    );
}

export function bounce(ctx: FxCtx) {
    const dur = ctx.ms(380);
    const c = cloneCard(ctx);
    leave(ctx, dur);
    const dir = ctx.mine ? 1 : -1;
    c.style.perspective = "600px";
    void done(
        c.animate(
            [
                { transform: "translateY(0) rotateY(0) scale(1)", opacity: 1 },
                {
                    transform: "translateY(0) rotateY(88deg) scale(1.08)",
                    opacity: 1,
                    filter: `drop-shadow(0 0 12px ${COLOR.bounce})`,
                    offset: 0.38,
                },
                {
                    transform: `translateY(${dir * 320}px) rotateY(88deg) scale(0.6, 1.7)`,
                    opacity: 0,
                    filter: `drop-shadow(0 0 12px ${COLOR.bounce}) blur(2px)`,
                },
            ],
            { duration: dur, easing: "cubic-bezier(0.6, 0, 0.9, 0.5)" }
        ),
        c
    );
}
