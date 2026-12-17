// Regression test for the solo viewer-swap stale-anchor bug (QA: attack
// arrows pointed at the attacker's own nameplate during DECLARE_ATTACKERS).
//
// In solo mode the viewer follows whoever owes input, so the two seats swap
// which player id they render. The DOM anchor publisher re-measures only on
// resize/scroll/stack-change — NOT on the seat→id flip — so the registry kept
// the two player anchors SWAPPED and every player-pointing arrow landed on
// the wrong nameplate. The `revision` parameter is the designed re-measure
// seam: board.tsx now bumps it with the seat assignment (`me:opponent`).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render } from "@testing-library/react";
import { useRef } from "react";
import {
    ArrowAnchorContext,
    type ArrowAnchorContextValue,
} from "~/hooks/arrowAnchorContext";
import { useDomAnchorPublisher } from "~/hooks/useDomAnchorPublisher";
import {
    emptyAnchorMap,
    type AnchorMap,
    type AnchorPoint,
} from "~/lib/target-arrow-geometry";

function rect(x: number, y: number): DOMRect {
    return {
        left: x,
        top: y,
        width: 100,
        height: 40,
        right: x + 100,
        bottom: y + 40,
        x,
        y,
        toJSON: () => ({}),
    } as DOMRect;
}

const TOP = rect(400, 10);
const BOTTOM = rect(400, 900);

function makeRegistry() {
    const anchors: AnchorMap = emptyAnchorMap();
    const value: ArrowAnchorContextValue = {
        publish: (kind, id, point: AnchorPoint) => {
            anchors[kind][id] = point;
        },
        unpublish: (kind, id) => {
            delete anchors[kind][id];
        },
        anchors,
    };
    return { anchors, value };
}

function Harness({
    revision,
    bottomId,
    topId,
}: {
    revision: string;
    bottomId: string;
    topId: string;
}) {
    const ref = useRef<HTMLDivElement>(null);
    useDomAnchorPublisher(ref, ["player"], revision);
    return (
        <div
            data-board-root
            ref={(el) => {
                if (el) el.getBoundingClientRect = () => rect(0, 0) as DOMRect;
            }}
        >
            <div ref={ref} />
            <div
                data-testid="bottom"
                data-arrow-anchor-player={bottomId}
                ref={(el) => {
                    if (el) el.getBoundingClientRect = () => BOTTOM;
                }}
            />
            <div
                data-testid="top"
                data-arrow-anchor-player={topId}
                ref={(el) => {
                    if (el) el.getBoundingClientRect = () => TOP;
                }}
            />
        </div>
    );
}

describe("useDomAnchorPublisher — revision re-measure (solo seat swap)", () => {
    it("publishes player anchors keyed by the seat elements' ids", () => {
        const { value } = makeRegistry();
        render(
            <ArrowAnchorContext.Provider value={value}>
                <Harness revision="a" bottomId="p1" topId="p2" />
            </ArrowAnchorContext.Provider>
        );
        // centers: x + width/2, y + height/2
        expect(value.anchors.player.p1).toEqual({ x: 450, y: 920 });
        expect(value.anchors.player.p2).toEqual({ x: 450, y: 30 });
    });

    it("a revision bump re-measures after the seats swap ids (the stale-anchor bug)", () => {
        const { value } = makeRegistry();
        const { rerender } = render(
            <ArrowAnchorContext.Provider value={value}>
                <Harness revision="p1:p2" bottomId="p1" topId="p2" />
            </ArrowAnchorContext.Provider>
        );
        expect(value.anchors.player.p1).toEqual({ x: 450, y: 920 });

        // The solo viewer swaps: the seats now render the opposite ids, but
        // the SAME revision keeps the registry stale (documents the bug).
        rerender(
            <ArrowAnchorContext.Provider value={value}>
                <Harness revision="p1:p2" bottomId="p2" topId="p1" />
            </ArrowAnchorContext.Provider>
        );
        expect(value.anchors.player.p2).toEqual({ x: 450, y: 30 });

        // Bumping the revision (board.tsx passes `me:opponent`) re-measures:
        // the registry follows the swap and arrows land on the right plates.
        rerender(
            <ArrowAnchorContext.Provider value={value}>
                <Harness revision="p2:p1" bottomId="p2" topId="p1" />
            </ArrowAnchorContext.Provider>
        );
        expect(value.anchors.player.p2).toEqual({ x: 450, y: 920 });
        expect(value.anchors.player.p1).toEqual({ x: 450, y: 30 });
    });
});

// Regression test for the second #1766 fixup round: BoardPileChips mounts the
// real PlayerGraveyard inside a `hidden` (display:none) wrapper, which
// collapses its `data-arrow-anchor-graveyard` element to an all-zero rect —
// jsdom returns all-zero rects by default anyway, which is exactly the shape
// a real `display:none` ancestor produces. Publishing that zero rect drew
// graveyard-card target arrows (Regrowth, Raise Dead, Animate Dead) to the
// board's top-left corner. The fix: `measure()` skips a `width === 0 && height
// === 0` rect instead of publishing it, so a real (non-degenerate) anchor for
// the same id — the now-visible PileChip — wins instead.
function ZeroRect(): DOMRect {
    return {
        left: 0,
        top: 0,
        width: 0,
        height: 0,
        right: 0,
        bottom: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
    } as DOMRect;
}

function DegenerateHarness({ visibleRect }: { visibleRect: DOMRect | null }) {
    const ref = useRef<HTMLDivElement>(null);
    useDomAnchorPublisher(ref, ["graveyard"], "rev");
    return (
        <div
            data-board-root
            ref={(el) => {
                if (el) el.getBoundingClientRect = () => rect(0, 0) as DOMRect;
            }}
        >
            <div ref={ref} />
            {visibleRect && (
                <div
                    data-testid="visible-chip"
                    data-arrow-anchor-graveyard="me"
                    ref={(el) => {
                        if (el) el.getBoundingClientRect = () => visibleRect;
                    }}
                />
            )}
            <div
                data-testid="hidden-wrapper"
                data-arrow-anchor-graveyard="me"
                ref={(el) => {
                    if (el) el.getBoundingClientRect = ZeroRect;
                }}
            />
        </div>
    );
}

describe("useDomAnchorPublisher — degenerate rect skip (#1766 fixup)", () => {
    it("does not publish a zero-rect anchor when no other element supplies a real one", () => {
        const { value } = makeRegistry();
        render(
            <ArrowAnchorContext.Provider value={value}>
                <DegenerateHarness visibleRect={null} />
            </ArrowAnchorContext.Provider>
        );
        expect(value.anchors.graveyard.me).toBeUndefined();
    });

    it("prefers the real rect over the degenerate one for the same anchor id", () => {
        const { value } = makeRegistry();
        render(
            <ArrowAnchorContext.Provider value={value}>
                <DegenerateHarness visibleRect={rect(100, 200)} />
            </ArrowAnchorContext.Provider>
        );
        // centers: x + width/2, y + height/2 — never the (0,0) top-left corner.
        expect(value.anchors.graveyard.me).toEqual({ x: 150, y: 220 });
    });
});

// Regression test for #1815 review fixup round 2: `ControllerBottomBar`
// mounts as a SIBLING of `data-board-root` in `board.tsx` (outside both the
// root div and `ArrowAnchorProvider`), so the viewer's inline compact zone
// chip's `data-arrow-anchor-graveyard` was never actually published — a scan
// scoped to the board root alone never reaches it. `board-arrows.tsx` now
// passes `extraRootSelector="[data-controller-bottom-bar]"`, resolved against
// `document` and merged into the SAME board-relative coordinate space.
function SecondRootHarness({
    mountBar,
    /** Whether the hook call itself passes the extra-root selector — `false`
     *  models "the caller omitted the argument entirely" (nit: #1815 review
     *  fixup round 3, finding 3), distinct from `mountBar={false}` (argument
     *  passed, but nothing in the DOM matches it). */
    passSelector = true,
    /** Also mount a same-id anchor INSIDE the board root, so both sources
     *  publish for id `"me"` — documents which one wins. */
    alsoMountInBoardRoot = false,
}: {
    mountBar: boolean;
    passSelector?: boolean;
    alsoMountInBoardRoot?: boolean;
}) {
    const ref = useRef<HTMLDivElement>(null);
    useDomAnchorPublisher(
        ref,
        ["graveyard"],
        "rev",
        passSelector ? "[data-controller-bottom-bar]" : undefined
    );
    return (
        <>
            <div
                data-board-root
                ref={(el) => {
                    if (el)
                        el.getBoundingClientRect = () => rect(0, 0) as DOMRect;
                }}
            >
                <div ref={ref} />
                {alsoMountInBoardRoot && (
                    <div
                        data-testid="board-root-graveyard-chip"
                        data-arrow-anchor-graveyard="me"
                        ref={(el) => {
                            if (el)
                                el.getBoundingClientRect = () => rect(10, 10);
                        }}
                    />
                )}
            </div>
            {/* A SIBLING of `data-board-root`, not a descendant — exactly the
                shape `ControllerBottomBar` mounts in `board.tsx`. */}
            {mountBar && (
                <div data-controller-bottom-bar>
                    <div
                        data-testid="bar-graveyard-chip"
                        data-arrow-anchor-graveyard="me"
                        ref={(el) => {
                            if (el)
                                el.getBoundingClientRect = () => rect(50, 60);
                        }}
                    />
                </div>
            )}
        </>
    );
}

describe("useDomAnchorPublisher — second root (#1815 review fixup round 2)", () => {
    it("publishes an anchor mounted OUTSIDE the board root via the extra root selector", () => {
        const { value } = makeRegistry();
        render(
            <ArrowAnchorContext.Provider value={value}>
                <SecondRootHarness mountBar />
            </ArrowAnchorContext.Provider>
        );
        // Board root rect is (0,0) — center of the (50,60)+100x40 chip rect
        // is (100, 80), unaffected by which root it was found under.
        expect(value.anchors.graveyard.me).toEqual({ x: 100, y: 80 });
    });

    it("publishes nothing extra when the second root isn't mounted (no crash, no stale anchor)", () => {
        const { value } = makeRegistry();
        render(
            <ArrowAnchorContext.Provider value={value}>
                <SecondRootHarness mountBar={false} />
            </ArrowAnchorContext.Provider>
        );
        expect(value.anchors.graveyard.me).toBeUndefined();
    });

    // NIT (#1815 review fixup round 3, finding 3): distinct from
    // `mountBar={false}` above (selector passed, nothing matches it) — here
    // the CALLER omits the 4th argument entirely (`extraRootSelector`
    // undefined), which must be a no-op even though a
    // `[data-controller-bottom-bar]` element with a matching anchor exists in
    // the DOM. `useDomAnchorPublisher` only scans the second root when a
    // selector was actually passed (`extraRootSelector ? ... : []`).
    it("selector omitted: does not scan a data-controller-bottom-bar sibling that IS present", () => {
        const { value } = makeRegistry();
        render(
            <ArrowAnchorContext.Provider value={value}>
                <SecondRootHarness mountBar passSelector={false} />
            </ArrowAnchorContext.Provider>
        );
        expect(value.anchors.graveyard.me).toBeUndefined();
    });

    // NIT (#1815 review fixup round 3, finding 3): documents the resolution
    // when the SAME anchor id is published from both roots at once — not a
    // real steady-state (board-level pile chips and the portrait bar chip are
    // never both visible together), but worth pinning so a refactor doesn't
    // silently flip the winner. `measure()` queries the board root first,
    // then the extra root, and calls `publish` for each element in that
    // array order — the LAST call for a given id wins, so the extra-root
    // (bar) anchor overwrites the board-root one.
    it("same id under both roots: the extra-root (bar) anchor wins over the board-root one", () => {
        const { value } = makeRegistry();
        render(
            <ArrowAnchorContext.Provider value={value}>
                <SecondRootHarness mountBar alsoMountInBoardRoot />
            </ArrowAnchorContext.Provider>
        );
        // Board-root chip center would be (60, 30); bar chip center is
        // (100, 80) — the published point is the bar's, not the board's.
        expect(value.anchors.graveyard.me).toEqual({ x: 100, y: 80 });
    });
});

// Issue #6236: the desktop debug sheet reflows the board through an animated
// `margin-left` (issue #3493) — the board root changes size with no window
// `resize`, so the nameplate anchors kept their pre-reflow coordinates and the
// attack arrows ended mid-board until a reload. A root ResizeObserver is the
// re-measure seam; happy-dom never fires one, so a fake drives it here.
describe("useDomAnchorPublisher — board-root reflow (issue #6236)", () => {
    let observed: { target: Element; fire: () => void }[] = [];

    beforeEach(() => {
        observed = [];
        vi.stubGlobal(
            "ResizeObserver",
            class {
                private readonly cb: ResizeObserverCallback;
                constructor(cb: ResizeObserverCallback) {
                    this.cb = cb;
                }
                observe(target: Element) {
                    observed.push({
                        target,
                        fire: () => this.cb([], this as never),
                    });
                }
                unobserve() {}
                disconnect() {
                    observed = [];
                }
            }
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    function ReflowHarness({ plate }: { plate: () => DOMRect }) {
        const ref = useRef<HTMLDivElement>(null);
        useDomAnchorPublisher(ref, ["player"], "rev");
        return (
            <div
                data-board-root
                ref={(el) => {
                    if (el) el.getBoundingClientRect = () => rect(0, 0);
                }}
            >
                <div ref={ref} />
                <div
                    data-arrow-anchor-player="p1"
                    ref={(el) => {
                        if (el) el.getBoundingClientRect = plate;
                    }}
                />
            </div>
        );
    }

    it("re-measures DOM anchors when the board root resizes with no window event", () => {
        const { value } = makeRegistry();
        let plate = rect(400, 900);
        render(
            <ArrowAnchorContext.Provider value={value}>
                <ReflowHarness plate={() => plate} />
            </ArrowAnchorContext.Provider>
        );
        expect(value.anchors.player.p1).toEqual({ x: 450, y: 920 });

        // The sheet closes: the board widens and the nameplate re-centres.
        plate = rect(640, 900);
        const root = document.querySelector("[data-board-root]");
        const rootObs = observed.find((o) => o.target === root);
        expect(rootObs).toBeDefined();
        rootObs!.fire();

        expect(value.anchors.player.p1).toEqual({ x: 690, y: 920 });
    });
});

// Issue #9326 — stack rows live inside the stack panel's SCROLL container. A
// row scrolled out of the panel keeps a full-size rect outside it, so the raw
// rect started arrows "from nowhere". A row is measured by its VISIBLE part:
// none visible → no anchor → no arrow. Issue #11688 — its arrows attach to the
// card image (`data-arrow-anchor-point`), not to the centre of the row.
function ClippedHarness({
    rowTop,
    art = false,
}: {
    rowTop: number;
    art?: boolean;
}) {
    const ref = useRef<HTMLDivElement>(null);
    useDomAnchorPublisher(ref, ["stack"], String(rowTop));
    const box = (x: number, y: number, w: number, h: number) =>
        ({
            left: x,
            top: y,
            width: w,
            height: h,
            right: x + w,
            bottom: y + h,
            x,
            y,
            toJSON: () => ({}),
        }) as DOMRect;
    return (
        <div
            data-board-root
            ref={(el) => {
                if (el) el.getBoundingClientRect = () => box(0, 0, 1000, 1000);
            }}
        >
            <div ref={ref} />
            {/* The panel's scroll container: rows 100..300 visible. */}
            <div
                style={{ overflowY: "auto" }}
                ref={(el) => {
                    if (el)
                        el.getBoundingClientRect = () =>
                            box(500, 100, 300, 200);
                }}
            >
                <div
                    data-arrow-anchor-stack="row"
                    ref={(el) => {
                        if (el)
                            el.getBoundingClientRect = () =>
                                box(500, rowTop, 300, 80);
                    }}
                >
                    {art && (
                        <span
                            data-arrow-anchor-point
                            ref={(el) => {
                                if (el)
                                    el.getBoundingClientRect = () =>
                                        box(510, rowTop, 60, 40);
                            }}
                        />
                    )}
                </div>
            </div>
        </div>
    );
}

describe("useDomAnchorPublisher — stack panel anchors are clipped to the panel (issue #9326)", () => {
    it("a row anchors at the centre of its card image, not of the row", () => {
        const { value } = makeRegistry();
        render(
            <ArrowAnchorContext.Provider value={value}>
                <ClippedHarness rowTop={120} art />
            </ArrowAnchorContext.Provider>
        );
        expect(value.anchors.stack.row).toEqual({ x: 540, y: 140 });
    });

    it("the image scrolled out while the row still shows: the row's visible slice", () => {
        const { value } = makeRegistry();
        render(
            <ArrowAnchorContext.Provider value={value}>
                <ClippedHarness rowTop={50} art />
            </ArrowAnchorContext.Provider>
        );
        // Image 50..90 is above the panel (100..300); row 50..130 shows 100..130.
        expect(value.anchors.stack.row).toEqual({ x: 650, y: 115 });
    });

    it("a row half scrolled out anchors at the centre of its VISIBLE slice", () => {
        const { value } = makeRegistry();
        render(
            <ArrowAnchorContext.Provider value={value}>
                <ClippedHarness rowTop={260} />
            </ArrowAnchorContext.Provider>
        );
        // Visible 260..300 of 260..340.
        expect(value.anchors.stack.row).toEqual({ x: 650, y: 280 });
    });

    it("a row scrolled fully out of the panel publishes no anchor — and drops the one it had", () => {
        const { value } = makeRegistry();
        const { rerender } = render(
            <ArrowAnchorContext.Provider value={value}>
                <ClippedHarness rowTop={120} />
            </ArrowAnchorContext.Provider>
        );
        expect(value.anchors.stack.row).toBeDefined();
        rerender(
            <ArrowAnchorContext.Provider value={value}>
                <ClippedHarness rowTop={400} />
            </ArrowAnchorContext.Provider>
        );
        expect(value.anchors.stack.row).toBeUndefined();
    });
});
