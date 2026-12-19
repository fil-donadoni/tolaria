// The layout-loop circuit breaker (issue #13557).
//
// A measure → render feedback loop is a `ResizeObserver` callback whose state
// change moves the very element it observes, which fires the observer again,
// forever. Three reached production before this module: issue #9101 (a face
// bitmap grew its slot 5px a round), issue #10466 (an attached Equipment's
// image flickered), issue #13551 (the deck builder's search results cycled
// their faces `blob:` ⇄ placeholder hundreds of times a second). happy-dom has
// no layout engine, so no unit test can see the class; the owner found each
// one by eye.
//
// WHAT IS COUNTED: REVISITS OF A FEW SIZES. A loop is an OSCILLATION: the
// observed element goes back and forth between a handful of exact sizes
// (109.70 → 113.52 → 110.50 → 111.50 → 109.70 …), and the observer fires once a
// frame, so nearly every callback lands on a size the element already had
// moments ago. So the guard keeps, PER ELEMENT, its sizes of the last
// `LAYOUT_LOOP_WINDOW_MS` and the deliveries that returned to one of them; it
// trips when one element has more than `LAYOUT_LOOP_MAX_REVISITS` of them, all
// among at most `LAYOUT_LOOP_MAX_DISTINCT_SIZES` sizes. Legitimate motion
// misses one bar or the other: a window drag or a size transition mostly
// reaches sizes it has not had, and when whole-pixel snapping makes it revisit
// (a wiggle, an accordion opened and closed), it revisits MANY sizes. What
// still trips is an element flipping between a few sizes every frame for most
// of a second — a hover that resizes what it hovers, say — and that is a
// visible glitch of its own.
//
// WHAT TRIPPING DOES. The tripping delivery still reaches the hook, then the
// observer disconnects, so the hook freezes on its latest measurement (until
// its effect re-runs and builds a new observer): a loop costs the user under a second of flicker,
// not a broken screen until the next reload. It warns on the console, and it
// reports ONE message per source per page load to Sentry. The report carries
// the source name, the counts, the device pixel ratio, the viewport and the
// last observed size. Those are coarse device facts and no user data
// (`userInfo: false` stays the contract, as in
// `~/lib/ai/verdict-proposal-telemetry.ts`).
//
// Every `ResizeObserver` in `src/` is built through
// `createGuardedResizeObserver`.

import * as Sentry from "@sentry/react";

/** How far back a size counts as "recent" for a revisit. */
export const LAYOUT_LOOP_WINDOW_MS = 1_000;

/** Revisits within the window that trip the breaker. A loop delivers one a
 *  frame (~60 a second); an element a user wiggles by hand comes back to an
 *  exact earlier size a few times a second at most. */
export const LAYOUT_LOOP_MAX_REVISITS = 30;

/** At most this many DISTINCT sizes among those revisits. A loop cycles a
 *  handful (five in issue #13551); a window wiggled across 30px, an accordion
 *  opened and closed, a snapped layout dragged — each revisits whole-pixel
 *  sizes too, but many of them, and never trips. */
export const LAYOUT_LOOP_MAX_DISTINCT_SIZES = 8;

/** What a tripped breaker reports. Flat primitives only. */
export type LayoutLoopReport = {
    source: string;
    revisits: number;
    distinctSizes: number;
    windowMs: number;
    lastSize: string;
    dpr: number;
    viewport: string;
};

/** Where a trip is reported besides the console. The default is Sentry; a
 *  test hands its own, so the routing is observed without a module mock. */
export type LayoutLoopSink = (report: LayoutLoopReport) => void;

export const sentryLayoutLoopSink: LayoutLoopSink = (report) => {
    Sentry.captureMessage(`layout loop: ${report.source}`, {
        level: "warning",
        tags: { feature: "layout-loop", source: report.source },
        extra: report,
    });
};

/** Sources already reported in this page load: one report per source, however
 *  many instances of it trip (a grid of 40 faces is one defect, not 40). */
const reported = new Set<string>();

/** Forget which sources were reported, for tests. */
export function resetLayoutLoopReports(): void {
    reported.clear();
}

export interface GuardedResizeObserverOptions {
    /** Defaults to Sentry. */
    sink?: LayoutLoopSink;
    /** Defaults to `performance.now()`. */
    now?: () => number;
}

/** The part of `ResizeObserver` a hook uses. */
export interface GuardedResizeObserver {
    observe(target: Element, options?: ResizeObserverOptions): void;
    unobserve(target: Element): void;
    disconnect(): void;
    /** Whether the breaker has tripped: the observer is disconnected. */
    readonly tripped: boolean;
}

/** One observed element's recent sizes (when each was last seen) and the
 *  deliveries that returned to one of them. */
interface ElementHistory {
    sizes: Map<string, number>;
    revisits: { at: number; size: string }[];
}

/** One observed element's size, exact: a loop revisits the same float. */
function sizeKey(entry: ResizeObserverEntry): string {
    const { width, height } = entry.contentRect;
    return `${width}x${height}`;
}

/**
 * A `ResizeObserver` that trips on oscillation (see the module header).
 * `source` names the hook or component, for the report: a stable,
 * human-readable identifier such as `"useCardSlotFloor"`.
 *
 * Returns `null` where the engine has no `ResizeObserver`, as the call sites'
 * own `typeof ResizeObserver === "undefined"` checks did.
 */
export function createGuardedResizeObserver(
    source: string,
    callback: ResizeObserverCallback,
    options: GuardedResizeObserverOptions = {}
): GuardedResizeObserver | null {
    if (typeof ResizeObserver === "undefined") return null;
    const sink = options.sink ?? sentryLayoutLoopSink;
    const now = options.now ?? (() => performance.now());

    /** Per element: when each size was last seen, and its recent revisits. */
    const history = new WeakMap<Element, ElementHistory>();
    let tripped = false;
    // Assigned right below; `trip` only ever runs from its callback, which
    // a ResizeObserver never invokes from its own constructor.
    let observer: ResizeObserver | null = null;

    const trip = (revisits: number, distinct: number, lastSize: string) => {
        tripped = true;
        observer?.disconnect();
        const report: LayoutLoopReport = {
            source,
            revisits,
            distinctSizes: distinct,
            windowMs: LAYOUT_LOOP_WINDOW_MS,
            lastSize,
            dpr: window.devicePixelRatio || 1,
            viewport: `${window.innerWidth}x${window.innerHeight}`,
        };
        console.warn(
            `[layout-loop] ${source}: ${revisits} revisits of ${distinct} sizes in ${LAYOUT_LOOP_WINDOW_MS}ms; observer disconnected (issue #13557)`,
            report
        );
        if (reported.has(source)) return;
        reported.add(source);
        try {
            sink(report);
        } catch {
            // Monitoring never costs the page its layout.
        }
    };

    observer = new ResizeObserver((entries, self) => {
        if (tripped) return;
        const at = now();
        const horizon = at - LAYOUT_LOOP_WINDOW_MS;
        let loop: { revisits: number; distinct: number; size: string } | null =
            null;
        for (const entry of entries) {
            const key = sizeKey(entry);
            let h = history.get(entry.target);
            if (!h) {
                h = { sizes: new Map(), revisits: [] };
                history.set(entry.target, h);
            }
            const before = h.sizes.get(key);
            if (before !== undefined && before >= horizon)
                h.revisits.push({ at, size: key });
            h.sizes.set(key, at);
            for (const [k, t] of h.sizes) if (t < horizon) h.sizes.delete(k);
            h.revisits = h.revisits.filter((r) => r.at >= horizon);
            if (h.revisits.length > LAYOUT_LOOP_MAX_REVISITS) {
                const distinct = new Set(h.revisits.map((r) => r.size)).size;
                if (distinct <= LAYOUT_LOOP_MAX_DISTINCT_SIZES)
                    loop = { revisits: h.revisits.length, distinct, size: key };
            }
        }
        // The delivery that trips still reaches the hook, so it freezes on
        // the LATEST measurement — never on the frame before it, which in a
        // loop may be the bad phase.
        callback(entries, self);
        if (loop) trip(loop.revisits, loop.distinct, loop.size);
    });

    return {
        observe: (target, opts) => {
            if (!tripped) observer?.observe(target, opts);
        },
        unobserve: (target) => observer?.unobserve(target),
        disconnect: () => observer?.disconnect(),
        get tripped() {
            return tripped;
        },
    };
}
