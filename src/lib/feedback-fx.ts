import type { FeedbackLeaveCause } from "@convex/gre/state";
import { prefersReducedMotion } from "./cardFly";
import { atSpeed, type PlayableFeedbackEvent } from "./feedback-sequence";

/**
 * The board's Feedback Event grammar (PRD #11621 § A), drawn imperatively on
 * a fixed, `aria-hidden`, pointer-less layer over the board — like `cardFly`,
 * it owns no state and never defers one: the snapshot is already on screen,
 * the grammar only says what happened to it.
 *
 * - **damage** — the target flashes red with the amount. Red is reserved for
 *   damage.
 * - **left-battlefield** — a copy of the permanent, where it last stood, takes
 *   its cause's mark (dark for a destroy or lethal damage, dimmed for a
 *   sacrifice, bleached for exile, a blue glow for a bounce), then travels to
 *   its owner's destination zone and fades on landing; the real card there is
 *   held hidden until the copy lands, so the landing reveals it.
 * - **reduced motion** — the same information without movement: the number
 *   stands still, the copy darkens and fades in place.
 */

/** Where a permanent stood in the previous commit — read after it is gone. */
export interface PermanentSnapshot {
    element: HTMLElement;
    rect: DOMRect;
}
export type PermanentCache = ReadonlyMap<string, PermanentSnapshot>;

export const FEEDBACK_FX_LAYER_ATTR = "data-feedback-fx-layer";
/** The attribute every drawn mark carries — the handle tests query. */
export const FEEDBACK_FX_ATTR = "data-feedback-fx";

const PERMANENT_ANCHOR = "data-arrow-anchor-permanent";
const PLAYER_ANCHOR = "data-arrow-anchor-player";
const FLIGHT_ID = "data-flight-id";

const DAMAGE_MS = 650;
const MARK_TRAVEL_MS = 520;
const REDUCED_MS = 700;

/** Every rendered permanent's element and box, keyed by instance id. Taken
 *  after each commit, read by the next one: a permanent the new snapshot
 *  removed is still here. */
export function snapshotPermanents(doc: Document = document): PermanentCache {
    const cache = new Map<string, PermanentSnapshot>();
    for (const el of doc.querySelectorAll<HTMLElement>(
        `[${PERMANENT_ANCHOR}]`
    )) {
        const id = el.getAttribute(PERMANENT_ANCHOR);
        const rect = el.getBoundingClientRect();
        if (id && rect.width > 0) cache.set(id, { element: el, rect });
    }
    return cache;
}

function byAttr(
    doc: Document,
    attr: string,
    value: string
): HTMLElement | null {
    for (const el of doc.querySelectorAll<HTMLElement>(`[${attr}]`)) {
        if (el.getAttribute(attr) === value) {
            const rect = el.getBoundingClientRect();
            if (rect.width > 0) return el;
        }
    }
    return null;
}

function layer(doc: Document): HTMLElement {
    const existing = doc.querySelector<HTMLElement>(
        `[${FEEDBACK_FX_LAYER_ATTR}]`
    );
    if (existing) return existing;
    const el = doc.createElement("div");
    el.setAttribute(FEEDBACK_FX_LAYER_ATTR, "");
    el.setAttribute("aria-hidden", "true");
    Object.assign(el.style, {
        position: "fixed",
        inset: "0",
        pointerEvents: "none",
        overflow: "hidden",
        zIndex: "1000",
    });
    doc.body.appendChild(el);
    return el;
}

function box(doc: Document, rect: DOMRect, kind: string): HTMLDivElement {
    const el = doc.createElement("div");
    el.setAttribute(FEEDBACK_FX_ATTR, kind);
    Object.assign(el.style, {
        position: "absolute",
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
    });
    layer(doc).appendChild(el);
    return el;
}

/** Runs `frames` on `el` and removes it when done (or at once where the
 *  Web Animations API is missing — happy-dom). */
function animateThenRemove(
    el: HTMLElement,
    frames: Keyframe[],
    options: KeyframeAnimationOptions
): void {
    if (typeof el.animate !== "function") {
        el.remove();
        return;
    }
    const animation = el.animate(frames, options);
    animation.finished.then(
        () => el.remove(),
        () => el.remove()
    );
}

function centre(r: DOMRect) {
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** Holds a landed element hidden for `ms`, as an animation rather than an
 *  inline style: the shared-layout FLIP owns the element's inline style. */
function holdHidden(el: HTMLElement, ms: number): void {
    if (typeof el.animate !== "function" || ms <= 0) return;
    el.animate({ visibility: ["hidden", "hidden"] }, { duration: ms });
}

function damageNumber(doc: Document, rect: DOMRect, amount: number) {
    const el = doc.createElement("div");
    el.setAttribute(FEEDBACK_FX_ATTR, "damage-number");
    el.textContent = `−${amount}`;
    const c = centre(rect);
    Object.assign(el.style, {
        position: "absolute",
        left: `${c.x}px`,
        top: `${c.y}px`,
        translate: "-50% -50%",
        font: "700 30px/1 var(--font-sans)",
        fontVariantNumeric: "tabular-nums",
        color: "var(--color-danger-strong)",
        textShadow: "0 0 2px #000, 0 2px 6px #000",
        whiteSpace: "nowrap",
    });
    layer(doc).appendChild(el);
    return el;
}

function playDamage(
    event: Extract<PlayableFeedbackEvent, { kind: "damage" }>,
    cache: PermanentCache,
    doc: Document,
    reduced: boolean
): void {
    const live =
        event.target.type === "player"
            ? byAttr(doc, PLAYER_ANCHOR, event.target.id)
            : byAttr(doc, PERMANENT_ANCHOR, event.target.id);
    const rect =
        live?.getBoundingClientRect() ?? cache.get(event.target.id)?.rect;
    if (!rect) return;
    const number = damageNumber(doc, rect, event.amount);
    if (reduced) {
        animateThenRemove(
            number,
            [{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }],
            { duration: REDUCED_MS }
        );
        return;
    }
    const flash = box(doc, rect, "damage-flash");
    Object.assign(flash.style, {
        borderRadius: "6px",
        background:
            "color-mix(in oklab, var(--color-danger-strong) 30%, transparent)",
        boxShadow:
            "inset 0 0 0 2px var(--color-danger-strong), 0 0 16px var(--color-danger-strong)",
        opacity: "0",
    });
    animateThenRemove(
        flash,
        [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }],
        { duration: atSpeed(300), easing: "ease-out" }
    );
    animateThenRemove(
        number,
        [
            { opacity: 0, transform: "translateY(6px) scale(0.9)" },
            { opacity: 1, transform: "translateY(0) scale(1)", offset: 0.18 },
            { opacity: 1, transform: "translateY(-14px)", offset: 0.7 },
            { opacity: 0, transform: "translateY(-26px)" },
        ],
        { duration: atSpeed(DAMAGE_MS), easing: "ease-out" }
    );
}

/** Each cause's mark: the filter the copy takes and keeps to the landing, and
 *  its pose at the end of the mark. */
export const LEAVE_MARKS: Record<
    FeedbackLeaveCause,
    { filter: string; pose: string }
> = {
    destroyed: { filter: "grayscale(1) brightness(0.35)", pose: "scale(1.06)" },
    "lethal-damage": {
        filter: "grayscale(1) brightness(0.35)",
        pose: "scale(1.06)",
    },
    sacrificed: {
        filter: "saturate(0.35) brightness(0.7)",
        pose: "scale(0.9)",
    },
    exiled: { filter: "brightness(2.2) saturate(0)", pose: "scale(1.06)" },
    bounced: {
        filter: "drop-shadow(0 0 10px var(--color-mana-blue))",
        pose: "scale(1.06)",
    },
    other: { filter: "none", pose: "scale(1)" },
};

/** Where a departed permanent's journey ends: its owner's pile for the
 *  graveyard and exile, the owner's seat for a hand or library (an
 *  opponent's hand has no card to land on). */
function destinationOf(
    event: Extract<PlayableFeedbackEvent, { kind: "left-battlefield" }>,
    doc: Document
): HTMLElement | null {
    if (event.to === "graveyard") {
        return byAttr(doc, "data-arrow-anchor-graveyard", event.ownerId);
    }
    if (event.to === "exile") {
        return byAttr(doc, "data-arrow-anchor-exile", event.ownerId);
    }
    return byAttr(doc, PLAYER_ANCHOR, event.ownerId);
}

/** A visual copy of a departed permanent's last element, inert: every
 *  `data-*` handle and id stripped so no query or arrow finds it. */
function copyOf(source: HTMLElement, doc: Document, rect: DOMRect) {
    const wrap = box(doc, rect, "leave");
    const copy = source.cloneNode(true) as HTMLElement;
    for (const n of [copy, ...copy.querySelectorAll<HTMLElement>("*")]) {
        for (const a of [...n.attributes]) {
            if (a.name.startsWith("data-") || a.name === "id") {
                n.removeAttribute(a.name);
            }
        }
    }
    Object.assign(copy.style, {
        position: "absolute",
        inset: "0",
        width: "100%",
        height: "100%",
        margin: "0",
    });
    wrap.appendChild(copy);
    return wrap;
}

/** How long a departure's copy is on screen before it lands. */
export function leaveTravelMs(): number {
    return atSpeed(MARK_TRAVEL_MS);
}

function playLeave(
    event: Extract<PlayableFeedbackEvent, { kind: "left-battlefield" }>,
    cache: PermanentCache,
    doc: Document,
    reduced: boolean
): void {
    const last = cache.get(event.permanentId);
    if (!last) return;
    const mark = LEAVE_MARKS[event.cause];
    const copy = copyOf(last.element, doc, last.rect);
    const target = reduced ? null : destinationOf(event, doc);
    if (!target) {
        animateThenRemove(
            copy,
            [
                { filter: "none", opacity: 1 },
                { filter: mark.filter, opacity: 1, offset: 0.4 },
                { filter: mark.filter, opacity: 0 },
            ],
            { duration: reduced ? REDUCED_MS : leaveTravelMs() }
        );
        return;
    }
    const to = target.getBoundingClientRect();
    const a = centre(last.rect);
    const b = centre(to);
    const scale = Math.min(1, to.width / last.rect.width);
    const end = `translate(${b.x - a.x}px, ${b.y - a.y}px) scale(${scale})`;
    animateThenRemove(
        copy,
        [
            { transform: "none", filter: "none", opacity: 1 },
            // the mark: WHAT happened, still in place
            { transform: mark.pose, filter: mark.filter, offset: 0.26 },
            // the travel: WHERE it goes, opaque all the way
            { transform: end, filter: mark.filter, opacity: 1, offset: 0.94 },
            { transform: end, filter: mark.filter, opacity: 0 },
        ],
        {
            duration: leaveTravelMs(),
            easing: "cubic-bezier(0.45, 0, 0.3, 1)",
        }
    );
}

/** Hides, from now until its copy lands, the real card a departure put into
 *  a rendered zone (the pile's top card), so the landing reveals it. Called
 *  in the same commit the snapshot arrived, before paint. */
export function holdLandedCard(
    event: PlayableFeedbackEvent,
    landsInMs: number,
    doc: Document = document
): void {
    if (event.kind !== "left-battlefield") return;
    // Reduced motion: no journey, so nothing to wait for.
    if (prefersReducedMotion(doc.defaultView ?? window)) return;
    const landed = byAttr(doc, FLIGHT_ID, event.permanentId);
    if (landed) holdHidden(landed, landsInMs);
}

/** Draws one event. `cache` is the board as the previous commit left it. */
export function playFeedbackEvent(
    event: PlayableFeedbackEvent,
    cache: PermanentCache,
    doc: Document = document
): void {
    const reduced = prefersReducedMotion(doc.defaultView ?? window);
    if (event.kind === "damage") playDamage(event, cache, doc, reduced);
    else playLeave(event, cache, doc, reduced);
}
