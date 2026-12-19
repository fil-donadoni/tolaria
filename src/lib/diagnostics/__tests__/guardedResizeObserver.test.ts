// The layout-loop circuit breaker (issue #13557): an element that oscillates
// between a few sizes it already had trips the observer, which hands the hook
// its latest measurement, disconnects and reports once. Motion that keeps
// reaching new sizes, or revisits many whole-pixel sizes (a wiggle, an
// accordion), never trips.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
    LAYOUT_LOOP_MAX_REVISITS,
    LAYOUT_LOOP_WINDOW_MS,
    createGuardedResizeObserver,
    resetLayoutLoopReports,
    type LayoutLoopReport,
} from "../guardedResizeObserver";

/** A `ResizeObserver` the test drives by hand. */
class FakeResizeObserver {
    static last: FakeResizeObserver | null = null;
    disconnected = false;
    observed: Element[] = [];
    readonly cb: ResizeObserverCallback;
    constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
        FakeResizeObserver.last = this;
    }
    observe(el: Element) {
        this.observed.push(el);
    }
    unobserve() {}
    disconnect() {
        this.disconnected = true;
    }
    /** One delivery: each `[target, width, height]` now measures that. */
    deliver(...sizes: [Element, number, number][]) {
        const entries = sizes.map(
            ([target, width, height]) =>
                ({
                    target,
                    contentRect: { width, height },
                }) as unknown as ResizeObserverEntry
        );
        this.cb(entries, this as unknown as ResizeObserver);
    }
}

const FRAME_MS = 1000 / 60;

describe("createGuardedResizeObserver — the layout-loop breaker (issue #13557)", () => {
    const realRO = globalThis.ResizeObserver;
    let clock = 0;
    let reports: LayoutLoopReport[] = [];
    let warn: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        globalThis.ResizeObserver =
            FakeResizeObserver as unknown as typeof ResizeObserver;
        clock = 0;
        reports = [];
        resetLayoutLoopReports();
        warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    });
    afterEach(() => {
        globalThis.ResizeObserver = realRO;
        warn.mockRestore();
    });

    function guarded(source = "useTestSlot") {
        const delivered: number[] = [];
        const ro = createGuardedResizeObserver(
            source,
            (entries) => delivered.push(entries[0]?.contentRect.height ?? -1),
            { sink: (r) => reports.push(r), now: () => clock }
        )!;
        const el = document.createElement("div");
        ro.observe(el);
        return { ro, el, fake: FakeResizeObserver.last!, delivered };
    }

    /** Deliver one size a frame to the element until the breaker trips. */
    function play(
        g: ReturnType<typeof guarded>,
        heights: (i: number) => number,
        frames: number,
        width: (i: number) => number = () => 80
    ): number {
        let i = 0;
        for (; i < frames && !g.ro.tripped; i++) {
            g.fake.deliver([g.el, width(i), heights(i)]);
            clock += FRAME_MS;
        }
        return i;
    }

    it("trips on the issue #13551 oscillation in under a second, handing the hook its latest size first", () => {
        const g = guarded();
        const cycle = [109.7, 113.52, 110.5, 111.5, 112.5];
        const frames = play(g, (i) => cycle[i % cycle.length], 600);
        expect(g.ro.tripped).toBe(true);
        expect(g.fake.disconnected).toBe(true);
        // The first cycle is new sizes; every later delivery a revisit.
        expect(frames).toBe(cycle.length + LAYOUT_LOOP_MAX_REVISITS + 1);
        expect(frames * FRAME_MS).toBeLessThan(LAYOUT_LOOP_WINDOW_MS);
        // Every delivery reached the hook, the tripping one included: it
        // freezes on the latest measurement, not the frame before.
        expect(g.delivered).toHaveLength(frames);
        expect(g.delivered.at(-1)).toBe(cycle[(frames - 1) % cycle.length]);
        // Nothing more after the trip, and a later `observe` is a no-op.
        g.fake.deliver([g.el, 80, 109.7]);
        expect(g.delivered).toHaveLength(frames);
        g.ro.observe(document.createElement("div"));
        expect(g.fake.observed).toHaveLength(1);
        expect(reports).toEqual([
            expect.objectContaining({
                source: "useTestSlot",
                revisits: LAYOUT_LOOP_MAX_REVISITS + 1,
                distinctSizes: cycle.length,
                lastSize: `80x${cycle[(frames - 1) % cycle.length]}`,
            }),
        ]);
        expect(warn).toHaveBeenCalledTimes(1);
    });

    it("trips on two sizes flipping every frame", () => {
        const g = guarded();
        play(g, (i) => (i % 2 ? 111 : 112), 600);
        expect(g.ro.tripped).toBe(true);
    });

    it("never trips on a window drag at sub-pixel sizes", () => {
        const g = guarded();
        play(
            g,
            () => 400,
            600,
            (i) => 300 + 200 * Math.sin((i / 60) * 0.7) + i * 1e-3
        );
        expect(g.ro.tripped).toBe(false);
        expect(g.delivered).toHaveLength(600);
    });

    it("never trips on a whole-pixel wiggle across 30px — many sizes revisited", () => {
        // A splitter dragged back and forth, snapped to whole pixels: every
        // size comes round again, but there are thirty of them.
        const g = guarded();
        const wiggle = (i: number) => 300 + Math.abs((i % 60) - 30);
        play(g, () => 400, 600, wiggle);
        expect(g.ro.tripped).toBe(false);
    });

    it("never trips on an accordion opened and closed twice a second", () => {
        // Whole-pixel heights animated 0 → 240 → 0 over 500ms, again and
        // again: every height revisited on the way back, all of them distinct.
        const g = guarded();
        const accordion = (i: number) => {
            const t = i % 30;
            return Math.round((t < 15 ? t : 30 - t) * 16);
        };
        play(g, accordion, 600);
        expect(g.ro.tripped).toBe(false);
    });

    it("forgets revisits older than the window: a slow toggle never trips", () => {
        const g = guarded();
        for (let i = 0; i < 400; i++) {
            g.fake.deliver([g.el, 320, i % 2 ? 200 : 600]);
            clock += 500;
        }
        expect(g.ro.tripped).toBe(false);
    });

    it("counts each element on its own: two elements toggling slowly never add up", () => {
        // Each element flips between two sizes, 20 revisits a second apiece:
        // 40 between them, under the bar for either.
        const g = guarded();
        const other = document.createElement("div");
        g.ro.observe(other);
        for (let i = 0; i < 200; i++) {
            g.fake.deliver(
                [g.el, 80, i % 2 ? 111 : 112],
                [other, 300, i % 2 ? 40 : 48]
            );
            clock += 50;
        }
        expect(g.ro.tripped).toBe(false);
    });

    it("reports a source once per page load, however many instances trip", () => {
        for (let n = 0; n < 3; n++) {
            const g = guarded("useCardSlotFloor");
            play(g, (i) => (i % 2 ? 111 : 112), 600);
            expect(g.ro.tripped).toBe(true);
        }
        expect(reports).toHaveLength(1);
        expect(warn).toHaveBeenCalledTimes(3);
    });

    it("a sink that throws never reaches the caller", () => {
        const ro = createGuardedResizeObserver("useThrowingSink", () => {}, {
            sink: () => {
                throw new Error("sentry down");
            },
            now: () => clock,
        })!;
        const el = document.createElement("div");
        ro.observe(el);
        const fake = FakeResizeObserver.last!;
        expect(() => {
            for (let i = 0; i < 200; i++) {
                fake.deliver([el, 80, i % 2 ? 111 : 112]);
                clock += FRAME_MS;
            }
        }).not.toThrow();
        expect(ro.tripped).toBe(true);
    });

    it("returns null where the engine has no ResizeObserver", () => {
        globalThis.ResizeObserver =
            undefined as unknown as typeof ResizeObserver;
        expect(createGuardedResizeObserver("useNoEngine", () => {})).toBeNull();
    });
});
