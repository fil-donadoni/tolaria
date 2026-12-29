// Desktop card preview — hover-intent model (phase 2).
//
// HOVER is the discoverable trigger: dwell 250ms on a card and the board's
// right-column dock opens, leaving closes it after a small grace (board only).
// The RIGHT mouse button is the power path: a quick right-click toggles an
// anchored preview pinned beside the card (board + lobby alike). The mobile
// long-press centered overlay (ADR 0009) is a separate, untouched surface.
// These are render-level contract tests, asserted via the
// `data-card-preview-{anchored,dock}` markers.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, fireEvent, act } from "@testing-library/react";
import type { ReactNode } from "react";
import { getCardByName } from "@convex/cards";
import CardPreview, { HOVER_DWELL_MS, HOVER_GRACE_MS } from "../card-preview";
import { resetPreviewSingleton } from "../card-preview-singleton";
import { GameContext } from "~/hooks/useGameContext";
import { EngineViewAccessContext } from "~/hooks/engineViewAccessContext";
import { makeManualGameContext } from "~/lib/manual-game-context";
import type { Id } from "@convex/_generated/dataModel";
import type { CardInstance } from "~/types/game";

// Minimal GameContext value — the preview only reads it as a presence signal
// (board vs lobby) and, when a cardInstance is supplied, for effective P/T.
const GAME_CTX = {
    gameId: "g1" as Id<"games">,
    playerId: "p1",
    activePlayerId: "p1",
    priorityPlayerId: "p1",
    phase: "PRECOMBAT_MAIN" as const,
    turn: 1,
    engineTurn: 1,
    stackCount: 0,
    stackItems: [],
    allPlayers: [],
    showAllCards: false,
    debugAllActions: false,
    onSwitchGame: () => {},
};

// The REAL seam Manual Mode owns (issue #2346) — built through
// `makeManualGameContext`, exactly as `manual-board-view.tsx` builds the
// value it hands to `<GameContext value={...}>`, so this test exercises the
// actual wiring rather than a hand-rolled stand-in that could drift from it.
const MANUAL_GAME_CTX = makeManualGameContext({
    gameId: "g1" as Id<"games">,
    viewerId: "p1",
    state: { players: [], stack: [], turn: 1, activePlayerId: "p1" },
    allPlayers: [],
    onSwitchGame: () => {},
});

const FOREST = getCardByName("Forest")!;
const FOREST_IN_PLAY = {
    id: "land",
    card: { id: FOREST.id },
    controllerId: "p1",
    ownerId: "p1",
    types: ["Land"],
} as unknown as CardInstance;

function renderOnBoard(children: ReactNode = <div>face</div>) {
    return render(
        <GameContext value={GAME_CTX}>
            <CardPreview cardId="bolt" cardName="Lightning Bolt">
                {children}
            </CardPreview>
        </GameContext>
    );
}

function renderOnManualBoard(children: ReactNode = <div>face</div>) {
    return render(
        <GameContext value={MANUAL_GAME_CTX}>
            <CardPreview cardId="bolt" cardName="Lightning Bolt">
                {children}
            </CardPreview>
        </GameContext>
    );
}

function renderInLobby(children: ReactNode = <div>face</div>) {
    return render(
        <CardPreview cardId="bolt" cardName="Lightning Bolt">
            {children}
        </CardPreview>
    );
}

const anchored = () => document.querySelector("[data-card-preview-anchored]");
const dock = () => document.querySelector("[data-card-preview-dock]");

function rightPress(root: HTMLElement) {
    act(() => {
        fireEvent.pointerDown(root, { button: 2 });
    });
}
function release() {
    act(() => {
        fireEvent(window, new Event("pointerup"));
    });
}
function hoverEnter(root: HTMLElement) {
    act(() => {
        fireEvent.pointerEnter(root, { pointerType: "mouse" });
    });
}
function hoverLeave(root: HTMLElement) {
    act(() => {
        fireEvent.pointerLeave(root, { pointerType: "mouse" });
    });
}
function dwellPast() {
    act(() => {
        vi.advanceTimersByTime(HOVER_DWELL_MS);
    });
}
function gracePast() {
    act(() => {
        // runOnlyPendingTimers: vitest's fake scheduler doesn't reliably fire
        // a timer scheduled mid-test at an advanceTimersByTime boundary (the
        // browser fires plainly — this is a harness quirk, not app logic).
        vi.runOnlyPendingTimers();
    });
}

describe("CardPreview — Arena click model (#332)", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        resetPreviewSingleton();
    });
    afterEach(() => {
        vi.runOnlyPendingTimers();
        vi.useRealTimers();
        cleanup();
    });

    describe("hover dock side (issues #8955, #10463)", () => {
        const dockSide = () =>
            dock()?.getAttribute("data-card-preview-dock-side");
        function hoverCardAt(left: number, landInPlay = false) {
            vi.stubGlobal("innerWidth", 1440);
            const spy = vi
                .spyOn(HTMLElement.prototype, "getBoundingClientRect")
                .mockReturnValue({
                    left,
                    right: left + 90,
                    top: 0,
                    bottom: 120,
                    width: 90,
                    height: 120,
                    x: left,
                    y: 0,
                    toJSON: () => ({}),
                } as DOMRect);
            const { container } = landInPlay
                ? render(
                      <GameContext value={GAME_CTX}>
                          <div data-arrow-anchor-permanent="land">
                              <CardPreview
                                  cardId={FOREST.id}
                                  cardName={FOREST.name}
                                  cardInstance={FOREST_IN_PLAY}
                              >
                                  <div>face</div>
                              </CardPreview>
                          </div>
                      </GameContext>
                  )
                : renderOnBoard();
            const root = container.firstElementChild as HTMLElement;
            hoverEnter(
                landInPlay ? (root.firstElementChild as HTMLElement) : root
            );
            dwellPast();
            spy.mockRestore();
        }

        it("card clear of the left band → dock opens on the left", () => {
            hoverCardAt(1300);
            expect(dockSide()).toBe("left");
        });

        it("land in play clear of both bands → dock opens on the right", () => {
            hoverCardAt(600, true);
            expect(dockSide()).toBe("right");
        });

        it("card under the left dock → dock flips to the right", () => {
            hoverCardAt(100);
            expect(dockSide()).toBe("right");
        });
    });

    it("left-click never opens a preview", () => {
        const { container } = renderOnBoard();
        const root = container.firstElementChild as HTMLElement;

        act(() => {
            fireEvent.pointerDown(root, { button: 0 });
        });
        release();

        expect(anchored()).toBeNull();
        expect(dock()).toBeNull();
    });

    it("quick right-click toggles the anchored preview beside the card", () => {
        const { container } = renderInLobby();
        const root = container.firstElementChild as HTMLElement;

        expect(anchored()).toBeNull();

        // Quick right-click (release before the hold threshold) opens anchored.
        rightPress(root);
        release();
        const panel = anchored() as HTMLElement;
        expect(panel).toBeTruthy();
        expect(panel.className).toContain("fixed");
        // Anchored placement uses inline top/left, never the dock's edge utils.
        expect(panel.style.left).not.toBe("");
        expect(panel.style.top).not.toBe("");
        expect(dock()).toBeNull();

        // A second quick right-click on the same card closes it.
        rightPress(root);
        release();
        expect(anchored()).toBeNull();
    });

    it("closes the anchored preview on an outside pointerdown", () => {
        const { container } = renderInLobby();
        const root = container.firstElementChild as HTMLElement;

        rightPress(root);
        release();
        expect(anchored()).toBeTruthy();

        act(() => {
            fireEvent.pointerDown(document.body);
        });
        expect(anchored()).toBeNull();
    });

    it("closes the anchored preview on Escape", () => {
        const { container } = renderInLobby();
        const root = container.firstElementChild as HTMLElement;

        rightPress(root);
        release();
        expect(anchored()).toBeTruthy();

        act(() => {
            fireEvent.keyDown(document, { key: "Escape" });
        });
        expect(anchored()).toBeNull();
    });

    it("hover dwell opens the board dock; leaving closes it after the grace", () => {
        const { container } = renderOnBoard();
        const root = container.firstElementChild as HTMLElement;

        // A brush-by (no dwell) opens nothing.
        hoverEnter(root);
        expect(dock()).toBeNull();
        hoverLeave(root);

        hoverEnter(root);
        dwellPast();
        const d = dock() as HTMLElement;
        expect(d).toBeTruthy();
        expect(d.className).toContain("fixed");
        expect(d.className).toContain("left-2");

        hoverLeave(root);
        // Still up during the grace window, then closes.
        expect(dock()).toBeTruthy();
        gracePast();
        expect(dock()).toBeNull();
    });

    it("a board re-render with a NEW context value inside the grace does not strand the dock open (issue #5587)", () => {
        const tree = (ctx: typeof GAME_CTX) => (
            <GameContext value={ctx}>
                <CardPreview cardId="bolt" cardName="Lightning Bolt">
                    <div>face</div>
                </CardPreview>
            </GameContext>
        );
        const { container, rerender } = render(tree({ ...GAME_CTX }));
        const root = container.firstElementChild as HTMLElement;

        hoverEnter(root);
        dwellPast();
        expect(dock()).toBeTruthy();

        hoverLeave(root);
        // Board re-render (fresh context identity) lands inside the grace.
        rerender(tree({ ...GAME_CTX }));
        expect(dock()).toBeTruthy();
        gracePast();
        expect(dock()).toBeNull();
    });

    it("a pinned anchored preview supersedes hover (and the pin wins over an open dock)", () => {
        const { container } = renderOnBoard();
        const root = container.firstElementChild as HTMLElement;

        // Hover opens the dock.
        hoverEnter(root);
        dwellPast();
        expect(dock()).toBeTruthy();

        // Quick right-click pins the anchored preview: the dock closes.
        rightPress(root);
        release();
        expect(anchored()).toBeTruthy();
        expect(dock()).toBeNull();

        // While pinned, hover never re-opens the dock.
        hoverLeave(root);
        gracePast();
        hoverEnter(root);
        dwellPast();
        expect(dock()).toBeNull();
        expect(anchored()).toBeTruthy();
    });

    it("has no hover dock in the lobby (no board dock), right-click pin still works", () => {
        const { container } = renderInLobby();
        const root = container.firstElementChild as HTMLElement;

        hoverEnter(root);
        dwellPast();
        expect(dock()).toBeNull();
        expect(anchored()).toBeNull();
        hoverLeave(root);

        rightPress(root);
        release();
        expect(anchored()).toBeTruthy();
        expect(dock()).toBeNull();
    });

    it("suppresses the right-button path after a touch (touch device)", () => {
        const { container } = renderOnBoard();
        const root = container.firstElementChild as HTMLElement;

        act(() => {
            fireEvent.touchStart(root, {
                touches: [{ clientX: 10, clientY: 10 }],
            });
        });
        rightPress(root);
        release();

        expect(anchored()).toBeNull();
        expect(dock()).toBeNull();
    });

    it("leaves the mobile long-press overlay untouched (no dock on touch)", () => {
        const { container } = renderOnBoard();
        const root = container.firstElementChild as HTMLElement;

        act(() => {
            fireEvent.touchStart(root, {
                touches: [{ clientX: 10, clientY: 10 }],
            });
            vi.advanceTimersByTime(400);
        });

        expect(dock()).toBeNull();
        const overlay = document.querySelector(".fixed.inset-0");
        expect(overlay).toBeTruthy();
        expect(overlay!.className).toContain("items-center");
        expect(overlay!.className).toContain("justify-center");
    });

    it("hover never opens the dock on a touch device", () => {
        const { container } = renderOnBoard();
        const root = container.firstElementChild as HTMLElement;

        act(() => {
            fireEvent.touchStart(root, {
                touches: [{ clientX: 10, clientY: 10 }],
            });
        });
        hoverEnter(root);
        dwellPast();

        expect(dock()).toBeNull();
        expect(anchored()).toBeNull();
    });

    it("keeps the dock open while the pointer is on the panel, and the panel takes clicks (QA)", () => {
        // The dock panel used to be `pointer-events-none`, so its Live text /
        // Printed card toggle was unreachable on desktop — and leaving the card
        // closed the dock before the pointer could get there. The panel now
        // takes pointer events and holds itself open while hovered.
        const { container } = renderOnBoard();
        const root = container.firstElementChild as HTMLElement;

        hoverEnter(root);
        dwellPast();
        const panel = document.querySelector(
            "[data-card-preview-dock] .card-preview-dock"
        ) as HTMLElement;
        expect(panel).toBeTruthy();
        expect(panel.className).toContain("pointer-events-auto");

        // Pointer travels card → panel: the close grace is cancelled.
        hoverLeave(root);
        act(() => {
            fireEvent.pointerEnter(panel, { pointerType: "mouse" });
        });
        gracePast();
        expect(dock()).toBeTruthy();

        // Leaving the panel finally closes it.
        act(() => {
            fireEvent.pointerLeave(panel, { pointerType: "mouse" });
        });
        gracePast();
        expect(dock()).toBeNull();
    });

    describe("lost leave events never strand the dock (issue #4818)", () => {
        function openDock() {
            const { container } = renderOnBoard();
            const root = container.firstElementChild as HTMLElement;
            hoverEnter(root);
            dwellPast();
            const panel = document.querySelector(
                "[data-card-preview-dock] .card-preview-dock"
            ) as HTMLElement;
            expect(panel).toBeTruthy();
            return { root, panel };
        }
        function moveTo(el: Element) {
            act(() => {
                fireEvent.pointerMove(el, { pointerType: "mouse" });
            });
        }

        it("card leave into the dock whose enter never lands, then the pointer moves away", () => {
            const { root, panel } = openDock();
            act(() => {
                fireEvent.pointerLeave(root, {
                    pointerType: "mouse",
                    relatedTarget: panel,
                });
            });
            gracePast();
            expect(dock()).toBeTruthy();
            moveTo(document.body);
            gracePast();
            expect(dock()).toBeNull();
        });

        it("dock enter then the dock's leave is lost: movement outside closes it", () => {
            const { root, panel } = openDock();
            hoverLeave(root);
            act(() => {
                fireEvent.pointerEnter(panel, { pointerType: "mouse" });
            });
            gracePast();
            expect(dock()).toBeTruthy();
            moveTo(document.body);
            gracePast();
            expect(dock()).toBeNull();
        });

        it("re-entering the card mid-grace does not leave a stale pending close that mutes the watchdog", () => {
            const { root } = openDock();
            hoverLeave(root);
            hoverEnter(root);
            // Leave events are lost from here on: only movement outside.
            moveTo(document.body);
            act(() => {
                vi.advanceTimersByTime(HOVER_GRACE_MS);
            });
            expect(dock()).toBeNull();
        });

        it("the pointer leaving the window closes it", () => {
            const { panel } = openDock();
            act(() => {
                fireEvent.pointerEnter(panel, { pointerType: "mouse" });
                fireEvent.mouseLeave(document.documentElement);
            });
            gracePast();
            expect(dock()).toBeNull();
        });

        it("movement inside the dock keeps it open", () => {
            const { panel } = openDock();
            moveTo(panel);
            gracePast();
            expect(dock()).toBeTruthy();
        });
    });

    it("a click inside the pinned preview does not dismiss it (QA)", () => {
        const { container } = renderOnBoard();
        const root = container.firstElementChild as HTMLElement;
        rightPress(root);
        release();
        const panel = anchored() as HTMLElement;
        expect(panel).toBeTruthy();
        expect(panel.className).toContain("pointer-events-auto");

        act(() => {
            fireEvent.pointerDown(panel, { button: 0 });
        });
        expect(anchored()).toBeTruthy();
    });

    it("the printed-card toggle swaps the live-text face for the printed full card (phase 2)", () => {
        const { container } = renderOnBoard();
        const root = container.firstElementChild as HTMLElement;

        hoverEnter(root);
        dwellPast();
        expect(dock()).toBeTruthy();

        // Default: the computed live-text face (toggle visible, printed hidden).
        const toggle = document.querySelector(
            '[data-preview-mode="printed"]'
        ) as HTMLElement;
        expect(toggle).toBeTruthy();
        expect(
            document.querySelector(
                '[data-card-preview-dock] img[alt*="(printed)"]'
            )
        ).toBeNull();

        act(() => {
            toggle.click();
        });
        const printedImg = document.querySelector(
            '[data-card-preview-dock] img[alt*="(printed)"]'
        ) as HTMLImageElement;
        expect(printedImg).toBeTruthy();
        expect(printedImg.src).toContain("/grid/");
        expect(printedImg.src).toContain(".webp");

        // Toggling back restores the live-text face.
        act(() => {
            (
                document.querySelector(
                    '[data-preview-mode="computed"]'
                ) as HTMLElement
            ).click();
        });
        expect(
            document.querySelector(
                '[data-card-preview-dock] img[alt*="(printed)"]'
            )
        ).toBeNull();
    });

    // Issue #2346 — a Manual card is a bare `card: { id }` with no hydrated
    // CardDefinition (ADR 0080), so the "live text" face has nothing to show:
    // no oracle text, no granted abilities, no effective P/T. In a Manual
    // Game the preview must open directly on the printed card image, on all
    // THREE surfaces, with no toggle to switch away from it. The flag comes
    // from the real `makeManualGameContext` seam, not a per-surface prop.
    const modes = (root: string) =>
        [...document.querySelectorAll(`${root} [data-preview-mode]`)].map(
            (b) => (b as HTMLElement).dataset.previewMode
        );
    describe("Manual Game — printed-image-only face, Printed card | Rulings toggle (issues #2346, #4817)", () => {
        it("hover dock opens on the printed image without a Live text entry", () => {
            const { container } = renderOnManualBoard();
            const root = container.firstElementChild as HTMLElement;

            hoverEnter(root);
            dwellPast();
            const d = dock() as HTMLElement;
            expect(d).toBeTruthy();

            const printedImg = document.querySelector(
                "[data-card-preview-dock] img"
            ) as HTMLImageElement;
            expect(printedImg).toBeTruthy();
            expect(printedImg.src).toContain("/grid/");
            expect(printedImg.src).toContain(".webp");
            // No Live text entry in a Manual Game (ADR 0080).
            expect(modes("[data-card-preview-dock]")).toEqual([
                "printed",
                "rulings",
            ]);
        });

        it("the anchored pin opens on the printed image without a Live text entry", () => {
            const { container } = renderOnManualBoard();
            const root = container.firstElementChild as HTMLElement;

            rightPress(root);
            release();
            const panel = anchored() as HTMLElement;
            expect(panel).toBeTruthy();

            const printedImg = document.querySelector(
                "[data-card-preview-anchored] img"
            ) as HTMLImageElement;
            expect(printedImg).toBeTruthy();
            expect(printedImg.src).toContain("/grid/");
            expect(modes("[data-card-preview-anchored]")).toEqual([
                "printed",
                "rulings",
            ]);
        });

        it("the mobile long-press overlay opens on the printed image without a Live text entry", () => {
            const { container } = renderOnManualBoard();
            const root = container.firstElementChild as HTMLElement;

            act(() => {
                fireEvent.touchStart(root, {
                    touches: [{ clientX: 10, clientY: 10 }],
                });
                vi.advanceTimersByTime(400);
            });

            const overlay = document.querySelector(".fixed.inset-0");
            expect(overlay).toBeTruthy();
            const printedImg = overlay!.querySelector(
                "img"
            ) as HTMLImageElement;
            expect(printedImg).toBeTruthy();
            expect(printedImg.src).toContain("/grid/");
            expect(
                [...overlay!.querySelectorAll("[data-preview-mode]")].map(
                    (b) => (b as HTMLElement).dataset.previewMode
                )
            ).toEqual(["printed", "rulings"]);
        });
    });

    // A GRE game (no `isManualGame` field on its context) must render exactly
    // as before — the toggle stays, on every surface. Companion assertion to
    // the Manual-only suite above: pins the "byte-identical" acceptance
    // criterion on the two surfaces the pre-existing dock test doesn't cover.
    describe("GRE game preview stays unchanged (issue #2346 regression guard)", () => {
        it("the anchored pin still shows the Live text / Printed card toggle", () => {
            const { container } = renderInLobby();
            const root = container.firstElementChild as HTMLElement;

            rightPress(root);
            release();
            expect(anchored()).toBeTruthy();
            expect(
                document.querySelector(
                    '[data-card-preview-anchored] [data-preview-mode="printed"]'
                )
            ).toBeTruthy();
        });

        it("the mobile long-press overlay still shows the toggle", () => {
            const { container } = renderOnBoard();
            const root = container.firstElementChild as HTMLElement;

            act(() => {
                fireEvent.touchStart(root, {
                    touches: [{ clientX: 10, clientY: 10 }],
                });
                vi.advanceTimersByTime(400);
            });

            const overlay = document.querySelector(".fixed.inset-0");
            expect(overlay).toBeTruthy();
            expect(
                overlay!.querySelector('[data-preview-mode="printed"]')
            ).toBeTruthy();
        });
    });

    // CR 712 (issue #3552) — a double-faced card's BACK face on every board
    // preview host, through the real `CardPreview` and the real card (no
    // hand-built body): the hover dock, the right-click anchored pin and the
    // mobile long-press overlay. Transient surfaces, so no click to reach it.
    describe("double-faced card — the back face on every host (CR 712)", () => {
        const SINK = getCardByName("Sink into Stupor");
        const renderSinkOnBoard = () =>
            render(
                <GameContext value={GAME_CTX}>
                    <CardPreview cardId={SINK.id} cardName={SINK.name}>
                        <div>face</div>
                    </CardPreview>
                </GameContext>
            );
        const expectBackFace = (host: Element | null) => {
            expect(host).toBeTruthy();
            const section = host!.querySelector(
                "[data-card-preview-back-face]"
            );
            expect(section).toBeTruthy();
            expect(section!.textContent).toContain("Back face");
            expect(section!.textContent).toContain("Soporific Springs");
            expect(section!.textContent).toContain("you may pay 3 life");
            const art = section!.querySelector("img") as HTMLImageElement;
            expect(art.src).toContain("/art/back/");
            expect(art.src).toContain(SINK.id);
        };

        it("the hover dock", () => {
            const { container } = renderSinkOnBoard();
            hoverEnter(container.firstElementChild as HTMLElement);
            dwellPast();
            expectBackFace(dock());
        });

        it("the anchored pin", () => {
            const { container } = renderSinkOnBoard();
            rightPress(container.firstElementChild as HTMLElement);
            release();
            expectBackFace(anchored());
        });

        it("the mobile long-press overlay", () => {
            const { container } = renderSinkOnBoard();
            act(() => {
                fireEvent.touchStart(container.firstElementChild!, {
                    touches: [{ clientX: 10, clientY: 10 }],
                });
                vi.advanceTimersByTime(400);
            });
            expectBackFace(document.querySelector(".fixed.inset-0"));
        });

        it("the printed mode shows the printed BACK image", () => {
            const { container } = renderSinkOnBoard();
            hoverEnter(container.firstElementChild as HTMLElement);
            dwellPast();
            act(() => {
                (
                    document.querySelector(
                        '[data-card-preview-dock] [data-preview-mode="printed"]'
                    ) as HTMLElement
                ).click();
            });
            const back = document.querySelector(
                "[data-card-preview-dock] img[data-card-preview-back-face-printed]"
            ) as HTMLImageElement;
            expect(back).toBeTruthy();
            expect(back.src).toContain("/grid/back/");
            expect(back.src).toContain(SINK.id);
        });
    });

    // Portal ≠ React tree: all three preview surfaces are portal'd to
    // document.body but stay REACT descendants of the card instance, so their
    // events used to bubble into the card's own handlers — clicking the
    // `Printed card` toggle also tapped the card and synthesized the left-click
    // `contextmenu` that opens the activated-ability menu. The context menu
    // must fire from the CARD INSTANCE only, never from the preview area.
    describe("preview surfaces never drive the card's own interactions", () => {
        function renderWithCardHandlers() {
            const onClick = vi.fn();
            const onContextMenu = vi.fn();
            const onPointerDown = vi.fn();
            const utils = render(
                <GameContext value={GAME_CTX}>
                    {/* Mirrors the real nesting: the card's click/context-menu
                        affordances wrap CardPreview (CardChoiceMenu's
                        ContextMenuTrigger, the hand card's cast onClick). */}
                    <div
                        data-slot="context-menu-trigger"
                        onClick={onClick}
                        onContextMenu={onContextMenu}
                        onPointerDown={onPointerDown}
                    >
                        <CardPreview cardId="bolt" cardName="Lightning Bolt">
                            <div>face</div>
                        </CardPreview>
                    </div>
                </GameContext>
            );
            return { ...utils, onClick, onContextMenu, onPointerDown };
        }

        it("a click on the dock's printed toggle does not reach the card", () => {
            const { container, onClick, onContextMenu, onPointerDown } =
                renderWithCardHandlers();
            const root = container.querySelector(
                "[data-slot=context-menu-trigger]"
            )!.firstElementChild as HTMLElement;

            hoverEnter(root);
            dwellPast();
            expect(dock()).toBeTruthy();

            const toggle = document.querySelector(
                '[data-card-preview-dock] [data-preview-mode="printed"]'
            ) as HTMLElement;
            act(() => {
                fireEvent.pointerDown(toggle, { button: 0 });
                toggle.click();
            });

            // The toggle still works…
            expect(
                document.querySelector(
                    '[data-card-preview-dock] img[alt*="(printed)"]'
                )
            ).toBeTruthy();
            // …and the card saw nothing.
            expect(onClick).not.toHaveBeenCalled();
            expect(onPointerDown).not.toHaveBeenCalled();
            expect(onContextMenu).not.toHaveBeenCalled();
        });

        it("a click on the pinned preview's printed toggle does not reach the card", () => {
            const { container, onClick, onContextMenu, onPointerDown } =
                renderWithCardHandlers();
            const root = container.querySelector(
                "[data-slot=context-menu-trigger]"
            )!.firstElementChild as HTMLElement;

            rightPress(root);
            release();
            onPointerDown.mockClear();
            expect(anchored()).toBeTruthy();

            const toggle = document.querySelector(
                '[data-card-preview-anchored] [data-preview-mode="printed"]'
            ) as HTMLElement;
            act(() => {
                fireEvent.pointerDown(toggle, { button: 0 });
                toggle.click();
            });

            expect(
                document.querySelector(
                    '[data-card-preview-anchored] img[alt*="(printed)"]'
                )
            ).toBeTruthy();
            expect(anchored()).toBeTruthy();
            expect(onClick).not.toHaveBeenCalled();
            expect(onPointerDown).not.toHaveBeenCalled();
            expect(onContextMenu).not.toHaveBeenCalled();
        });

        it("a right-click inside a preview surface does not reach the card", () => {
            const { container, onContextMenu } = renderWithCardHandlers();
            const root = container.querySelector(
                "[data-slot=context-menu-trigger]"
            )!.firstElementChild as HTMLElement;

            rightPress(root);
            release();
            const panel = anchored() as HTMLElement;
            act(() => {
                fireEvent.contextMenu(panel);
            });
            expect(onContextMenu).not.toHaveBeenCalled();
        });
    });

    // Spatial-board flattening: CardTilt3D wraps the card in
    // `transform-style: preserve-3d` around an `overflow-hidden` box, which
    // flattens the subtree so a real right-click hit-tests to the flattening
    // wrapper — an ANCESTOR of the CardPreview container — never reaching a
    // handler bound on the container. The gesture must therefore bind on the
    // tilt root, to which the flattened event bubbles. jsdom has no 3D
    // hit-testing, so we model the outcome: the event TARGETS an ancestor.
    describe("board tilt flattening — right-press binds on the tilt root", () => {
        function renderInTilt(inTrigger = false) {
            const preview = (
                <div data-card-tilt-root>
                    <div data-card-tilt>
                        <div className="overflow-hidden">
                            <CardPreview
                                cardId="bolt"
                                cardName="Lightning Bolt"
                            >
                                <div>face</div>
                            </CardPreview>
                        </div>
                    </div>
                </div>
            );
            return render(
                <GameContext value={GAME_CTX}>
                    {inTrigger ? (
                        <div data-slot="context-menu-trigger">{preview}</div>
                    ) : (
                        preview
                    )}
                </GameContext>
            );
        }

        it("opens the preview from a right-click that targets the flattening wrapper (ancestor of the container)", () => {
            const { container } = renderInTilt();
            const tiltRoot = container.querySelector(
                "[data-card-tilt-root]"
            ) as HTMLElement;
            const flatWrapper = container.querySelector(
                ".overflow-hidden"
            ) as HTMLElement;

            // The event targets the flattening wrapper — NOT inside the
            // CardPreview container — exactly as the real flattened board does.
            act(() => {
                fireEvent.pointerDown(flatWrapper, { button: 2 });
            });
            release();
            expect(anchored()).toBeTruthy();

            // The tilt root (not the container) is the "inside" boundary: a
            // second right-click on the wrapper toggles it CLOSED instead of the
            // outside-click listener racing it closed-then-reopened.
            act(() => {
                fireEvent.pointerDown(flatWrapper, { button: 2 });
            });
            release();
            expect(anchored()).toBeNull();

            // A pointerdown genuinely OUTSIDE the tilt root still closes it.
            act(() => {
                fireEvent.pointerDown(tiltRoot, { button: 2 });
            });
            release();
            expect(anchored()).toBeTruthy();
            act(() => {
                fireEvent.pointerDown(document.body);
            });
            expect(anchored()).toBeNull();
        });

        it("opens the preview from a right-click even inside a context-menu trigger (ability card)", () => {
            const { container } = renderInTilt(true);
            const flatWrapper = container.querySelector(
                ".overflow-hidden"
            ) as HTMLElement;

            act(() => {
                fireEvent.pointerDown(flatWrapper, { button: 2 });
            });
            release();
            // Right-click is reserved for the preview even on an ability card:
            // the ability ContextMenu opens on LEFT click (a synthesized,
            // untrusted `contextmenu`), so the real right-press no longer
            // collides with it. See ui/context-menu.tsx.
            expect(anchored()).toBeTruthy();
        });
    });

    // Issue #1994 (PR #2279 review round 4): a TAPPED battlefield permanent
    // rotates its visual and sets `pointer-events: none` on an INNER layer
    // (`[data-tap-visual]`, `board-battlefield-card.tsx`) that sits between
    // the tilt root and CardPreview's own container — so a real touch
    // landing on the rotated art hit-tests to the tilt root (an ancestor of
    // this container, same reasoning as the right-press binding above), not
    // to this container itself. The mobile long-press gesture used to be
    // bound as plain React `onTouch*` props directly on the container, which
    // would never receive that touch. It now binds imperatively on the same
    // `[data-card-tilt-root]` ancestor.
    describe("tap inert layer — long-press binds on the tilt root (#1994 round 4)", () => {
        function renderTapped() {
            const preview = (
                <div data-card-tilt-root>
                    <div data-card-tilt>
                        <div data-tap-visual style={{ pointerEvents: "none" }}>
                            <div className="overflow-hidden">
                                <CardPreview
                                    cardId="bolt"
                                    cardName="Lightning Bolt"
                                >
                                    <div>face</div>
                                </CardPreview>
                            </div>
                        </div>
                    </div>
                </div>
            );
            return render(
                <GameContext value={GAME_CTX}>{preview}</GameContext>
            );
        }

        it("opens the mobile long-press overlay from a touch that targets the tilt root, not the inert container beneath it", () => {
            const { container } = renderTapped();
            const tiltRoot = container.querySelector(
                "[data-card-tilt-root]"
            ) as HTMLElement;

            act(() => {
                fireEvent.touchStart(tiltRoot, {
                    touches: [{ clientX: 10, clientY: 10 }],
                });
                vi.advanceTimersByTime(400);
            });

            const overlay = document.querySelector(".fixed.inset-0");
            expect(overlay).toBeTruthy();
        });

        it("suppresses the right-button path after a touch on the tilt root (sawTouchRef still set from the imperative binding)", () => {
            const { container } = renderTapped();
            const tiltRoot = container.querySelector(
                "[data-card-tilt-root]"
            ) as HTMLElement;

            act(() => {
                fireEvent.touchStart(tiltRoot, {
                    touches: [{ clientX: 10, clientY: 10 }],
                });
            });
            rightPress(tiltRoot);
            release();

            expect(anchored()).toBeNull();
        });
    });
});

// ADR 0103 §9 / issue #2728 — the Engine View slot, per SURFACE.
//
// Round-1 review finding 3: deleting the `compactEngineView` prop from
// `<CardPreviewDock>` left `src/components/cards` and `src/components/editing`
// fully green, so the compact-vs-full wiring — the issue's own "lateral zoom
// carries an 'Alt: engine view' affordance" — had zero coverage, and neither
// the mobile long-press overlay nor the anchored pin had a through-the-surface
// assertion that it renders the FULL slot. `check:ui`'s surface walks
// (`scripts/ui-gate/surfaces.ts`) have no dedicated walk for any of them
// either, so these dom assertions are the only net. They render a REAL card
// id so the badge comes off the real
// `CardDefinition` through `buildPreviewBody`, not off a hand-built body.
describe("CardPreview — Engine View slot per surface (issue #2728)", () => {
    const BOLT_ID = getCardByName("Lightning Bolt").id;

    // Admin by default: the slot is admin-only (issue #7430).
    function renderRealCardOnBoard(isAdmin = true) {
        return render(
            <EngineViewAccessContext value={isAdmin}>
                <GameContext value={GAME_CTX}>
                    <CardPreview cardId={BOLT_ID} cardName="Lightning Bolt">
                        <div>face</div>
                    </CardPreview>
                </GameContext>
            </EngineViewAccessContext>
        );
    }

    beforeEach(() => {
        vi.useFakeTimers();
        resetPreviewSingleton();
    });
    afterEach(() => {
        vi.runOnlyPendingTimers();
        vi.useRealTimers();
        cleanup();
    });

    it("the desktop lateral zoom (hover dock) renders the COMPACT form — badge + hint, no header, no tree well", () => {
        const { container } = renderRealCardOnBoard();
        const root = container.firstElementChild as HTMLElement;
        hoverEnter(root);
        dwellPast();

        const panel = dock()!;
        expect(panel).toBeTruthy();
        expect(panel.textContent).toContain("Alt: engine view");
        expect(panel.textContent).toContain("DSL");
        expect(panel.querySelector("[data-engine-view-slot]")).toBeNull();
        expect(panel.querySelector("[data-engine-view-tree]")).toBeNull();
    });

    // The FULL PATH for issue #2704, and the reason this assertion lives here
    // rather than in `card-preview-engine-view.test.tsx`: nothing between
    // `CardPreview` and the tree is stubbed. The real registry hands
    // `buildPreviewBody` Lightning Bolt's real `CardDefinition`, that reducer
    // derives `engineTree`, `CardPreviewFace` forwards it, and the slot mounts
    // it. Any link dropping the field — a reducer that forgets to set it, a
    // face that forgets to spread it — reds here and nowhere else (`.claude/
    // rules/gre-development.md` § Frontend wiring analysis).
    it("the anchored pin renders the FULL slot — eyebrow header + the real Engine View tree (#2704)", () => {
        const { container } = renderRealCardOnBoard();
        const root = container.firstElementChild as HTMLElement;
        rightPress(root);
        release();

        const panel = anchored()!;
        expect(panel).toBeTruthy();
        expect(panel.textContent).toContain("Engine view");
        expect(panel.textContent).not.toContain("Alt: engine view");
        expect(panel.querySelector("[data-engine-view-slot]")).not.toBeNull();
        // Collapsed on open (issue #9162): no well until the viewer expands.
        expect(panel.querySelector("[data-engine-view-tree]")).toBeNull();
        fireEvent.click(panel.querySelector("[data-engine-view-toggle]")!);
        const well = panel.querySelector("[data-engine-view-tree]")!;
        expect(well).not.toBeNull();
        // Lightning Bolt's real definition: one target group, one `dealDamage`
        // Op, no hand-written body.
        expect(well.querySelector("[data-engine-view-nodes]")).not.toBeNull();
        expect(well.textContent).toContain("target #0");
        expect(well.textContent).toContain("dealDamage");
        expect(well.textContent).toContain("1/1 declarative");
        expect(well.querySelector("[data-engine-view-report]")).toBeNull();
    });

    it("a non-admin gets no engine view on the dock (no slot, no Alt hint) or the long-press overlay (issue #7430)", () => {
        const { container } = renderRealCardOnBoard(false);
        const root = container.firstElementChild as HTMLElement;
        hoverEnter(root);
        dwellPast();
        const panel = dock()!;
        expect(panel).toBeTruthy();
        expect(panel.textContent).not.toContain("Alt: engine view");
        expect(panel.textContent).not.toContain("DSL");
        hoverLeave(root);

        act(() => {
            fireEvent.touchStart(root, {
                touches: [{ clientX: 10, clientY: 10 }],
            });
            vi.advanceTimersByTime(400);
        });
        expect(document.querySelector("[data-engine-view-slot]")).toBeNull();
        expect(document.body.textContent).not.toContain("Engine view");
    });

    it("the mobile long-press overlay renders the FULL slot", () => {
        const { container } = renderRealCardOnBoard();
        const root = container.firstElementChild as HTMLElement;

        act(() => {
            fireEvent.touchStart(root, {
                touches: [{ clientX: 10, clientY: 10 }],
            });
            vi.advanceTimersByTime(400);
        });

        const overlay = document.querySelector(".fixed.inset-0")!;
        expect(overlay).toBeTruthy();
        expect(overlay.textContent).toContain("Engine view");
        expect(overlay.textContent).not.toContain("Alt: engine view");
        expect(overlay.querySelector("[data-engine-view-slot]")).not.toBeNull();
        expect(overlay.querySelector("[data-engine-view-tree]")).toBeNull();
        fireEvent.click(overlay.querySelector("[data-engine-view-toggle]")!);
        expect(overlay.querySelector("[data-engine-view-tree]")).not.toBeNull();
    });
});
