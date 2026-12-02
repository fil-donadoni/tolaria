// PROTOTYPE (throwaway) — the rest of the feedback v1 perimeter, all in the
// chosen grammar (D): a mark in place for a change ON a thing, a visible
// journey for every zone change. Nothing reaches the engine.
import {
    box,
    centre,
    cloneEl,
    done,
    flash,
    type FxCtx,
    layer,
    numberAt,
    pulse,
    zoneEl,
    zoneRect,
} from "./fx-dom";
import { PERMANENT } from "./fx-selectors";
import * as D from "./fx-variant-d";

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

/** Player life: the same mark as creature damage, on the seat plate. */
export function life(mine: boolean, delta: number, ms: Ms) {
    const plates = [
        ...document.querySelectorAll<HTMLElement>("[data-seat-plate]"),
    ]
        .map((e) => e.getBoundingClientRect())
        .sort((a, b) => a.top - b.top);
    const p = mine ? plates[plates.length - 1] : plates[0];
    if (!p) return;
    const color = delta < 0 ? BAD : GOOD;
    const area = new DOMRect(
        p.left - 6,
        p.top - 6,
        p.width + 130,
        p.height + 12
    );
    flash(area, color, ms(380));
    const at = new DOMRect(p.right + 120, p.top, 60, p.height);
    floatNumber(
        numberAt(at, `${delta > 0 ? "+" : "−"}${Math.abs(delta)}`, color),
        ms
    );
}

/** +1/+1 counter: a neutral number + a small bump of the card. No travel. */
export function counter(ctx: FxCtx) {
    void ctx.card.animate(
        { scale: ["1", "1.07", "1"] },
        { duration: ctx.ms(260), easing: "ease-out" }
    );
    flash(ctx.rect, GOOD, ctx.ms(300));
    const n = numberAt(ctx.rect, "+1/+1", GOOD);
    n.style.fontSize = "24px";
    floatNumber(n, ctx.ms);
}

/** Token: the one arrival with no journey — it comes from no zone, so it
 *  forms in place. */
export function token(ctx: FxCtx) {
    const c = cloneEl(ctx.card, ctx.rect);
    ctx.card.style.visibility = "hidden";
    pulse(ctx.rect, NEUTRAL, ctx.ms(420));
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

function journey(
    el: HTMLElement,
    from: DOMRect,
    stops: { to: DOMRect; scale: number; at: number }[],
    dur: number,
    fadeAtEnd = true
) {
    const a = centre(from);
    const frames: Keyframe[] = [
        { transform: "translate(0,0) scale(1)", opacity: 1, offset: 0 },
    ];
    let last = "";
    for (const s of stops) {
        const b = centre(s.to);
        last = `translate(${b.x - a.x}px, ${b.y - a.y}px) scale(${s.scale})`;
        frames.push({ transform: last, opacity: 1, offset: s.at });
    }
    frames.push({ transform: last, opacity: fadeAtEnd ? 0 : 1, offset: 1 });
    return done(
        el.animate(frames, {
            duration: dur,
            easing: "cubic-bezier(0.45, 0, 0.3, 1)",
        }),
        el
    );
}

/** Draw: library -> hand. Hidden information: no mark, only the journey. */
export function draw(mine: boolean, ms: Ms) {
    const lib = zoneEl("library", mine);
    if (!lib) return;
    const from = lib.getBoundingClientRect();
    const hand = zoneRect("hand", mine);
    const to = new DOMRect(
        hand.left + hand.width / 2 - 30,
        mine ? hand.top + 30 : hand.bottom - 110,
        60,
        84
    );
    const c = cloneEl(lib, from);
    void journey(c, from, [{ to, scale: 1.9, at: 0.92 }], ms(420));
}

/** Where the Stack sits. Empty in the scenario, so: just above the
 *  controller pod (ASSUMPTION of the prototype). */
function stackRect() {
    const pod = document
        .querySelector<HTMLElement>("[data-controller-pod]")
        ?.getBoundingClientRect();
    return pod
        ? new DOMRect(pod.left + pod.width / 2 - 55, pod.top - 175, 110, 154)
        : new DOMRect(window.innerWidth - 240, 250, 110, 154);
}

/** Cast and resolve: hand -> Stack (it WAITS there) -> battlefield or
 *  graveyard. One card, one continuous journey with a stop. */
export function cast(resolveTo: "battlefield" | "graveyard", ms: Ms) {
    const cards = [
        ...document.querySelectorAll<HTMLElement>("[data-board-hand-card]"),
    ];
    const card = cards[Math.floor(Math.random() * cards.length)];
    if (!card) return;
    const from = card.getBoundingClientRect();
    const c = cloneEl(card, from);
    card.style.visibility = "hidden";
    const stack = stackRect();
    const sScale = stack.width / from.width;
    const bf = zoneRect("battlefield", true);
    const dest =
        resolveTo === "graveyard"
            ? zoneRect("graveyard", true)
            : new DOMRect(bf.left + bf.width * 0.72, bf.top + 30, 82, 115);
    const dur = ms(1500);
    window.setTimeout(() => pulse(stack, NEUTRAL, ms(360)), dur * 0.24);
    window.setTimeout(
        () =>
            pulse(
                dest,
                resolveTo === "graveyard"
                    ? "var(--color-text-secondary, #9aa0a8)"
                    : NEUTRAL,
                ms(360)
            ),
        dur * 0.9
    );
    void journey(
        c,
        from,
        [
            { to: stack, scale: sScale, at: 0.26 },
            // on the Stack: it holds still, readable
            { to: stack, scale: sScale, at: 0.66 },
            { to: dest, scale: dest.width / from.width, at: 0.93 },
        ],
        dur
    ).then(() => {
        window.setTimeout(() => {
            card.style.visibility = "";
        }, 500);
    });
}

function ctxFor(card: HTMLElement, ms: Ms): FxCtx {
    const rect = card.getBoundingClientRect();
    const mid =
        document.querySelector("[data-board-mid-line]")?.getBoundingClientRect()
            .top ?? window.innerHeight / 2;
    return {
        card,
        rect,
        mine: rect.top + rect.height / 2 > mid,
        source: rect,
        ms,
    };
}

/** The two rows next to the centre line = the creatures (heuristic). */
function creatures() {
    const mid =
        document.querySelector("[data-board-mid-line]")?.getBoundingClientRect()
            .top ?? window.innerHeight / 2;
    return [...document.querySelectorAll<HTMLElement>(PERMANENT)].filter(
        (c) => {
            const r = c.getBoundingClientRect();
            return r.width > 0 && Math.abs(r.top + r.height / 2 - mid) < 135;
        }
    );
}

/** Combat damage, SEQUENTIAL (owner: Arena-style, a very short interval,
 *  never ten creatures hit at the same instant). Each pair is hit in turn;
 *  the dead leave afterwards, also one by one. */
export function combat(gap: number, ms: Ms) {
    const all = creatures().sort(
        (a, b) =>
            a.getBoundingClientRect().left - b.getBoundingClientRect().left
    );
    const picked = all.filter((_, i) => i % 2 === 0).slice(0, 10);
    picked.forEach((c, i) =>
        window.setTimeout(() => D.damage(ctxFor(c, ms)), ms(gap) * i)
    );
    const dying = picked.filter((_, i) => i % 3 !== 2);
    const after = ms(gap) * picked.length + ms(260);
    dying.forEach((c, i) =>
        window.setTimeout(() => D.destroy(ctxFor(c, ms)), after + ms(gap) * i)
    );
    return { hit: picked.length, died: dying.length };
}

/** Mass removal (Wrath of God): every creature is destroyed, in sequence. */
export function wrath(gap: number, ms: Ms) {
    const all = creatures().sort(
        (a, b) =>
            a.getBoundingClientRect().top - b.getBoundingClientRect().top ||
            a.getBoundingClientRect().left - b.getBoundingClientRect().left
    );
    all.forEach((c, i) =>
        window.setTimeout(() => D.destroy(ctxFor(c, ms)), ms(gap) * i)
    );
    return { destroyed: all.length };
}

export function clearLayer() {
    layer().replaceChildren();
    void box; // keep the helper referenced for quick edits
}
