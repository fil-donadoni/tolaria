// PROTOTYPE (throwaway) — marks that change a thing IN PLACE (no zone change):
// a counter / a P/T change, a token forming. Plus the plain journey used by
// the draw.
import {
    centre,
    cloneEl,
    done,
    flash,
    type FxCtx,
    numberAt,
    pulse,
} from "./fx-dom";

const GOOD = "var(--color-success-strong)";
const BAD = "var(--color-danger-strong)";
const NEUTRAL = "var(--color-text-primary)";

type Ms = (n: number) => number;

function floatNumber(n: HTMLElement, ms: Ms) {
    void done(
        n.animate(
            [
                { opacity: 0, transform: "translateY(6px) scale(0.9)" },
                {
                    opacity: 1,
                    transform: "translateY(0) scale(1)",
                    offset: 0.18,
                },
                { opacity: 1, transform: "translateY(-14px)", offset: 0.7 },
                { opacity: 0, transform: "translateY(-26px)" },
            ],
            { duration: ms(650), easing: "ease-out" }
        ),
        n
    );
}

/** A counter or a P/T change: a number + a small bump of the card. */
export function counter(ctx: FxCtx, text = "+1/+1", good = true) {
    void ctx.card.animate(
        { scale: ["1", "1.07", "1"] },
        { duration: ctx.ms(260), easing: "ease-out" }
    );
    const color = good ? GOOD : BAD;
    flash(ctx.rect, color, ctx.ms(300), ctx.rot);
    const n = numberAt(ctx.rect, text, color);
    n.style.fontSize = "24px";
    floatNumber(n, ctx.ms);
}

/** Token: the one arrival with no journey — it comes from no zone, so it
 *  forms in place. */
export function token(ctx: FxCtx) {
    const c = cloneEl(ctx.card, ctx.rect);
    ctx.card.style.visibility = "hidden";
    pulse(ctx.rect, NEUTRAL, ctx.ms(420), ctx.rot);
    void c
        .animate(
            [
                {
                    opacity: 0,
                    transform: "scale(0.55)",
                    filter: "brightness(2.4)",
                },
                {
                    opacity: 1,
                    transform: "scale(1.05)",
                    filter: "brightness(1.4)",
                    offset: 0.6,
                },
                { opacity: 1, transform: "scale(1)", filter: "none" },
            ],
            { duration: ctx.ms(380), easing: "ease-out" }
        )
        .finished.then(() => {
            ctx.card.style.visibility = "";
            c.remove();
        });
}

/** A plain journey of `el` (already placed at `from`) to `to`. */
export function journey(
    el: HTMLElement,
    from: DOMRect,
    to: DOMRect,
    opts: { dur: number; delay?: number; rot?: number; fade?: boolean }
) {
    const a = centre(from);
    const b = centre(to);
    const end = `translate(${b.x - a.x}px, ${b.y - a.y}px) rotate(${opts.rot ?? 0}deg) scale(${to.width / from.width}, ${to.height / from.height})`;
    return done(
        el.animate(
            [
                { transform: "none", opacity: 1 },
                { transform: end, opacity: 1, offset: 0.94 },
                { transform: end, opacity: opts.fade ? 0 : 1 },
            ],
            {
                duration: opts.dur,
                delay: opts.delay ?? 0,
                fill: "both",
                easing: "cubic-bezier(0.45, 0, 0.3, 1)",
            }
        ),
        el
    );
}
