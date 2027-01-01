// Slice #257 (PRD #249) — the new board draws its own SVG target arrows fed by
// the shared layout placements (surfaced through the arrow-anchor registry),
// not by `leader-line` sampling the DOM at an instant.
//
// These tests assert observable output: given a set of published anchor points
// (the same data that positions the cards) the SVG layer renders one <path> per
// stack-item→target with endpoints at those points, and the path re-targets
// when a placement moves — proving the arrow tracks an animating card.
import { describe, it, expect, beforeEach } from "vitest";
import { render, cleanup, act, fireEvent } from "@testing-library/react";
import { ArrowHighlightProvider } from "~/hooks/ArrowHighlightProvider";
import { useArrowHighlight } from "~/hooks/arrowHighlightContext";
import { useEffect } from "react";
import { ArrowAnchorProvider } from "~/hooks/useArrowAnchors";
import {
    ArrowAnchorContext,
    useArrowAnchors,
    type AnchorKind,
    type ArrowAnchorContextValue,
} from "~/hooks/arrowAnchorContext";
import {
    emptyAnchorMap,
    type AnchorMap,
    type AnchorPoint,
} from "~/lib/target-arrow-geometry";
import type { Combat, StackItem } from "~/types/game";
import BoardArrows from "../board-arrows";

function stackItem(id: string, targets?: StackItem["targets"]): StackItem {
    return {
        id,
        card: { id: "def" },
        castById: "p1",
        targets,
    } as unknown as StackItem;
}

type Published = { kind: AnchorKind; id: string; point: AnchorPoint };

/** Publishes a fixed set of anchors into the registry on mount/update, so the
 *  arrow layer renders from the same registry the real zones feed. */
function Publisher({ entries }: { entries: Published[] }) {
    const registry = useArrowAnchors();
    useEffect(() => {
        if (!registry) return;
        for (const e of entries) registry.publish(e.kind, e.id, e.point);
    }, [registry, entries]);
    return null;
}

function renderArrows(stack: StackItem[], entries: Published[]) {
    return render(
        // The board root marker so the DOM-anchor publisher resolves a root.
        <div data-board-root>
            <ArrowAnchorProvider>
                <Publisher entries={entries} />
                <BoardArrows stack={stack} />
            </ArrowAnchorProvider>
        </div>
    );
}

/** Pulls the endpoints back out of a path's `d` attribute. */
function endpoints(d: string) {
    const m = d.match(/^M ([-\d.]+) ([-\d.]+) .* ([-\d.]+) ([-\d.]+)$/);
    expect(m).toBeTruthy();
    return {
        from: { x: Number(m![1]), y: Number(m![2]) },
        to: { x: Number(m![3]), y: Number(m![4]) },
    };
}

describe("BoardArrows (#257)", () => {
    beforeEach(() => cleanup());

    it("renders no path when the stack is empty", () => {
        const { container } = renderArrows([], []);
        expect(container.querySelectorAll("path[data-arrow-key]")).toHaveLength(
            0
        );
    });

    it("draws an arrow from a stack item to its permanent target at the published placements", () => {
        const stack = [stackItem("s1", [{ type: "permanent", id: "perm" }])];
        const { container } = renderArrows(stack, [
            { kind: "stack", id: "s1", point: { x: 100, y: 40 } },
            { kind: "permanent", id: "perm", point: { x: 500, y: 320 } },
        ]);
        const paths = container.querySelectorAll<SVGPathElement>(
            "path[data-arrow-key]"
        );
        expect(paths).toHaveLength(1);
        const { from, to } = endpoints(paths[0].getAttribute("d")!);
        expect(from).toEqual({ x: 100, y: 40 });
        expect(to).toEqual({ x: 500, y: 320 });
    });

    it("re-targets the arrow when the target placement moves (card animating)", () => {
        const stack = [stackItem("s1", [{ type: "permanent", id: "perm" }])];
        const { container, rerender } = renderArrows(stack, [
            { kind: "stack", id: "s1", point: { x: 0, y: 0 } },
            { kind: "permanent", id: "perm", point: { x: 200, y: 200 } },
        ]);
        const before = endpoints(
            container
                .querySelector<SVGPathElement>("path[data-arrow-key]")!
                .getAttribute("d")!
        );
        expect(before.to).toEqual({ x: 200, y: 200 });

        // The permanent's placement moves (spring/tilt): re-publish, same id.
        act(() => {
            rerender(
                <div data-board-root>
                    <ArrowAnchorProvider>
                        <Publisher
                            entries={[
                                {
                                    kind: "stack",
                                    id: "s1",
                                    point: { x: 0, y: 0 },
                                },
                                {
                                    kind: "permanent",
                                    id: "perm",
                                    point: { x: 360, y: 260 },
                                },
                            ]}
                        />
                        <BoardArrows stack={stack} />
                    </ArrowAnchorProvider>
                </div>
            );
        });
        const after = endpoints(
            container
                .querySelector<SVGPathElement>("path[data-arrow-key]")!
                .getAttribute("d")!
        );
        expect(after.to).toEqual({ x: 360, y: 260 });
    });

    it("draws one path per target for a multi-target stack item", () => {
        const stack = [
            stackItem("s1", [
                { type: "permanent", id: "a" },
                { type: "player", id: "p2" },
            ]),
        ];
        const { container } = renderArrows(stack, [
            { kind: "stack", id: "s1", point: { x: 0, y: 0 } },
            { kind: "permanent", id: "a", point: { x: 10, y: 10 } },
            { kind: "player", id: "p2", point: { x: 20, y: 20 } },
        ]);
        expect(container.querySelectorAll("path[data-arrow-key]")).toHaveLength(
            2
        );
    });

    it("is a pass-through overlay (pointer-events none, aria-hidden)", () => {
        const { container } = renderArrows([], []);
        const svg = container.querySelector<SVGSVGElement>(
            "[data-testid='board-arrows']"
        )!;
        expect(svg.getAttribute("aria-hidden")).toBe("true");
        expect(svg.getAttribute("class")).toContain("pointer-events-none");
    });
});

/** A fixed-size rect anchored at (x, y) — center is (x + 50, y + 20). */
function fixedRect(x: number, y: number): DOMRect {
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

describe("BoardArrows — sibling zone-chip anchor wiring (#1815 review fixup round 3, finding 2)", () => {
    // `BoardArrows` hardcodes `extraRootSelector="[data-controller-bottom-bar]"`
    // in its own `useDomAnchorPublisher` call (see that call's comment in
    // `board-arrows.tsx`) so the portrait bar's viewer zone chips — mounted as
    // a SIBLING of `data-board-root` in `board.tsx`, not a descendant of it —
    // still get scanned for `data-arrow-anchor-graveyard`. Before this test,
    // removing that argument left all other tests green: the hook itself is
    // covered (`useDomAnchorPublisher.test.tsx`'s "second root" describe
    // block, using a hand-built harness) and `BoardArrows` is covered (this
    // file, using manual `registry.publish` calls, never the DOM scan) — but
    // nothing exercised the two TOGETHER through the real component. Mutation
    // target: delete the `"[data-controller-bottom-bar]"` argument from
    // `board-arrows.tsx`'s `useDomAnchorPublisher` call and THIS test goes
    // red while every other test in this file and in
    // `useDomAnchorPublisher.test.tsx` stays green.
    it("publishes the viewer's graveyard anchor from a data-controller-bottom-bar sibling of data-board-root", () => {
        const anchors: AnchorMap = emptyAnchorMap();
        const value: ArrowAnchorContextValue = {
            publish: (kind, id, point) => {
                anchors[kind][id] = point;
            },
            unpublish: (kind, id) => {
                delete anchors[kind][id];
            },
            anchors,
        };

        render(
            <ArrowAnchorContext.Provider value={value}>
                {/* The board root — `BoardArrows`' own `<svg>` mounts here,
                    and its internal `useDomAnchorPublisher` call resolves
                    THIS element as `board` via `.closest("[data-board-root]")`. */}
                <div
                    data-board-root
                    ref={(el) => {
                        if (el)
                            el.getBoundingClientRect = () => fixedRect(0, 0);
                    }}
                >
                    <BoardArrows stack={[]} />
                </div>
                {/* A SIBLING of `data-board-root`, not a descendant — exactly
                    the shape `ControllerBottomBar` mounts in `board.tsx`
                    (#1815 review fixup round 2). */}
                <div data-controller-bottom-bar>
                    <div
                        data-arrow-anchor-graveyard="me"
                        ref={(el) => {
                            if (el)
                                el.getBoundingClientRect = () =>
                                    fixedRect(150, 250);
                        }}
                    />
                </div>
            </ArrowAnchorContext.Provider>
        );

        // Board root rect is (0,0); the chip's center (150+50, 250+20) is
        // published unchanged — a valid, non-degenerate rect reaching the
        // registry from OUTSIDE the board root.
        expect(anchors.graveyard.me).toEqual({ x: 200, y: 270 });
    });
});

// Issue #5853 — arrows never capture a pointer event: the old invisible
// hit-stroke (`pointer-events-auto`, 18px) sat above the battlefield and
// swallowed left/right clicks on any card it crossed. Hover is now a passive
// proximity hit-test on the board root's `pointermove`.
function NodesProbe() {
    const channel = useArrowHighlight();
    const nodes = channel?.nodes;
    return (
        <output data-testid="nodes">
            {nodes ? [...nodes].sort().join(",") : "none"}
        </output>
    );
}

function CardSeeder({ id }: { id: string }) {
    const channel = useArrowHighlight();
    return (
        <div
            data-testid={`card-${id}`}
            onPointerEnter={() => channel?.setSeed({ nodeId: id })}
            onPointerLeave={() => channel?.setSeed(null)}
        />
    );
}

function renderHoverBoard(stack: StackItem[], entries: Published[]) {
    const ui = (s: StackItem[], e: Published[] = entries) => (
        <div data-board-root data-testid="board-root">
            <ArrowAnchorProvider>
                <ArrowHighlightProvider>
                    <Publisher entries={e} />
                    <CardSeeder id="bear" />
                    <NodesProbe />
                    <BoardArrows stack={s} />
                </ArrowHighlightProvider>
            </ArrowAnchorProvider>
        </div>
    );
    const result = render(ui(stack));
    return {
        ...result,
        rerenderStack: (s: StackItem[]) => result.rerender(ui(s)),
        rerenderAnchors: (e: Published[]) => result.rerender(ui(stack, e)),
    };
}

// s1 (0,0) → perm (200,0): the bezier bows to y = +36 at its control point,
// so the curve's midpoint is (100, 18).
const HOVER_STACK = [stackItem("s1", [{ type: "permanent", id: "perm" }])];
const HOVER_ANCHORS: Published[] = [
    { kind: "stack", id: "s1", point: { x: 0, y: 0 } },
    { kind: "permanent", id: "perm", point: { x: 200, y: 0 } },
];

describe("BoardArrows — arrows never capture pointer events (issue #5853)", () => {
    beforeEach(() => cleanup());

    it("no element of the arrow layer opts back into pointer events or shows a pointer cursor", () => {
        const { container } = renderArrows(HOVER_STACK, HOVER_ANCHORS);
        const svg = container.querySelector("[data-testid='board-arrows']")!;
        expect(svg.querySelectorAll("path[data-arrow-key]")).toHaveLength(1);
        for (const el of svg.querySelectorAll("*")) {
            const cls = el.getAttribute("class") ?? "";
            expect(cls).not.toMatch(/pointer-events-(auto|all|stroke)/);
            expect(cls).not.toContain("cursor-pointer");
            expect(el.getAttribute("pointer-events")).toBeNull();
        }
    });

    it("lights the relationship when the pointer is within reach of the curve, clears it away from it and on leave", () => {
        const { getByTestId } = renderHoverBoard(HOVER_STACK, HOVER_ANCHORS);
        const root = getByTestId("board-root");
        expect(getByTestId("nodes").textContent).toBe("none");

        fireEvent.pointerMove(root, { clientX: 100, clientY: 25 });
        expect(getByTestId("nodes").textContent).toBe("perm,s1");

        fireEvent.pointerMove(root, { clientX: 100, clientY: 40 });
        expect(getByTestId("nodes").textContent).toBe("none");

        fireEvent.pointerMove(root, { clientX: 100, clientY: 18 });
        expect(getByTestId("nodes").textContent).toBe("perm,s1");
        fireEvent.pointerLeave(root);
        expect(getByTestId("nodes").textContent).toBe("none");
    });

    it("arrow hover wins over a hovered card with no arrow of its own; away from the arrow it clears", () => {
        // `bear` is in no relationship: the arrow crossing it disambiguates.
        const { getByTestId } = renderHoverBoard(HOVER_STACK, [
            ...HOVER_ANCHORS,
            { kind: "permanent", id: "bear", point: { x: 200, y: 500 } },
        ]);
        const root = getByTestId("board-root");
        fireEvent.pointerEnter(getByTestId("card-bear"));
        expect(getByTestId("nodes").textContent).toBe("none");
        fireEvent.pointerMove(root, { clientX: 100, clientY: 18 });
        expect(getByTestId("nodes").textContent).toBe("perm,s1");
        fireEvent.pointerMove(root, { clientX: 100, clientY: 60 });
        expect(getByTestId("nodes").textContent).toBe("none");
    });

    it("a hovered card with its own arrows beats a neighbour's arrow crossing it (issue #9500)", () => {
        // A second relationship s2 → bear: the pointer on `bear` shows bear's
        // own relationship even within reach of the s1 arrow.
        const { getByTestId } = renderHoverBoard(
            [
                ...HOVER_STACK,
                stackItem("s2", [{ type: "permanent", id: "bear" }]),
            ],
            [
                ...HOVER_ANCHORS,
                { kind: "stack", id: "s2", point: { x: 0, y: 500 } },
                { kind: "permanent", id: "bear", point: { x: 200, y: 500 } },
            ]
        );
        const root = getByTestId("board-root");
        fireEvent.pointerEnter(getByTestId("card-bear"));
        expect(getByTestId("nodes").textContent).toBe("bear,s2");
        fireEvent.pointerMove(root, { clientX: 100, clientY: 18 });
        expect(getByTestId("nodes").textContent).toBe("bear,s2");
    });

    it("ignores touch moves (no hover on touch, no stuck highlight on lift)", () => {
        const { getByTestId } = renderHoverBoard(HOVER_STACK, HOVER_ANCHORS);
        fireEvent.pointerMove(getByTestId("board-root"), {
            clientX: 100,
            clientY: 18,
            pointerType: "touch",
        });
        expect(getByTestId("nodes").textContent).toBe("none");
    });

    it("does not leave a stuck highlight when the hovered arrow disappears (stack item resolved)", () => {
        const { getByTestId, rerenderStack } = renderHoverBoard(
            HOVER_STACK,
            HOVER_ANCHORS
        );
        fireEvent.pointerMove(getByTestId("board-root"), {
            clientX: 100,
            clientY: 18,
        });
        expect(getByTestId("nodes").textContent).toBe("perm,s1");
        act(() => rerenderStack([]));
        expect(getByTestId("nodes").textContent).toBe("none");
    });

    it("re-tests a still pointer when the arrow moves away from it (card animating)", () => {
        const { getByTestId, rerenderAnchors } = renderHoverBoard(
            HOVER_STACK,
            HOVER_ANCHORS
        );
        fireEvent.pointerMove(getByTestId("board-root"), {
            clientX: 100,
            clientY: 18,
        });
        expect(getByTestId("nodes").textContent).toBe("perm,s1");
        act(() =>
            rerenderAnchors([
                HOVER_ANCHORS[0],
                { kind: "permanent", id: "perm", point: { x: 0, y: 300 } },
            ])
        );
        expect(getByTestId("nodes").textContent).toBe("none");
    });
});

describe("BoardArrows — normal at rest, hovered relationship above a focus veil (issue #9326)", () => {
    beforeEach(() => cleanup());

    const strengthOf = (root: ParentNode, key: string) =>
        root
            .querySelector(`path[data-arrow-key="${key}"]`)
            ?.getAttribute("data-arrow-strength");

    it("a stack target arrow rests at normal strength; no veil while nothing is hovered", () => {
        const { container } = renderHoverBoard(HOVER_STACK, HOVER_ANCHORS);
        expect(strengthOf(container, "s1->permanent:perm:")).toBe("normal");
        expect(document.querySelector("[data-testid='board-focus-veil']")).toBe(
            null
        );
    });

    it("hovering the arrow veils the board and redraws it emphasized ABOVE the veil, not in the board layer", () => {
        const { getByTestId, container } = renderHoverBoard(
            HOVER_STACK,
            HOVER_ANCHORS
        );
        fireEvent.pointerMove(getByTestId("board-root"), {
            clientX: 100,
            clientY: 18,
        });
        expect(
            document.querySelector("[data-testid='board-focus-veil']")
        ).toBeTruthy();
        const focus = document.querySelector(
            "[data-testid='board-focus-arrows']"
        )!;
        expect(strengthOf(focus, "s1->permanent:perm:")).toBe("emphasized");
        const board = container.querySelector("[data-testid='board-arrows']")!;
        expect(strengthOf(board, "s1->permanent:perm:")).toBeUndefined();

        fireEvent.pointerLeave(getByTestId("board-root"));
        expect(document.querySelector("[data-testid='board-focus-veil']")).toBe(
            null
        );
        expect(strengthOf(container, "s1->permanent:perm:")).toBe("normal");
    });

    it("a combat arrow keeps its filament at rest and never raises the veil", () => {
        const combat = {
            attackerIds: ["atk"],
            blockerAssignments: { blk: ["atk"] },
        } as unknown as Combat;
        const { container, getByTestId } = render(
            <div data-board-root data-testid="board-root">
                <ArrowAnchorProvider>
                    <ArrowHighlightProvider>
                        <Publisher
                            entries={[
                                {
                                    kind: "permanent",
                                    id: "blk",
                                    point: { x: 0, y: 0 },
                                },
                                {
                                    kind: "permanent",
                                    id: "atk",
                                    point: { x: 200, y: 0 },
                                },
                            ]}
                        />
                        <BoardArrows stack={[]} combat={combat} />
                    </ArrowHighlightProvider>
                </ArrowAnchorProvider>
            </div>
        );
        expect(strengthOf(container, "block:blk->atk")).toBe("normal");
        fireEvent.pointerMove(getByTestId("board-root"), {
            clientX: 100,
            clientY: 18,
        });
        expect(strengthOf(container, "block:blk->atk")).toBe("emphasized");
        expect(document.querySelector("[data-testid='board-focus-veil']")).toBe(
            null
        );
    });
});

// Issue #9500 — an open target choice keeps its candidates lit AND still
// answers hover: pointing at a planeswalker while choosing shows every
// creature already attacking it (it used to replace the hover entirely).
describe("BoardArrows — hover stays live during a target choice (issue #9500)", () => {
    it("candidates stay lit and the hovered target adds its attackers", () => {
        const combat = {
            attackerIds: ["a1", "a2"],
            attackTargets: { a1: "pw1" },
            blockerAssignments: {},
        } as unknown as Combat;
        const { getByTestId } = render(
            <div data-board-root data-testid="board-root">
                <ArrowAnchorProvider>
                    <ArrowHighlightProvider>
                        <Publisher
                            entries={[
                                {
                                    kind: "permanent",
                                    id: "a1",
                                    point: { x: 0, y: 400 },
                                },
                                {
                                    kind: "permanent",
                                    id: "a2",
                                    point: { x: 100, y: 400 },
                                },
                                {
                                    kind: "permanent",
                                    id: "pw1",
                                    point: { x: 400, y: 0 },
                                },
                            ]}
                        />
                        <CardSeeder id="pw1" />
                        <NodesProbe />
                        <BoardArrows
                            stack={[]}
                            combat={combat}
                            targetingNodeIds={new Set(["pw1", "p2"])}
                        />
                    </ArrowHighlightProvider>
                </ArrowAnchorProvider>
            </div>
        );
        expect(getByTestId("nodes").textContent).toBe("p2,pw1");
        fireEvent.pointerEnter(getByTestId("card-pw1"));
        expect(getByTestId("nodes").textContent).toBe("a1,p2,pw1");
    });
});

describe("BoardArrows — an open attachment spread (issue #15124)", () => {
    beforeEach(() => cleanup());

    function GroupOpener() {
        const channel = useArrowHighlight()!;
        return (
            <>
                <button
                    onClick={() => channel.setGroup(new Set(["host", "aura"]))}
                >
                    open
                </button>
                <output data-testid="targeting">
                    {String(channel.targeting)}
                </output>
            </>
        );
    }
    const board = (targets: ReadonlySet<string> | null) => (
        <div data-board-root data-testid="board-root">
            <ArrowAnchorProvider>
                <ArrowHighlightProvider>
                    <Publisher entries={HOVER_ANCHORS} />
                    <NodesProbe />
                    <GroupOpener />
                    <BoardArrows
                        stack={HOVER_STACK}
                        targetingNodeIds={targets}
                    />
                </ArrowHighlightProvider>
            </ArrowAnchorProvider>
        </div>
    );

    it("lights host and attachments, adds what is hovered, and leaves the veil to the spread", () => {
        const { getByText, getByTestId } = render(board(null));
        fireEvent.click(getByText("open"));
        expect(getByTestId("nodes").textContent).toBe("aura,host");
        fireEvent.pointerMove(getByTestId("board-root"), {
            clientX: 100,
            clientY: 18,
        });
        expect(getByTestId("nodes").textContent).toBe("aura,host,perm,s1");
        expect(document.querySelector("[data-testid='board-focus-veil']")).toBe(
            null
        );
    });

    it("an open target choice lights its legal targets alone, and says it is open", () => {
        const { getByText, getByTestId } = render(board(new Set(["aura"])));
        fireEvent.click(getByText("open"));
        expect(getByTestId("nodes").textContent).toBe("aura");
        expect(getByTestId("targeting").textContent).toBe("true");
    });
});

describe("BoardArrows — a target named twice (issue #15263)", () => {
    beforeEach(() => cleanup());

    const entries: Published[] = [
        { kind: "stack", id: "s1", point: { x: 100, y: 40 } },
        { kind: "permanent", id: "perm", point: { x: 500, y: 320 } },
    ];
    const twice: StackItem["targets"] = [
        { type: "permanent", id: "perm" },
        { type: "permanent", id: "perm" },
    ];

    it("leaves no arrow behind once the stack empties", () => {
        const { container, rerender } = renderArrows(
            [stackItem("s1", twice)],
            entries
        );
        expect(container.querySelectorAll("path[data-arrow-key]")).toHaveLength(
            1
        );
        rerender(
            <div data-board-root>
                <ArrowAnchorProvider>
                    <Publisher entries={entries} />
                    <BoardArrows stack={[]} />
                </ArrowAnchorProvider>
            </div>
        );
        expect(container.querySelectorAll("path[data-arrow-key]")).toHaveLength(
            0
        );
    });
});
