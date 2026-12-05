import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import path from "node:path";
import { Window } from "happy-dom";

/**
 * The occlusion probe's card selector (`scripts/ui-gate/probe.js`) — the
 * `cards` count that feeds `bun run check:ui` and its budgets.
 *
 * Regression for the decorative-art false positive: `img[src*="scryfall"]`
 * also matched `AmbientPageGround`'s random full-bleed background art
 * (`data-ambient-art`, `aria-hidden`) and `FeaturedDeckArt`'s hero splash
 * (`aria-hidden`) — both draw real `cards.scryfall.io` URLs, so every
 * `cards`/`cardsOcc` reading on a surface mounting either component was a
 * coin flip on what the random draw happened to pick that run. Excluding
 * `aria-hidden="true"` (and, redundantly but explicitly, `[data-ambient-art]`)
 * fixes the selector's SEMANTICS — a decorative image is never a card,
 * independent of whether the draw is made deterministic.
 *
 * This runs the actual `probe.js` source (no copy/paraphrase) against a
 * `happy-dom` document via `vm` — the same trick `vitest-environment-happy-dom`
 * uses internally, done by hand here so this file can stay in the `scripts`
 * node project rather than pull the whole file into the `dom` project.
 */

const PROBE_SOURCE = readFileSync(
    path.join(__dirname, "../ui-gate/probe.js"),
    "utf8"
);

/** Evaluate `probe.js` in a fresh happy-dom document and return
 *  `window.__tolariaProbe().cards` for the given `<body>` markup. */
function probeCards(bodyHtml: string) {
    const window = new Window({ url: "http://localhost/" });
    const context = createContext(window as unknown as object);
    window.document.body.innerHTML = bodyHtml;
    runInContext(PROBE_SOURCE, context);
    runInContext("globalThis.__result = window.__tolariaProbe();", context);
    return (window as unknown as { __result: { cards: { n: number } } })
        .__result.cards;
}

describe("check:ui probe — card selector excludes decorative art", () => {
    it("does not count AmbientPageGround's random background art as a card", () => {
        // The exact shape `ambient-page-ground.tsx` renders: `data-ambient-art`
        // AND `aria-hidden="true"` on an `<img>` whose `src` is a genuine
        // `cards.scryfall.io` URL (the rotation pool mixes local frames with
        // hand-picked card art — see `ambient-backgrounds.ts`).
        const cards = probeCards(`
            <div data-ambient-ground aria-hidden="true">
                <img data-ambient-art aria-hidden="true" alt=""
                     src="https://cards.scryfall.io/art_crop/front/a/a/aaaa.jpg?1" />
            </div>
        `);
        expect(cards.n).toBe(0);
    });

    it("does not count FeaturedDeckArt's hero splash as a card", () => {
        // `featured-deck-art.tsx`: `aria-hidden` WITHOUT `data-ambient-art` —
        // the decorative marker the fix must not rely on exclusively.
        const cards = probeCards(`
            <img aria-hidden="true" alt=""
                 src="https://cards.scryfall.io/art_crop/front/b/b/bbbb.jpg?1" />
        `);
        expect(cards.n).toBe(0);
    });

    it("still counts a real card image (no aria-hidden, no data-ambient-art)", () => {
        // The exact shape `card-image.tsx` renders for a real board/hand card:
        // a plain `<img>` with a non-empty `alt` (the card name) and no
        // decorative marker.
        const cards = probeCards(`
            <img alt="Lightning Bolt"
                 src="https://cards.scryfall.io/normal/front/c/c/cccc.jpg?1" />
        `);
        expect(cards.n).toBe(1);
    });

    it("still counts a real card image nested under a non-hidden ancestor", () => {
        // `closest` must not over-match plain ancestors — only ones that are
        // themselves decorative.
        const cards = probeCards(`
            <div class="battlefield">
                <div class="card-slot">
                    <img alt="Grizzly Bears"
                         src="https://cards.scryfall.io/normal/front/d/d/dddd.jpg?1" />
                </div>
            </div>
        `);
        expect(cards.n).toBe(1);
    });

    it("counts a real card alongside decorative art without conflating them", () => {
        const cards = probeCards(`
            <img data-ambient-art aria-hidden="true" alt=""
                 src="https://cards.scryfall.io/art_crop/front/e/e/eeee.jpg?1" />
            <img alt="Counterspell"
                 src="https://cards.scryfall.io/normal/front/f/f/ffff.jpg?1" />
        `);
        expect(cards.n).toBe(1);
    });
});

/**
 * The `occ` vs `reachable` classification (`probe.js`'s `probe()`).
 *
 * happy-dom computes no layout, so the geometry every branch below turns on is
 * stubbed EXPLICITLY — `getBoundingClientRect`, `clientHeight`/`scrollHeight`
 * and `elementFromPoint` — with numbers browser-measured on the real surfaces
 * (see the comments in `probe.js`). That is the point: these are the shapes the
 * lane cannot tell apart from counts alone, pinned as a table rather than
 * re-argued from a screenshot.
 *
 * The table is deliberately symmetric — a probe change proven only in the
 * direction that REMOVES a count is how the instrument rots, since a probe that
 * reports nothing passes every budget:
 *
 *   1. straddling a port's clip edge, band below      -> not occluded  (#2582)
 *   2. entirely outside the port's box                -> reachable     (#2582)
 *   3. fully inside the port, under a fixed overlay   -> occluded
 *   4. PARTLY clipped by the port, under that overlay -> occluded      (#2619 r3)
 *   5. covered from within its own scroller           -> occluded
 *   6. `position: fixed`, no port, under the overlay  -> occluded      (#2619 r3)
 *   7. off-screen with nothing able to scroll it      -> stranded
 *   8. `position: fixed` in a `translate`-ed ancestor  -> reachable     (#11846)
 *      inside the page scroller, below the fold
 *   9. viewport-anchored `position: fixed`, off-screen -> stranded      (#11846)
 */
interface StubRect {
    left: number;
    top: number;
    width: number;
    height: number;
}

function fullRect(r: StubRect) {
    return {
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
        right: r.left + r.width,
        bottom: r.top + r.height,
        x: r.left,
        y: r.top,
        toJSON() {},
    };
}

function probeCtrls(opts: {
    vw: number;
    vh: number;
    html: string;
    rects: Record<string, StubRect>;
    /** Elements whose own box is a scroll port: id → [clientHeight, scrollHeight]. */
    scrollers?: Record<string, [number, number]>;
    /** What `elementFromPoint` returns, as an element id (`null` = nothing). */
    hit: (x: number, y: number) => string | null;
}) {
    const window = new Window({ url: "http://localhost/" });
    const context = createContext(window as unknown as object);
    const doc = window.document;
    doc.body.innerHTML = opts.html;

    Object.defineProperty(window, "innerWidth", { value: opts.vw });
    Object.defineProperty(window, "innerHeight", { value: opts.vh });

    for (const [id, r] of Object.entries(opts.rects)) {
        const el = doc.getElementById(id)!;
        el.getBoundingClientRect = () => fullRect(r) as never;
    }
    for (const [id, [clientHeight, scrollHeight]] of Object.entries(
        opts.scrollers ?? {}
    )) {
        const el = doc.getElementById(id)!;
        Object.defineProperty(el, "clientHeight", {
            value: clientHeight,
            configurable: true,
        });
        Object.defineProperty(el, "scrollHeight", {
            value: scrollHeight,
            configurable: true,
        });
    }
    doc.elementFromPoint = ((x: number, y: number) => {
        const id = opts.hit(x, y);
        return id === null ? null : doc.getElementById(id);
    }) as never;

    runInContext(PROBE_SOURCE, context);
    runInContext("globalThis.__result = window.__tolariaProbe();", context);
    return (
        window as unknown as {
            __result: {
                ctrls: { occ: number; reachable: number; stranded: number };
            };
        }
    ).__result.ctrls;
}

/** The lobby's shape at 390x844x3 with issue #2582's bottom nav mounted:
 *  `<main>` 0-788 (scrolls, 2184 of content), the nav 788-844, and a control
 *  straddling `<main>`'s clip edge — browser-measured `Your Events (all)`,
 *  y 773-817, centre 795. */
const BOTTOM_NAV_HTML = `
    <div id="root">
        <main id="port" style="overflow-y:auto">
            <div id="page"><button id="btn">Your Events (all)</button></div>
        </main>
        <nav id="nav"></nav>
    </div>
`;

describe("check:ui probe — occ vs reachable across a scroll port's edge", () => {
    it("does not score a control straddling <main>'s clip edge as occluded when a band sits below it", () => {
        const ctrls = probeCtrls({
            vw: 390,
            vh: 844,
            html: BOTTOM_NAV_HTML,
            rects: {
                port: { left: 0, top: 0, width: 390, height: 788 },
                nav: { left: 0, top: 788, width: 390, height: 56 },
                btn: { left: 49, top: 773, width: 148, height: 44 },
            },
            scrollers: { port: [788, 2184] },
            // Positional, because the whole finding is WHERE the probe tests.
            // The raw centre (123, 795) lands in the nav's band, which is why
            // the pre-#2582 viewport-only test called this occluded; the
            // button's visible strip inside `<main>` is y 773-787, and its
            // intersection centre (123, 780) is the button itself.
            hit: (_x, y) => (y >= 788 ? "nav" : "btn"),
        });
        expect(ctrls.occ).toBe(0);
        expect(ctrls.reachable).toBe(0);
        expect(ctrls.stranded).toBe(0);
    });

    it("scores a control lying entirely outside its scroller's box as reachable", () => {
        // The deck-builder half of the same false positive: the `Delete column
        // MV n` buttons sit past the RIGHT edge of the horizontal card-pile
        // strip (browser-measured @1180x820x2: button left 1153, port right
        // 1080). Nothing of the button is painted, so there is nothing to
        // occlude — one horizontal gesture brings it back, which is what
        // `reachable` means.
        const ctrls = probeCtrls({
            vw: 1180,
            vh: 820,
            html: `
                <div id="root">
                    <div id="port" style="overflow-x:auto;overflow-y:auto">
                        <div id="strip"><button id="btn">Delete column MV 3</button></div>
                    </div>
                </div>
            `,
            rects: {
                port: { left: 0, top: 200, width: 1080, height: 300 },
                btn: { left: 1153, top: 260, width: 40, height: 40 },
            },
            scrollers: { port: [300, 900] },
            // Never consulted: with an empty intersection the probe must not
            // hit-test at all. Returning the port would score `occ` if it did.
            hit: () => "port",
        });
        expect(ctrls.reachable).toBe(1);
        expect(ctrls.occ).toBe(0);
        expect(ctrls.stranded).toBe(0);
    });

    it("still scores a control as occluded when something genuinely paints over it", () => {
        // The overlay shape: a `position: fixed` scrim does NOT shrink
        // `<main>`'s box, so the button is fully inside the port's window and
        // the hit test still runs. This is the assertion that keeps the fix
        // above from being a blanket amnesty for anything in a scroller.
        const ctrls = probeCtrls({
            vw: 390,
            vh: 844,
            html: `
                <div id="root">
                    <main id="port" style="overflow-y:auto">
                        <div id="page"><button id="btn">Confirm</button></div>
                    </main>
                    <div id="scrim"></div>
                </div>
            `,
            rects: {
                port: { left: 0, top: 0, width: 390, height: 844 },
                scrim: { left: 0, top: 0, width: 390, height: 844 },
                btn: { left: 49, top: 400, width: 148, height: 44 },
            },
            scrollers: { port: [844, 2184] },
            hit: () => "scrim",
        });
        expect(ctrls.occ).toBe(1);
        expect(ctrls.reachable).toBe(0);
    });

    it("scores a control PARTIALLY clipped by its port and covered by an overlay as occluded", () => {
        // The shape a raw-centre port clip loses, and the reason the hit test
        // uses the centre of the VISIBLE INTERSECTION instead. Browser-measured
        // on `design-system-dialog` @1440x900x2 with the GameDialog demo open:
        // `<main>` starts at y=92, Cancel is [543,76,606,106] and Confirm is
        // [614,76,687,106] — 14px of each is painted below the port's top edge
        // and covered by the modal scrim (`elementFromPoint` there returns
        // `DIV.z-modal fixed inset-0`), while their raw centres (y=91) sit 1px
        // ABOVE the port. Raw-centre scores both `reachable`; the intersection
        // centre (y=99) lands on the painted strip and scores both `occ`.
        //
        // It is not a `ctrlsOcc` nicety: the identical geometry on a card image
        // — half-clipped by its scroll port, covered by an overlay — is exactly
        // what `cardsOcc 0`, a HARD floor of this lane, exists to catch.
        const ctrls = probeCtrls({
            vw: 1440,
            vh: 900,
            html: `
                <div id="root">
                    <main id="port" style="overflow-y:auto">
                        <div id="page">
                            <button id="cancel">Cancel</button>
                            <button id="confirm">Confirm</button>
                        </div>
                    </main>
                    <div id="scrim"></div>
                </div>
            `,
            rects: {
                port: { left: 0, top: 92, width: 1440, height: 808 },
                scrim: { left: 0, top: 0, width: 1440, height: 900 },
                cancel: { left: 543, top: 76, width: 63, height: 30 },
                confirm: { left: 614, top: 76, width: 73, height: 30 },
            },
            scrollers: { port: [808, 2400] },
            // Nothing paints above y=92 except the scrim, and the scrim covers
            // the whole viewport: any point either button still shows through
            // hits the scrim.
            hit: () => "scrim",
        });
        expect(ctrls.occ).toBe(2);
        expect(ctrls.reachable).toBe(0);
    });

    it("scores a control covered WITHIN its own scroller as occluded", () => {
        // Occlusion that has nothing to do with the port's edges: a sticky
        // header painting over a row of the very scroller it lives in. The
        // geometric branch covers it, but it is the case the port clip could
        // most plausibly have broken, so it is written down rather than
        // assumed.
        const ctrls = probeCtrls({
            vw: 390,
            vh: 844,
            html: `
                <div id="root">
                    <main id="port" style="overflow-y:auto">
                        <div id="sticky"></div>
                        <div id="page"><button id="btn">Row action</button></div>
                    </main>
                </div>
            `,
            rects: {
                port: { left: 0, top: 0, width: 390, height: 844 },
                sticky: { left: 0, top: 0, width: 390, height: 120 },
                // Fully inside the port, fully inside the viewport — and
                // entirely under the sticky header.
                btn: { left: 49, top: 60, width: 148, height: 44 },
            },
            scrollers: { port: [844, 2184] },
            hit: () => "sticky",
        });
        expect(ctrls.occ).toBe(1);
        expect(ctrls.reachable).toBe(0);
        expect(ctrls.stranded).toBe(0);
    });

    it("gives a position:fixed control no scroll port, so an overlay over it still scores occluded", () => {
        // `scrollPort` walks `parentElement`, and a fixed control can be nested
        // inside a scroller it is not laid out in — it is positioned against
        // the VIEWPORT, so the scroller's box neither clips it nor moves it.
        // Taking that box as its window would clip the hit test to a rectangle
        // the control does not live in and score it `reachable` while it is
        // painted in plain sight under an overlay. `Report a bug` is the app's
        // one fixed control today; this pins the rule before a second one
        // lands.
        const ctrls = probeCtrls({
            vw: 390,
            vh: 844,
            html: `
                <div id="root">
                    <main id="port" style="overflow-y:auto">
                        <div id="page">
                            <button id="btn" style="position:fixed">Report a bug</button>
                        </div>
                    </main>
                    <div id="scrim"></div>
                </div>
            `,
            rects: {
                // The scroller's box stops at 300; the fixed button paints at
                // 780-824, well outside it, and the scrim covers everything.
                port: { left: 0, top: 0, width: 390, height: 300 },
                scrim: { left: 0, top: 0, width: 390, height: 844 },
                btn: { left: 300, top: 780, width: 80, height: 44 },
            },
            scrollers: { port: [300, 2184] },
            hit: () => "scrim",
        });
        expect(ctrls.occ).toBe(1);
        expect(ctrls.reachable).toBe(0);
        expect(ctrls.stranded).toBe(0);
    });

    it("gives a control inside a position:fixed OVERLAY no scroll port either", () => {
        // The ancestor form of the case above, and the one that is live rather
        // than hypothetical: every modal in this app is a
        // `div.z-modal.fixed.inset-0` rendered INSIDE `<main>`, and `<main>` is
        // the scroller. The dialog's own buttons are static children of that
        // fixed wrapper, so `parentElement` walks straight past it into a
        // scroller whose box does not clip them.
        const ctrls = probeCtrls({
            vw: 390,
            vh: 844,
            html: `
                <div id="root">
                    <main id="port" style="overflow-y:auto">
                        <div id="modal" style="position:fixed">
                            <div id="panel"><button id="btn">Confirm</button></div>
                        </div>
                    </main>
                    <div id="over"></div>
                </div>
            `,
            rects: {
                port: { left: 0, top: 0, width: 390, height: 300 },
                modal: { left: 0, top: 0, width: 390, height: 844 },
                over: { left: 0, top: 0, width: 390, height: 844 },
                // Painted at 500-544 — far outside the scroller's 0-300 box,
                // and not clipped by it, because the wrapper is fixed.
                btn: { left: 49, top: 500, width: 148, height: 44 },
            },
            scrollers: { port: [300, 2184] },
            hit: () => "over",
        });
        expect(ctrls.occ).toBe(1);
        expect(ctrls.reachable).toBe(0);
        expect(ctrls.stranded).toBe(0);
    });

    it("still uses a scroller nested INSIDE a fixed overlay as the port", () => {
        // The stopping rule must not overshoot: a scroller below the fixed box
        // (a modal with its own scrolling body) does clip its descendants, and
        // the walk returns it before ever reaching the fixed wrapper.
        const ctrls = probeCtrls({
            vw: 390,
            vh: 844,
            html: `
                <div id="root">
                    <div id="modal" style="position:fixed">
                        <div id="body" style="overflow-y:auto">
                            <div id="list"><button id="btn">Row 40</button></div>
                        </div>
                    </div>
                </div>
            `,
            rects: {
                modal: { left: 0, top: 100, width: 390, height: 400 },
                body: { left: 0, top: 140, width: 390, height: 300 },
                // Scrolled below the modal body's own fold: still on the
                // viewport, but the body's box does not show it.
                btn: { left: 49, top: 460, width: 148, height: 44 },
            },
            scrollers: { body: [300, 1200] },
            hit: () => "modal",
        });
        expect(ctrls.reachable).toBe(1);
        expect(ctrls.occ).toBe(0);
        expect(ctrls.stranded).toBe(0);
    });

    it("still scores a control with no scrollable ancestor as stranded", () => {
        // Off-screen with nothing that can scroll it back: unreachable by any
        // gesture, the floor the lane holds at 0.
        const ctrls = probeCtrls({
            vw: 390,
            vh: 844,
            html: `<div id="root"><button id="btn">Ghost</button></div>`,
            rects: { btn: { left: 49, top: 1200, width: 148, height: 44 } },
            hit: () => null,
        });
        expect(ctrls.stranded).toBe(1);
        expect(ctrls.reachable).toBe(0);
        expect(ctrls.occ).toBe(0);
    });
});

/** The shared Slider's shape (issue #11846): `<main>` scrolls, a base-ui
 *  thumb is positioned with `translate: -50% -50%`, and inside it sits the
 *  real `role="slider"` input, visually hidden with `position: fixed`. The
 *  thumb is the input's containing block, so the input scrolls with the page.
 *  Placed below the 844px fold. */
function sliderThumbCtrls(thumbStyle: string) {
    return probeCtrls({
        vw: 390,
        vh: 844,
        html: `
            <div id="root">
                <main id="port" style="overflow-y:auto">
                    <div id="page">
                        <div id="thumb" style="position:absolute;${thumbStyle}">
                            <input id="btn" type="range" style="position:fixed" />
                        </div>
                    </div>
                </main>
            </div>
        `,
        rects: {
            port: { left: 0, top: 0, width: 390, height: 844 },
            thumb: { left: 180, top: 1500, width: 16, height: 16 },
            btn: { left: 180, top: 1500, width: 16, height: 16 },
        },
        scrollers: { port: [844, 2400] },
        hit: () => null,
    });
}

describe("check:ui probe — a fixed box's containing block is not always the viewport (issue #11846)", () => {
    it("scores a fixed input inside a translate-ed Slider thumb, below the fold, as reachable", () => {
        const ctrls = sliderThumbCtrls("translate:-50% -50%");
        expect(ctrls.reachable).toBe(1);
        expect(ctrls.stranded).toBe(0);
        expect(ctrls.occ).toBe(0);
    });

    it.each([
        "transform:translateX(1px)",
        "rotate:10deg",
        "scale:2",
        "perspective:100px",
        "transform-style:preserve-3d",
        "offset-path:path('M0 0 H10')",
        "filter:blur(1px)",
        "backdrop-filter:blur(2px)",
        "will-change:transform",
        "will-change:opacity, translate",
        "will-change:filter",
        "will-change:offset-path",
        "contain:paint",
        "contain:layout",
        "contain:strict",
        "contain:content",
        "container-type:inline-size",
        "content-visibility:auto",
    ])(
        "treats an ancestor with %s as the fixed box's containing block",
        (style) => {
            const ctrls = sliderThumbCtrls(style);
            expect(ctrls.reachable).toBe(1);
            expect(ctrls.stranded).toBe(0);
        }
    );

    it.each([
        "",
        "transform:none",
        "will-change:opacity",
        "contain:style",
        "container-type:normal",
    ])(
        "keeps a fixed box viewport-anchored under an ancestor with '%s'",
        (style) => {
            const ctrls = sliderThumbCtrls(style);
            expect(ctrls.stranded).toBe(1);
            expect(ctrls.reachable).toBe(0);
        }
    );

    it("still scores a viewport-anchored fixed control off-screen as stranded, scroller or not", () => {
        // No ancestor establishes a containing block: the control is laid out
        // against the viewport, and scrolling `<main>` never moves it back.
        const ctrls = probeCtrls({
            vw: 390,
            vh: 844,
            html: `
                <div id="root">
                    <main id="port" style="overflow-y:auto">
                        <div id="page">
                            <button id="btn" style="position:fixed">Ghost</button>
                        </div>
                    </main>
                </div>
            `,
            rects: {
                port: { left: 0, top: 0, width: 390, height: 844 },
                btn: { left: 49, top: 1200, width: 148, height: 44 },
            },
            scrollers: { port: [844, 2400] },
            hit: () => null,
        });
        expect(ctrls.stranded).toBe(1);
        expect(ctrls.reachable).toBe(0);
        expect(ctrls.occ).toBe(0);
    });

    it("resumes the walk AT the containing block, so a scroller there clips and moves the fixed box", () => {
        // The containing block itself is the scroller: the walk must test it,
        // not skip to its parent (which here cannot scroll at all).
        const ctrls = probeCtrls({
            vw: 390,
            vh: 844,
            html: `
                <div id="root">
                    <div id="pane" style="overflow-y:auto;transform:translateZ(0)">
                        <button id="btn" style="position:fixed">Row 40</button>
                    </div>
                </div>
            `,
            rects: {
                pane: { left: 0, top: 100, width: 390, height: 300 },
                // On the viewport, but below the pane's own box.
                btn: { left: 49, top: 460, width: 148, height: 44 },
            },
            scrollers: { pane: [300, 1200] },
            hit: () => "pane",
        });
        expect(ctrls.reachable).toBe(1);
        expect(ctrls.occ).toBe(0);
        expect(ctrls.stranded).toBe(0);
    });
});

/**
 * The `zero` Floor counts a box-less element that is ON the page, never one the
 * responsive CSS took out of layout (issue #3645). Symmetric: an undisplayed
 * control reads zero, a displayed 0x0 control still reads one — a probe that
 * stopped counting `zero` at all would pass the first case alone.
 */
describe("check:ui probe — zero counts displayed box-less elements only", () => {
    const zeroRect = { left: 0, top: 0, width: 0, height: 0 };
    const zeroOf = (html: string, ids: string[]) =>
        (
            probeCtrls({
                vw: 1440,
                vh: 900,
                html,
                rects: Object.fromEntries(ids.map((id) => [id, zeroRect])),
                hit: () => null,
            }) as unknown as { zero: number }
        ).zero;

    it("does not count a control hidden by display:none on an ancestor or itself", () => {
        // `SaveDeckBar`'s short-viewport twins at a roomy viewport: a
        // `hidden short-viewport:inline-flex` wrapper around a popover
        // trigger, and a `Button` carrying the same classes itself.
        expect(
            zeroOf(
                `<form>
                    <span style="display:none"><button id="wrapped">Stats</button></span>
                    <button id="own" style="display:none">← Back to Event</button>
                </form>`,
                ["wrapped", "own"]
            )
        ).toBe(0);
    });

    it("still counts a displayed control with no box", () => {
        expect(
            zeroOf(
                `<form><span><button id="collapsed">Done</button></span></form>`,
                ["collapsed"]
            )
        ).toBe(1);
    });

    it("does not count a headless checkbox's hidden form proxy (issue #4423)", () => {
        // `@base-ui/react`'s Checkbox: the visible plate is a `role=checkbox`
        // span, and the native `<input>` behind it is 1px, out of the
        // accessibility tree AND the tab order.
        expect(
            zeroOf(
                `<form><input id="proxy" type="checkbox" aria-hidden="true" tabindex="-1" /></form>`,
                ["proxy"]
            )
        ).toBe(0);
    });

    it("still counts an aria-hidden control that stays in the tab order", () => {
        // Half the pair is not enough: a hidden control a keyboard can still
        // land on is the defect, not the proxy.
        expect(
            zeroOf(
                `<form><input id="trap" type="checkbox" aria-hidden="true" /></form>`,
                ["trap"]
            )
        ).toBe(1);
    });
});

/**
 * The square-corner check (`cardsSquareN`, ADR 0103 §7 / issue #2724).
 *
 * A card that has lost its `--card-radius` shows page background inside its own
 * rectangle, and EVERY other counter in this probe reads clean on it: the image
 * is present, correctly sized, unoccluded, reachable. Only the shape is wrong,
 * which is precisely what happy-dom cannot see and what a screenshot reads past.
 *
 * The check walks the card's own box chain (the image plus any ancestor with
 * the SAME box) and takes the largest corner radius on an element that actually
 * clips to it, then compares it against a FRACTION of the card's width — the
 * token is a fraction, so the check has to be one too, or a fixed radius that
 * looks right on one card size passes on every other.
 *
 * Symmetric on purpose: a check proven only in the direction that reports
 * NOTHING passes every budget and measures nothing.
 *
 * Geometry is stubbed exactly as the `occ`/`reachable` table above stubs its
 * own; radii come from INLINE styles, so happy-dom's `getComputedStyle` (which
 * evaluates no stylesheet) resolves them. Longhand rather than the
 * `border-radius` shorthand for the same reason — a real browser expands it,
 * happy-dom may not, and the shorthand is not what is under test here.
 */
function probeCorners(opts: {
    vw: number;
    vh: number;
    html: string;
    rects: Record<string, StubRect>;
}) {
    const window = new Window({ url: "http://localhost/" });
    const context = createContext(window as unknown as object);
    const doc = window.document;
    doc.body.innerHTML = opts.html;

    Object.defineProperty(window, "innerWidth", { value: opts.vw });
    Object.defineProperty(window, "innerHeight", { value: opts.vh });

    for (const [id, r] of Object.entries(opts.rects)) {
        const el = doc.getElementById(id)!;
        el.getBoundingClientRect = () => fullRect(r) as never;
    }
    doc.elementFromPoint = (() => null) as never;

    runInContext(PROBE_SOURCE, context);
    runInContext("globalThis.__result = window.__tolariaProbe();", context);
    return (
        window as unknown as {
            __result: { cardsSquareN: number; cardsSquare: { r: number }[] };
        }
    ).__result;
}

/** The card's own box, browser-measured at 390x844x3 on the deck-detail pile —
 *  the size the FIRST version of this check got wrong. */
const CARD_RECT: StubRect = { left: 200, top: 300, width: 78, height: 109 };

/** One card image, with the radius wherever the caller puts it. */
function cardHtml(opts: { imgStyle?: string; wrapStyle?: string }) {
    return `
        <div id="board">
            <div id="sizer" style="${opts.wrapStyle ?? ""}">
                <img id="card" alt="Mountain"
                     style="${opts.imgStyle ?? ""}"
                     src="https://cards.scryfall.io/normal/front/b/d/bd.jpg" />
            </div>
        </div>
    `;
}

describe("check:ui probe — square-corner check (issue #2724)", () => {
    it("does not flag a card clipped to the proportional corner by its wrapper", () => {
        // The shipped shape: `card-image.tsx`'s `card-corner overflow-hidden`
        // box around the art. 4.8% of 78px is 3.74px.
        const r = probeCorners({
            vw: 390,
            vh: 844,
            html: cardHtml({
                wrapStyle: "border-top-left-radius: 4.8%; overflow: hidden;",
            }),
            rects: { card: CARD_RECT, sizer: CARD_RECT },
        });
        expect(r.cardsSquareN).toBe(0);
    });

    it("does not flag a card carrying the radius on the image itself", () => {
        // `card-back.tsx` and `peek-panel.tsx` are self-clipping — the radius
        // is on the `<img>`, with no `overflow-hidden` wrapper at all.
        const r = probeCorners({
            vw: 390,
            vh: 844,
            html: cardHtml({ imgStyle: "border-top-left-radius: 4.8%;" }),
            rects: { card: CARD_RECT, sizer: CARD_RECT },
        });
        expect(r.cardsSquareN).toBe(0);
    });

    it("flags a card with no radius anywhere on its own box", () => {
        const r = probeCorners({
            vw: 390,
            vh: 844,
            html: cardHtml({ wrapStyle: "overflow: hidden;" }),
            rects: { card: CARD_RECT, sizer: CARD_RECT },
        });
        expect(r.cardsSquareN).toBe(1);
        expect(r.cardsSquare[0]!.r).toBe(0);
    });

    it("flags a FIXED radius that is too small a fraction of the card", () => {
        // `rounded-sm` (2px) on a 78px card is 2.6%, just over the floor — but
        // on the 244px `not-found` card or a 180px preview it is 0.8%, and the
        // corner visibly disappears. This is the size-dependence the token
        // exists to remove, so the check is a fraction, not a length.
        const big: StubRect = { left: 0, top: 0, width: 244, height: 341 };
        const r = probeCorners({
            vw: 1440,
            vh: 900,
            html: cardHtml({
                wrapStyle: "border-top-left-radius: 2px; overflow: hidden;",
            }),
            rects: { card: big, sizer: big },
        });
        expect(r.cardsSquareN).toBe(1);
        expect(r.cardsSquare[0]!.r).toBe(2);
    });

    it("ignores a radius on an ancestor that does NOT clip to it", () => {
        // A rounded wrapper with `overflow: visible` does not shape the square
        // art inside it — the art paints straight over the corner. Counting it
        // would let exactly the bug this check is for pass.
        const r = probeCorners({
            vw: 390,
            vh: 844,
            html: cardHtml({
                wrapStyle: "border-top-left-radius: 4.8%; overflow: visible;",
            }),
            rects: { card: CARD_RECT, sizer: CARD_RECT },
        });
        expect(r.cardsSquareN).toBe(1);
    });

    it("accepts paint containment as the clip, like CardImage's own box", () => {
        // `card-image.tsx` sets `contain: paint` inline on the same box as its
        // `overflow-hidden`; either one is a real clip.
        const r = probeCorners({
            vw: 390,
            vh: 844,
            html: cardHtml({
                wrapStyle:
                    "border-top-left-radius: 4.8%; overflow: visible; contain: paint;",
            }),
            rects: { card: CARD_RECT, sizer: CARD_RECT },
        });
        expect(r.cardsSquareN).toBe(0);
    });

    it("does not flag a preview ART CROP marked data-card-face=art (issue #4423)", () => {
        // The Inspect overlay's shape: a full-width `art_crop` strip inside a
        // rounded panel. Its corners are the panel's, never `--card-radius`.
        const r = probeCorners({
            vw: 390,
            vh: 844,
            html: `
                <div id="sizer" style="overflow: hidden;">
                    <img id="card" alt="Lightning Bolt" data-card-face="art"
                         src="https://cards.scryfall.io/art_crop/front/a.jpg" />
                </div>
            `,
            rects: { card: CARD_RECT, sizer: CARD_RECT },
        });
        expect(r.cardsSquareN).toBe(0);
    });

    it("still flags a square card marked as a PRINTED face", () => {
        const r = probeCorners({
            vw: 390,
            vh: 844,
            html: `
                <div id="sizer" style="overflow: hidden;">
                    <img id="card" alt="Mountain" data-card-face="printed"
                         src="https://cards.scryfall.io/normal/front/a.jpg" />
                </div>
            `,
            rects: { card: CARD_RECT, sizer: CARD_RECT },
        });
        expect(r.cardsSquareN).toBe(1);
    });

    it("ignores a radius on an ancestor that is a DIFFERENT box", () => {
        // A rounded page panel two levels up is not this card's corner. Walking
        // past the card's own box is how a check like this quietly stops
        // measuring anything.
        const r = probeCorners({
            vw: 390,
            vh: 844,
            html: `
                <div id="panel" style="border-top-left-radius: 16px; overflow: hidden;">
                    <div id="sizer" style="overflow: hidden;">
                        <img id="card" alt="Mountain"
                             src="https://cards.scryfall.io/a.jpg" />
                    </div>
                </div>
            `,
            rects: {
                card: CARD_RECT,
                sizer: CARD_RECT,
                panel: { left: 0, top: 0, width: 390, height: 844 },
            },
        });
        expect(r.cardsSquareN).toBe(1);
    });
});

/**
 * The tap-target scan (`smallN`) — issue #3320.
 *
 * It used to cull on the VERTICAL viewport band alone (`r.bottom < 0 ||
 * r.top > H`), so nothing removed a control scrolled out SIDEWAYS, and nothing
 * removed one clipped away by its own scroller. On the lobby's `overflow-x-auto`
 * "Your decks" shelf — one uncapped tile per deck — that meant the count grew
 * with the account's deck count: re-recorded at 22, 83, 84 and 85 on trees that
 * never touched the lobby, and 85 -> 79 from deleting five leaked fixture decks
 * with no code change at all.
 *
 * Symmetric on purpose, exactly like the occlusion table above: a probe change
 * proven only in the direction that REMOVES a count is how the instrument rots.
 */
function probeWith(opts: {
    vw: number;
    vh: number;
    html: string;
    rects: Record<string, StubRect>;
    /** Elements whose own box is a scroll port: id → the four scroll metrics. */
    scrollers?: Record<
        string,
        {
            clientWidth: number;
            scrollWidth: number;
            clientHeight: number;
            scrollHeight: number;
        }
    >;
}) {
    const window = new Window({ url: "http://localhost/" });
    const context = createContext(window as unknown as object);
    const doc = window.document;
    doc.body.innerHTML = opts.html;

    Object.defineProperty(window, "innerWidth", { value: opts.vw });
    Object.defineProperty(window, "innerHeight", { value: opts.vh });

    for (const [id, r] of Object.entries(opts.rects)) {
        const el = doc.getElementById(id)!;
        el.getBoundingClientRect = () => fullRect(r) as never;
    }
    for (const [id, m] of Object.entries(opts.scrollers ?? {})) {
        const el = doc.getElementById(id)!;
        for (const [k, v] of Object.entries(m)) {
            Object.defineProperty(el, k, { value: v, configurable: true });
        }
    }
    doc.elementFromPoint = (() => null) as never;

    runInContext(PROBE_SOURCE, context);
    runInContext("globalThis.__result = window.__tolariaProbe();", context);
    return (window as unknown as { __result: ProbeShape }).__result;
}

/** The slice of `__tolariaProbe()`'s return these tests read. */
interface ProbeShape {
    smallN: number;
    ctrls: { n: number };
    shellBand: { mounted: boolean; excluded: number };
}

/** `probeWith` narrowed to the tap-target count, which is all the scroll-port
 *  table below asserts on. */
function probeSmall(opts: Parameters<typeof probeWith>[0]): number {
    return probeWith(opts).smallN;
}

/** The lobby's deck shelf: a horizontal `overflow-x-auto` strip 1200px wide
 *  holding far more content than fits, with ONE sub-44px control in it. The
 *  control's own box is what moves between the two cases below. */
const SHELF_HTML = `
    <div id="root">
        <div id="shelf" style="overflow-x:auto">
            <div id="strip"><button id="btn">More actions</button></div>
        </div>
    </div>
`;

const SHELF_SCROLLER = {
    shelf: {
        clientWidth: 1200,
        scrollWidth: 9000,
        clientHeight: 120,
        scrollHeight: 120,
    },
};

describe("check:ui probe — tap targets are culled by their scroll port (issue #3320)", () => {
    it("does not count a sub-44px control scrolled out of a horizontal strip", () => {
        // The 47th deck tile: its box sits far to the right of the shelf's own
        // 0-1200 window, so no user at this viewport can see or tap it.
        expect(
            probeSmall({
                vw: 1440,
                vh: 900,
                html: SHELF_HTML,
                rects: {
                    shelf: { left: 0, top: 200, width: 1200, height: 120 },
                    strip: { left: 0, top: 200, width: 9000, height: 120 },
                    btn: { left: 5200, top: 210, width: 24, height: 24 },
                },
                scrollers: SHELF_SCROLLER,
            })
        ).toBe(0);
    });

    it("still counts the same control when it is inside the strip's window", () => {
        // The direction that keeps the instrument honest: identical markup,
        // identical 24x24 box, moved into view. Real debt, still measured.
        expect(
            probeSmall({
                vw: 1440,
                vh: 900,
                html: SHELF_HTML,
                rects: {
                    shelf: { left: 0, top: 200, width: 1200, height: 120 },
                    strip: { left: 0, top: 200, width: 9000, height: 120 },
                    btn: { left: 300, top: 210, width: 24, height: 24 },
                },
                scrollers: SHELF_SCROLLER,
            })
        ).toBe(1);
    });

    it("still counts a sub-44px control with no scroll port at all", () => {
        expect(
            probeSmall({
                vw: 1440,
                vh: 900,
                html: `<div id="root"><button id="btn">x</button></div>`,
                rects: {
                    root: { left: 0, top: 0, width: 1440, height: 900 },
                    btn: { left: 10, top: 10, width: 24, height: 24 },
                },
            })
        ).toBe(1);
    });

    it("still culls a control below the viewport fold (the pre-existing vertical case)", () => {
        expect(
            probeSmall({
                vw: 1440,
                vh: 900,
                html: `<div id="root"><button id="btn">x</button></div>`,
                rects: {
                    root: { left: 0, top: 0, width: 1440, height: 4000 },
                    btn: { left: 10, top: 2400, width: 24, height: 24 },
                },
            })
        ).toBe(0);
    });

    it("counts a control only PARTLY inside its port — one visible pixel is tappable", () => {
        expect(
            probeSmall({
                vw: 1440,
                vh: 900,
                html: SHELF_HTML,
                rects: {
                    shelf: { left: 0, top: 200, width: 1200, height: 120 },
                    strip: { left: 0, top: 200, width: 9000, height: 120 },
                    // Straddles the shelf's right edge: 1190-1214.
                    btn: { left: 1190, top: 210, width: 24, height: 24 },
                },
                scrollers: SHELF_SCROLLER,
            })
        ).toBe(1);
    });
});

/**
 * The SHELL RETURN BAND cull (issue #3337).
 *
 * `AppReturnBanner` is mounted by `AppShell` on every route that does not
 * already own the return, and ONLY while the signed-in account has a game or a
 * Limited event in flight. Its one `size="xs"` button measures 101x22, so it
 * cleared neither the 32px `--control-h-fine` nor the 44px
 * `--control-h-coarse` bar and entered `smallN` at all five viewports — as a
 * function of the gate ACCOUNT's state rather than of the tree. `limited-build`
 * moved by exactly +1 everywhere with no `src/` change, and PR #3334 banked it
 * as a permanent ceiling with no note naming it.
 *
 * Symmetric on purpose, like every probe table above: the cull is pinned in the
 * direction that REMOVES a count AND in the one that keeps it, so a selector
 * that stopped matching (a renamed `data-slot`) or one that grew teeth (culling
 * an identical button elsewhere) both go red here rather than silently moving
 * every budget row in the file.
 */
const BAND_BUTTON = '<button id="ret">Return to game</button>';

/** The band's own markup, as `app-return-banner.tsx` renders it: the
 *  `data-slot` this cull addresses, wrapping the button. */
const BAND_HTML = `
    <div id="root">
        <div id="band" data-slot="app-return-banner">
            <span>A game is in progress.</span>
            ${BAND_BUTTON}
        </div>
        <main id="main"><button id="page">Stats</button></main>
    </div>
`;

/** Byte-identical page, with the band's `data-slot` wrapper removed — the same
 *  two buttons, neither of them shell chrome. */
const NO_BAND_HTML = `
    <div id="root">
        <div id="band">
            <span>A game is in progress.</span>
            ${BAND_BUTTON}
        </div>
        <main id="main"><button id="page">Stats</button></main>
    </div>
`;

/** Both buttons sub-44px and fully inside a 1440x900 viewport, so nothing but
 *  the cull can decide whether they are counted. */
const BAND_RECTS = {
    ret: { left: 1200, top: 4, width: 101, height: 22 },
    page: { left: 20, top: 100, width: 54, height: 30 },
};

describe("check:ui probe — the shell return band is culled from every control count (issue #3337)", () => {
    it("does not count the band's Return-to-game button as a tap target", () => {
        const r = probeWith({
            vw: 1440,
            vh: 900,
            html: BAND_HTML,
            rects: BAND_RECTS,
        });
        // Only the page's own control survives.
        expect(r.smallN).toBe(1);
    });

    it("does not count it as a control either — the cull is on `ctrls` itself", () => {
        // `ctrlsZero`/`ctrlsOcc`/`ctrlsStranded` all read the same array, so a
        // cull applied only inside the tap-target loop would leave the band
        // moving three more budgeted numbers.
        const r = probeWith({
            vw: 1440,
            vh: 900,
            html: BAND_HTML,
            rects: BAND_RECTS,
        });
        expect(r.ctrls.n).toBe(1);
    });

    it("reports the band as mounted and says how many controls it took out", () => {
        // The exclusion must never be silent: `index.ts` prints this on both
        // branches, which is what makes a culled control attributable rather
        // than just gone.
        const r = probeWith({
            vw: 1440,
            vh: 900,
            html: BAND_HTML,
            rects: BAND_RECTS,
        });
        expect(r.shellBand).toEqual({ mounted: true, excluded: 1 });
    });

    it("still counts an identical button that is NOT inside the band", () => {
        // The direction that keeps the count. Same markup, same rects, only the
        // `data-slot` gone — both controls are measured, and the run reports no
        // band at all.
        const r = probeWith({
            vw: 1440,
            vh: 900,
            html: NO_BAND_HTML,
            rects: BAND_RECTS,
        });
        expect(r.smallN).toBe(2);
        expect(r.ctrls.n).toBe(2);
        expect(r.shellBand).toEqual({ mounted: false, excluded: 0 });
    });
});

/**
 * The image-quality floor (`cardsSoftN`) — issue #3553.
 *
 * A printed card face whose RESOLVED source is narrower than the slot it paints
 * into, in DEVICE pixels, is soft. Every other counter in this probe reads
 * clean on it: the image is present, correctly boxed, unoccluded, reachable,
 * properly rounded. Only the RESOLVED RENDITION is too small, and the defect
 * self-repairs on a slight window resize — which is why it survived this long
 * and why it cannot be tested anywhere a layout engine does not exist.
 *
 * The check reads `currentSrc` — the candidate the browser actually selected —
 * and looks its published pixel width up in the probe's rendition table. The
 * first implementation read `naturalWidth` and was withdrawn: for a
 * width-descriptor srcset the spec divides `naturalWidth` by the resource's
 * current pixel density (candidateWidth / sizesWidth), so it reports the
 * `sizes` hint back and can never disagree with the markup. That is not a
 * subtlety anyone should have to rediscover from a green run, so the case has
 * its own test below.
 *
 * Symmetric on purpose, and `devicePixelRatio` is stubbed explicitly: the whole
 * quantity is `slot CSS width × dpr`, so a check proven at one dpr has not been
 * proven at all.
 */
function probeSoft(opts: {
    vw: number;
    vh: number;
    dpr: number;
    html: string;
    rects: Record<string, StubRect>;
    /** `currentSrc` per element id — the candidate the browser resolved. Omit
     *  an id to leave it unresolved, which is the not-yet-loaded case. */
    current?: Record<string, string>;
    /** `offsetWidth` per element id, when it must DIFFER from the rect's
     *  width — a rotated (tapped) card is the case that matters. */
    layoutW?: Record<string, number>;
}) {
    const window = new Window({ url: "http://localhost/" });
    const context = createContext(window as unknown as object);
    const doc = window.document;
    doc.body.innerHTML = opts.html;

    Object.defineProperty(window, "innerWidth", { value: opts.vw });
    Object.defineProperty(window, "innerHeight", { value: opts.vh });
    Object.defineProperty(window, "devicePixelRatio", { value: opts.dpr });

    for (const [id, r] of Object.entries(opts.rects)) {
        const el = doc.getElementById(id)!;
        el.getBoundingClientRect = () => fullRect(r) as never;
        // The LAYOUT width, which is what the check reads — see the
        // rotated-card case below for why the two differ and which one is
        // right. Defaults to the rect's width so every test that is not about
        // rotation states one number.
        Object.defineProperty(el, "offsetWidth", {
            configurable: true,
            value: opts.layoutW?.[id] ?? r.width,
        });
    }
    for (const [id, url] of Object.entries(opts.current ?? {})) {
        Object.defineProperty(doc.getElementById(id)!, "currentSrc", {
            value: url,
        });
    }
    doc.elementFromPoint = (() => null) as never;

    runInContext(PROBE_SOURCE, context);
    runInContext("globalThis.__result = window.__tolariaProbe();", context);
    return (
        window as unknown as {
            __result: {
                cardsSoftN: number;
                cardsSoft: { t: string; need: number; have: number }[];
                cardsSoftPending: number;
                cardsSoftUnknown: number;
            };
        }
    ).__result;
}

/** A Scryfall CDN URL for one rendition — the shape `src/lib/images.ts` builds
 *  and the shape the probe parses its variant segment out of. */
function cdn(variant: string) {
    return `https://cards.scryfall.io/${variant}/front/b/d/bd.webp`;
}

/** One printed card face, marked the way every CDN-backed face this app renders
 *  is (`data-card-face="printed"`). `src` is deliberately a DIFFERENT rendition
 *  from the `currentSrc` the tests stub: `src` is the non-responsive fallback,
 *  and a check that read it instead of the resolved candidate would measure the
 *  wrong thing on every real render. */
function faceHtml(id = "card") {
    return `
        <div id="board">
            <img id="${id}" alt="Brainstorm" data-card-face="printed"
                 src="${cdn("grid")}" />
        </div>
    `;
}

describe("check:ui probe — image-quality floor (issue #3553)", () => {
    it("flags the defect as reported: a 180px draft slot resolving thumb 146w", () => {
        // The screenshot on the issue. The pack grid declared `sizes="180px"`
        // but kept `thumb` in the candidate list, and a 2× display needs 360
        // device px — so `thumb`'s 146 real pixels are stretched 2.5×.
        const r = probeSoft({
            vw: 1440,
            vh: 900,
            dpr: 2,
            html: faceHtml(),
            rects: { card: { left: 0, top: 0, width: 180, height: 251 } },
            current: { card: cdn("thumb") },
        });
        expect(r.cardsSoftN).toBe(1);
        expect(r.cardsSoft[0]!.need).toBe(360);
        expect(r.cardsSoft[0]!.have).toBe(146);
    });

    it("holds a 1x bitmap face to its DRAWN box, counts a pending or undecoded one as pending (issue #8321)", () => {
        const html = `
        <div id="board">
            <img id="a" alt="Bolt" data-card-face="printed" src="blob:http://x/1"
                 data-art-src="${cdn("grid")}" />
            <img id="b" alt="Bolt" data-card-face="printed" src="blob:http://x/2"
                 data-art-src="${cdn("grid")}" />
            <img id="c" alt="Bolt" data-card-face="printed" src="data:image/gif;base64,R0lGOD"
                 data-face-pending="" />
            <img id="d" alt="Bolt" data-card-face="printed" src="blob:http://x/3"
                 data-art-src="${cdn("grid")}" />
        </div>`;
        const window = new Window({ url: "http://localhost/" });
        const context = createContext(window as unknown as object);
        const doc = window.document;
        doc.body.innerHTML = html;
        Object.defineProperty(window, "innerWidth", { value: 1440 });
        Object.defineProperty(window, "innerHeight", { value: 900 });
        Object.defineProperty(window, "devicePixelRatio", { value: 1 });
        const stub = (
            id: string,
            rect: StubRect,
            layoutW: number,
            natural: number
        ) => {
            const el = doc.getElementById(id)!;
            el.getBoundingClientRect = () => fullRect(rect) as never;
            Object.defineProperty(el, "offsetWidth", { value: layoutW });
            Object.defineProperty(el, "naturalWidth", { value: natural });
            Object.defineProperty(el, "currentSrc", {
                value: el.getAttribute("src"),
            });
        };
        // a: a 120px slot drawn at scale 0.775 — the bitmap is 93px, the rect 93px.
        stub("a", { left: 0, top: 0, width: 93, height: 130 }, 120, 93);
        // b: the same slot with an 8px bitmap (a transient scale): soft.
        stub("b", { left: 200, top: 0, width: 93, height: 130 }, 120, 8);
        // c: the pending placeholder; d: a bitmap not yet decoded.
        stub("c", { left: 400, top: 0, width: 112, height: 157 }, 112, 1);
        stub("d", { left: 600, top: 0, width: 112, height: 157 }, 112, 0);
        doc.elementFromPoint = (() => null) as never;
        runInContext(PROBE_SOURCE, context);
        runInContext("globalThis.__result = window.__tolariaProbe();", context);
        const r = (
            window as unknown as {
                __result: {
                    cardsSoftN: number;
                    cardsSoftPending: number;
                    cardsSoftUnknown: number;
                    cardsSoft: { have: number; need: number; src: string }[];
                };
            }
        ).__result;
        expect(r.cardsSoftN).toBe(1);
        expect(r.cardsSoft[0]).toMatchObject({
            have: 8,
            need: 93,
            src: "bitmap",
        });
        expect(r.cardsSoftPending).toBe(2);
        expect(r.cardsSoftUnknown).toBe(0);
    });

    it("does not flag a slot whose resolved candidate covers its device width", () => {
        // Same slot, `grid` 488w resolved: 488 >= 360.
        const r = probeSoft({
            vw: 1440,
            vh: 900,
            dpr: 2,
            html: faceHtml(),
            rects: { card: { left: 0, top: 0, width: 180, height: 251 } },
            current: { card: cdn("grid") },
        });
        expect(r.cardsSoftN).toBe(0);
    });

    it("keeps a genuinely small slot on thumb without flagging it", () => {
        // A 64px target chip at 1×: 64 device px, and `thumb`'s 146 covers it
        // comfortably. The floor must not become a blanket upgrade — bytes on
        // small slots are the reason the rendition exists.
        const r = probeSoft({
            vw: 1440,
            vh: 900,
            dpr: 1,
            html: faceHtml(),
            rects: { card: { left: 0, top: 0, width: 64, height: 89 } },
            current: { card: cdn("thumb") },
        });
        expect(r.cardsSoftN).toBe(0);
    });

    it("scales the requirement with devicePixelRatio", () => {
        // The identical 120px CSS slot and the identical `grid` 488w candidate:
        // fine at 3× (360 needed), soft at 5× (600 needed). Nothing about the
        // markup differs between the two — only the display does, which is
        // exactly why a hand-written per-call-site constant cannot hold this.
        const rect = { left: 0, top: 0, width: 120, height: 167 };
        expect(
            probeSoft({
                vw: 1440,
                vh: 900,
                dpr: 3,
                html: faceHtml(),
                rects: { card: rect },
                current: { card: cdn("grid") },
            }).cardsSoftN
        ).toBe(0);
        expect(
            probeSoft({
                vw: 1440,
                vh: 900,
                dpr: 5,
                html: faceHtml(),
                rects: { card: rect },
                current: { card: cdn("grid") },
            }).cardsSoftN
        ).toBe(1);
    });

    it("measures the RESOLVED candidate, not the fallback `src`", () => {
        // The regression that made the first implementation vacuous, in the
        // form it can still come back: reading the element's own `src` (or, as
        // it was, its density-corrected `naturalWidth`) instead of the
        // candidate the browser chose. `faceHtml`'s `src` is `grid` 488w while
        // the resolved candidate here is `thumb` — a check reading `src` calls
        // this clean.
        const r = probeSoft({
            vw: 1440,
            vh: 900,
            dpr: 2,
            html: faceHtml(),
            rects: { card: { left: 0, top: 0, width: 208, height: 290 } },
            current: { card: cdn("thumb") },
        });
        expect(r.cardsSoftN).toBe(1);
        expect(r.cardsSoft[0]!.have).toBe(146);
    });

    it("reports an unresolved face as pending instead of counting it soft", () => {
        // A lazy card below the fold has no candidate yet; counting it would
        // red every run that scrolls.
        const doc = probeSoft({
            vw: 1440,
            vh: 900,
            dpr: 2,
            html: `
                <div id="board">
                    <img id="card" alt="Brainstorm" data-card-face="printed" />
                </div>
            `,
            rects: { card: { left: 0, top: 0, width: 180, height: 251 } },
        });
        expect(doc.cardsSoftN).toBe(0);
        expect(doc.cardsSoftPending).toBe(1);
    });

    it("counts an unknown rendition rather than skipping it", () => {
        // A CDN variant the table does not price is an UNMEASURABLE card face,
        // and this lane's contract is that a coverage hole reds. Skipping it
        // silently is the one outcome that must not happen — that is how a
        // check keeps passing while measuring less and less.
        const r = probeSoft({
            vw: 1440,
            vh: 900,
            dpr: 2,
            html: faceHtml(),
            rects: { card: { left: 0, top: 0, width: 180, height: 251 } },
            current: { card: cdn("some_new_variant") },
        });
        expect(r.cardsSoftN).toBe(0);
        expect(r.cardsSoftUnknown).toBe(1);
    });

    it("ignores an image that is not a printed card face", () => {
        // The art / art_crop preview pipeline is a different rendition family
        // with a different aspect ratio, out of scope per the issue — and a
        // decorative full-bleed background is not a card at all. The first
        // carries no marker; the second is excluded as decorative even though
        // it (wrongly) carries one.
        const r = probeSoft({
            vw: 1440,
            vh: 900,
            dpr: 2,
            html: `
                <div id="board">
                    <img id="art" alt="Brainstorm"
                         src="https://cards.scryfall.io/art_crop/front/b/d/bd.jpg" />
                    <img id="ground" alt="" aria-hidden="true" data-ambient-art
                         data-card-face="printed" src="${cdn("thumb")}" />
                </div>
            `,
            rects: {
                art: { left: 0, top: 0, width: 400, height: 320 },
                ground: { left: 0, top: 0, width: 1440, height: 900 },
            },
            current: {
                art: "https://cards.scryfall.io/art_crop/front/b/d/bd.jpg",
                ground: cdn("thumb"),
            },
        });
        expect(r.cardsSoftN).toBe(0);
        expect(r.cardsSoftUnknown).toBe(0);
    });

    it("measures a TAPPED card by its layout width, not its rotated rect", () => {
        // Browser-measured on `game-debug-sheet`: three tapped artifacts read
        // `Sol Ring 93px dec64px needs186 has146 thumb` at every viewport. A
        // tapped permanent is drawn rotated 90°, so `getBoundingClientRect`
        // hands back the AXIS-ALIGNED box of the rotated result — the card's
        // 89px height as its width. The image rotates with its box: its own
        // horizontal axis still spans 64 CSS px of screen, and nothing about
        // its sharpness changed when it tapped. Measuring the rect would have
        // made this ceiling a function of how many permanents happen to be
        // tapped when the lane runs.
        const r = probeSoft({
            vw: 1440,
            vh: 900,
            dpr: 2,
            html: faceHtml(),
            // The rotated result: 89 wide, 64 tall.
            rects: { card: { left: 0, top: 0, width: 89, height: 64 } },
            layoutW: { card: 64 },
            current: { card: cdn("thumb") },
        });
        expect(r.cardsSoftN).toBe(0);
    });

    it("still flags a rotated card whose LAYOUT width outgrows the rendition", () => {
        // The counter-case: rotation must not become a blanket exemption. A
        // 180px tapped card needs 360 device px however it is oriented.
        const r = probeSoft({
            vw: 1440,
            vh: 900,
            dpr: 2,
            html: faceHtml(),
            rects: { card: { left: 0, top: 0, width: 251, height: 180 } },
            layoutW: { card: 180 },
            current: { card: cdn("thumb") },
        });
        expect(r.cardsSoftN).toBe(1);
        expect(r.cardsSoft[0]!.need).toBe(360);
    });

    it("tolerates one device pixel of sub-pixel rounding", () => {
        // A fractional layout width (a flex track dividing an odd container)
        // makes `need` land a hair above the rendition's own width. A real
        // under-declaration is never within one device pixel, and reporting
        // this would make the ceiling a function of container arithmetic.
        const r = probeSoft({
            vw: 1440,
            vh: 900,
            dpr: 1,
            html: faceHtml(),
            rects: { card: { left: 0, top: 0, width: 488.4, height: 680 } },
            current: { card: cdn("grid") },
        });
        expect(r.cardsSoftN).toBe(0);
    });
});
