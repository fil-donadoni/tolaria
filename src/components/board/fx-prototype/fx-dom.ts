// PROTOTYPE (throwaway) — action feedback, branch prototype/board-ground.
// Question: what is the ONE visual grammar for damage / destroy / exile /
// bounce? Register decided by the owner: informative (cause -> effect), about
// 400 ms, never blocks input, no per-card animation. Nothing here touches the
// engine: an effect plays on a CLONE of the real card and the card comes back.

export type FxKind = "damage" | "destroy" | "exile" | "bounce";

export interface FxCtx {
    card: HTMLElement;
    rect: DOMRect;
    /** Where the cause sits (a source card, or the opposing seat). */
    source: DOMRect;
    /** true = the card belongs to the bottom seat. */
    mine: boolean;
    /** Duration scale: ms(400) is 400 ms at x1, 800 ms in slow motion. */
    ms: (n: number) => number;
    /** Current rotation of the card on the table (tapped = 90). Every ring,
     *  flash and number box follows it. */
    rot?: number;
    /** Text of the damage number ("−3"). */
    amount?: string;
}

/** The card's CURRENT visual rotation, read from the tap layer. */
export function rotationOf(card: HTMLElement): number {
    const v = card.querySelector<HTMLElement>("[data-tap-visual]");
    if (!v) return 0;
    const t = getComputedStyle(v).transform;
    if (!t || t === "none") return 0;
    const m = new DOMMatrixReadOnly(t);
    return Math.round((Math.atan2(m.b, m.a) * 180) / Math.PI);
}

export const COLOR = {
    damage: "var(--color-danger-strong)",
    // owner 2026-12-02: red is reserved for DAMAGE; destruction is black
    destroy: "var(--color-text-secondary, #9aa0a8)",
    exile: "var(--color-text-primary)",
    bounce: "var(--color-mana-u)",
} as const;

export function layer(): HTMLElement {
    let el = document.getElementById("fx-proto-layer");
    if (!el) {
        el = document.createElement("div");
        el.id = "fx-proto-layer";
        el.style.cssText =
            "position:fixed;inset:0;pointer-events:none;z-index:1900;overflow:hidden";
        document.body.appendChild(el);
    }
    return el;
}

export function box(rect: DOMRect, css = "", rot = 0): HTMLDivElement {
    const el = document.createElement("div");
    el.style.cssText = `position:absolute;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;rotate:${rot}deg;${css}`;
    layer().appendChild(el);
    return el;
}

/** A visual copy of the card, fixed over the real one. */
export function cloneCard(ctx: FxCtx): HTMLDivElement {
    const wrap = box(ctx.rect);
    const copy = ctx.card.cloneNode(true) as HTMLElement;
    for (const n of [copy, ...copy.querySelectorAll<HTMLElement>("*")]) {
        n.removeAttribute("data-arrow-anchor-permanent");
        n.removeAttribute("data-flight-id");
    }
    copy.style.cssText +=
        ";position:absolute;inset:0;width:100%;height:100%;transform:none;translate:none;margin:0";
    wrap.appendChild(copy);
    return wrap;
}

/** The card "leaves": hide the real one, bring it back after the effect
 *  (the engine state never changed — this is a prototype). */
export function leave(ctx: FxCtx, total: number) {
    ctx.card.style.visibility = "hidden";
    window.setTimeout(() => {
        ctx.card.style.visibility = "";
        ctx.card.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250 });
    }, total + 700);
}

export function centre(r: DOMRect) {
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

export type ZoneKind =
    | "graveyard"
    | "exile"
    | "hand"
    | "library"
    | "battlefield";

export function zoneRect(kind: ZoneKind, mine: boolean) {
    const els = [
        ...document.querySelectorAll<HTMLElement>(`[data-zone-drop="${kind}"]`),
    ]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 0)
        .sort((a, b) => a.top - b.top);
    const r = mine ? els[els.length - 1] : els[0];
    return r ?? new DOMRect(window.innerWidth - 80, mine ? 700 : 40, 60, 84);
}

export function zoneEl(kind: ZoneKind, mine: boolean) {
    const els = [
        ...document.querySelectorAll<HTMLElement>(`[data-zone-drop="${kind}"]`),
    ].sort(
        (a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top
    );
    return mine ? els[els.length - 1] : els[0];
}

/** A visual copy of ANY element, fixed over the real one. */
export function cloneEl(el: HTMLElement, rect: DOMRect): HTMLDivElement {
    const wrap = box(rect);
    const copy = el.cloneNode(true) as HTMLElement;
    for (const n of [copy, ...copy.querySelectorAll<HTMLElement>("*")]) {
        for (const a of [...n.attributes])
            if (a.name.startsWith("data-") && a.name !== "data-card-face")
                n.removeAttribute(a.name);
    }
    copy.style.cssText +=
        ";position:absolute;inset:0;width:100%;height:100%;transform:none;translate:none;rotate:none;margin:0";
    wrap.appendChild(copy);
    return wrap;
}

export async function done(a: Animation, el?: HTMLElement) {
    try {
        await a.finished;
    } catch {
        /* cancelled */
    }
    el?.remove();
}

export function pulse(r: DOMRect, color: string, dur: number, rot = 0) {
    const el = box(
        r,
        `border-radius:8px;box-shadow:0 0 0 2px ${color}, 0 0 18px 2px ${color};opacity:0`,
        rot
    );
    void done(
        el.animate(
            [
                { opacity: 0, transform: "scale(0.92)" },
                { opacity: 1, transform: "scale(1)", offset: 0.3 },
                { opacity: 0, transform: "scale(1.12)" },
            ],
            { duration: dur, easing: "ease-out" }
        ),
        el
    );
}

export function flash(r: DOMRect, color: string, dur: number, rot = 0) {
    const el = box(
        r,
        `border-radius:6px;background:color-mix(in oklab, ${color} 30%, transparent);box-shadow:inset 0 0 0 2px ${color}, 0 0 16px ${color};opacity:0`,
        rot
    );
    void done(
        el.animate(
            [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }],
            {
                duration: dur,
                easing: "ease-out",
            }
        ),
        el
    );
}

/** Destruction: a black veil closes over the card (never red). */
export function veil(r: DOMRect, dur: number, rot = 0) {
    const el = box(
        r,
        "border-radius:6px;background:rgba(0,0,0,0.78);box-shadow:0 0 22px 8px #000;opacity:0",
        rot
    );
    void done(
        el.animate(
            [{ opacity: 0 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }],
            { duration: dur, easing: "ease-out" }
        ),
        el
    );
}

/** Hide an element the app mounted, until our journey lands on it. An
 *  attribute + an !important rule: `motion` rewrites inline visibility. */
export function hideUntilLanding(el: HTMLElement | null) {
    el?.setAttribute("data-fx-proto-hidden", "");
}
export function reveal(el: HTMLElement | null) {
    el?.removeAttribute("data-fx-proto-hidden");
}

export function numberAt(r: DOMRect, text: string, color: string) {
    const c = centre(r);
    const el = document.createElement("div");
    el.textContent = text;
    el.style.cssText = `position:absolute;left:${c.x}px;top:${c.y}px;translate:-50% -50%;font:700 34px/1 var(--font-sans);font-variant-numeric:tabular-nums;color:${color};text-shadow:0 0 2px #000,0 2px 6px #000,0 0 14px #000;white-space:nowrap`;
    layer().appendChild(el);
    return el;
}

/** A straight tracer from the cause to the card. Resolves when it lands. */
export function tracer(from: DOMRect, to: DOMRect, color: string, dur: number) {
    const a = centre(from);
    const b = centre(to);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute(
        "style",
        "position:absolute;inset:0;width:100%;height:100%"
    );
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", String(a.x));
    line.setAttribute("y1", String(a.y));
    line.setAttribute("x2", String(b.x));
    line.setAttribute("y2", String(b.y));
    line.setAttribute("stroke", color);
    line.setAttribute("stroke-width", "3");
    line.setAttribute("stroke-linecap", "round");
    line.style.filter = `drop-shadow(0 0 6px ${color})`;
    line.style.strokeDasharray = String(len);
    svg.appendChild(line);
    layer().appendChild(svg);
    const draw = line.animate(
        [{ strokeDashoffset: len }, { strokeDashoffset: 0 }],
        { duration: dur, easing: "ease-in", fill: "forwards" }
    );
    void draw.finished.then(() =>
        done(
            svg.animate([{ opacity: 1 }, { opacity: 0 }], {
                duration: dur * 1.6,
                fill: "forwards",
            }),
            svg as unknown as HTMLElement
        )
    );
    return draw.finished;
}

export function reducedMotion() {
    return (
        document.documentElement.dataset.motion === "reduced" ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
}

/** Reduced motion: the same information, no travel — a plain fade + a still
 *  number. */
export function playReduced(kind: FxKind, ctx: FxCtx) {
    if (kind === "damage") {
        const n = numberAt(ctx.rect, "−3", COLOR.damage);
        void done(
            n.animate(
                [{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }],
                {
                    duration: 700,
                }
            ),
            n
        );
        return;
    }
    const c = cloneCard(ctx);
    leave(ctx, 200);
    void done(
        c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200 }),
        c
    );
}
