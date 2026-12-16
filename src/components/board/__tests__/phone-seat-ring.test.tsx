// The seat medallion on a phone (issue #13112, owner verdict on issue #11698):
//   portrait  — the viewer's ring IS the bar's life tab (life inside), the
//               opponent's ring sits at the end of their hand band, left of
//               the piles column;
//   landscape — both rings in the left rail, life in a pill under each.
// Both: the ring is the seat's target-arrow anchor and target surface, lit in
// the seat's hue on that seat's turn, a count badge when counters exist, and a
// tap opens the counters sheet (one 48px row per counter, with the sentence
// the desktop tooltip says) whenever the seat is not a legal target.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent, cleanup, within } from "@testing-library/react";
import type { Player } from "~/types/game";
import type { ViewportMode } from "~/hooks/useViewportMode";
import { GameContext } from "~/hooks/useGameContext";
import {
    PendingChoiceBufferContext,
    type PendingChoiceBuffer,
} from "~/hooks/usePendingChoiceBuffer";
import { PORTRAIT_OPPONENT_SEAT_ANCHOR } from "~/lib/portrait-board-bands";
import {
    LANDSCAPE_OPPONENT_SEAT_ANCHOR,
    LANDSCAPE_VIEWER_SEAT_ANCHOR,
} from "~/lib/landscape-board-bands";

const selectTargetSpy = vi.fn();
vi.mock("convex/react", () => ({
    useMutation: () => selectTargetSpy,
}));

const viewportHolder = vi.hoisted(() => ({ mode: "portrait" as ViewportMode }));
vi.mock("~/hooks/useViewportMode", () => ({
    useViewportMode: () => viewportHolder.mode,
}));
vi.mock("~/hooks/useIsPortrait", () => ({
    useIsPortrait: () => viewportHolder.mode === "portrait",
}));

import BoardPlayer from "../board-player";
import ControllerLifeTab from "../controller-life-tab";

function makePlayer(id: string, overrides: Partial<Player> = {}): Player {
    return {
        id,
        name: `${id}-name`,
        bgColor: "#000",
        life: 20,
        hand: [],
        library: [],
        graveyard: [],
        exile: [],
        battlefield: [],
        manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
        ...overrides,
    };
}

const buffer = {
    buffer: [],
    toggle: vi.fn(),
    clear: vi.fn(),
    submit: vi.fn(async () => {}),
    isPending: false,
    lastError: null,
    dismissError: vi.fn(),
} as unknown as PendingChoiceBuffer;

type Ctx = React.ContextType<typeof GameContext>;

function makeContext(overrides: Partial<NonNullable<Ctx>> = {}): Ctx {
    return {
        gameId: "game-id" as never,
        playerId: "me",
        activePlayerId: "opp",
        priorityPlayerId: "opp",
        phase: "PRECOMBAT_MAIN",
        turn: 1,
        engineTurn: 1,
        stackCount: 0,
        stackItems: [],
        allPlayers: [],
        showAllCards: false,
        debugAllActions: false,
        ...overrides,
    } as Ctx;
}

function wrap(node: React.ReactNode, ctx: Partial<NonNullable<Ctx>> = {}) {
    return render(
        <GameContext value={makeContext(ctx)}>
            <PendingChoiceBufferContext value={buffer}>
                {node}
            </PendingChoiceBufferContext>
        </GameContext>
    );
}

const COUNTED = { poisonCounters: 3, energyCounters: 2 } as const;

function ringOf(id: string): HTMLElement {
    const ring = document.querySelector<HTMLElement>(
        `[data-seat-ring="${id}"]`
    );
    if (!ring) throw new Error(`no seat ring for ${id}`);
    return ring;
}

function sheetRows(): HTMLElement[] {
    return Array.from(
        document.querySelectorAll<HTMLElement>("[data-seat-counter-row]")
    );
}

beforeEach(() => {
    cleanup();
    selectTargetSpy.mockClear();
    viewportHolder.mode = "portrait";
});

describe("portrait (A): the opponent's ring by their hand", () => {
    it("renders a ring, not the compact nameplate, anchored left of the piles column", () => {
        const { container } = wrap(
            <BoardPlayer player={makePlayer("opp")} side="top" />
        );
        const anchor = container.firstElementChild as HTMLElement;
        expect(anchor.className).toContain(PORTRAIT_OPPONENT_SEAT_ANCHOR);
        const ring = ringOf("opp");
        // The ring is the seat's one arrow anchor.
        const anchors = container.querySelectorAll(
            "[data-arrow-anchor-player]"
        );
        expect(anchors).toHaveLength(1);
        expect(anchors[0]).toBe(ring);
        expect(ring.dataset.seatRingLife).toBe("inside");
        expect(ring.textContent).toContain("20");
    });

    it("lights in the opponent's hue on the opponent's turn only", () => {
        wrap(<BoardPlayer player={makePlayer("opp")} side="top" />, {
            activePlayerId: "opp",
        });
        expect(
            ringOf("opp")
                .querySelector("[data-seat-medallion-ring]")
                ?.getAttribute("data-seat-medallion-ring")
        ).toBe("opponent");
        cleanup();
        wrap(<BoardPlayer player={makePlayer("opp")} side="top" />, {
            activePlayerId: "me",
        });
        expect(
            ringOf("opp")
                .querySelector("[data-seat-medallion-ring]")
                ?.getAttribute("data-seat-medallion-ring")
        ).toBe("none");
    });
});

describe("portrait (A): the viewer's seat lives in the bar", () => {
    it("the board carries no viewer anchor — the bar's ring is the one", () => {
        const { container } = wrap(
            <BoardPlayer player={makePlayer("me")} side="bottom" />
        );
        expect(
            container.querySelector("[data-arrow-anchor-player]")
        ).toBeNull();
        expect(container.querySelector("[data-seat-ring]")).toBeNull();
    });

    it("the mana pool keeps a home on the board", () => {
        const { container } = wrap(
            <BoardPlayer
                player={makePlayer("me", {
                    manaPool: { W: 0, U: 2, B: 0, R: 0, G: 0, C: 0 },
                })}
                side="bottom"
            />
        );
        expect(
            container.querySelector('[data-testid="mana-pool"]')
        ).not.toBeNull();
    });

    it("the life tab IS the viewer's ring: life inside, shown once, the arrow anchor", () => {
        wrap(<ControllerLifeTab me={makePlayer("me", { life: 17 })} />, {
            activePlayerId: "me",
        });
        const ring = ringOf("me");
        expect(ring?.getAttribute("data-arrow-anchor-player")).toBe("me");
        expect(ring.dataset.seatRingLife).toBe("inside");
        expect(ring.textContent).toContain("17");
        // Life is shown once per seat: the opponent's total is on their own
        // ring, never a `vs N` line under the viewer's.
        expect(document.body.textContent).not.toContain("vs ");
        expect(
            ring
                .querySelector("[data-seat-medallion-ring]")
                ?.getAttribute("data-seat-medallion-ring")
        ).toBe("self");
    });

    it("a tap targets the viewer when they are a legal target", () => {
        wrap(<ControllerLifeTab me={makePlayer("me")} />, {
            pendingTarget: {
                playerId: "me",
                targetType: "player",
                selected: [],
            } as never,
        });
        fireEvent.click(ringOf("me"));
        expect(selectTargetSpy).toHaveBeenCalledWith(
            expect.objectContaining({ targetType: "player", targetId: "me" })
        );
        expect(sheetRows()).toHaveLength(0);
    });

    it("a tap opens the counters sheet otherwise", () => {
        wrap(<ControllerLifeTab me={makePlayer("me", COUNTED)} />);
        fireEvent.click(ringOf("me"));
        expect(selectTargetSpy).not.toHaveBeenCalled();
        expect(sheetRows().map((r) => r.textContent)).toEqual([
            expect.stringContaining("3 poison counters (lose at 10)"),
            expect.stringContaining("2 energy counters"),
        ]);
    });
});

describe("landscape (B): both rings in the left rail, life in a pill", () => {
    beforeEach(() => {
        viewportHolder.mode = "landscape-compact";
    });

    it.each([
        ["top", "opp", LANDSCAPE_OPPONENT_SEAT_ANCHOR],
        ["bottom", "me", LANDSCAPE_VIEWER_SEAT_ANCHOR],
    ] as const)(
        "%s seat: ring at the rail anchor, life below",
        (side, id, anchorClass) => {
            const { container } = wrap(
                <BoardPlayer
                    player={makePlayer(id, { life: 13 })}
                    side={side}
                />
            );
            expect(
                (container.firstElementChild as HTMLElement).className
            ).toContain(anchorClass);
            const ring = ringOf(id);
            expect(ring.getAttribute("data-arrow-anchor-player")).toBe(id);
            expect(ring.dataset.seatRingLife).toBe("below");
            expect(
                within(ring).getByText("13").closest("[data-seat-ring-pill]")
            ).not.toBeNull();
            expect(
                container.querySelectorAll("[data-arrow-anchor-player]")
            ).toHaveLength(1);
        }
    );
});

describe("both: tap target, count badge, the counters sheet", () => {
    it("the ring is a ≥44px tap target", () => {
        wrap(<BoardPlayer player={makePlayer("opp")} side="top" />);
        expect(ringOf("opp").className).toMatch(/\bmin-h-11\b/);
        expect(ringOf("opp").className).toMatch(/\bmin-w-11\b/);
    });

    it("a count badge shows how many counters are live, none when there are none", () => {
        wrap(<BoardPlayer player={makePlayer("opp", COUNTED)} side="top" />);
        expect(
            ringOf("opp").querySelector("[data-seat-ring-count]")?.textContent
        ).toBe("2");
        cleanup();
        wrap(<BoardPlayer player={makePlayer("opp")} side="top" />);
        expect(
            ringOf("opp").querySelector("[data-seat-ring-count]")
        ).toBeNull();
    });

    it("a tap on a legal target seat targets it and opens nothing", () => {
        wrap(<BoardPlayer player={makePlayer("opp", COUNTED)} side="top" />, {
            pendingTarget: {
                playerId: "me",
                targetType: "player",
                selected: [],
            } as never,
        });
        fireEvent.click(ringOf("opp"));
        expect(selectTargetSpy).toHaveBeenCalledWith(
            expect.objectContaining({ targetType: "player", targetId: "opp" })
        );
        expect(sheetRows()).toHaveLength(0);
    });

    it("a tap elsewhere opens the sheet: every live counter, one 48px row each, with its sentence", () => {
        viewportHolder.mode = "landscape-compact";
        wrap(
            <BoardPlayer
                player={makePlayer("opp", {
                    ...COUNTED,
                    experienceCounters: 1,
                    speed: 2,
                })}
                side="top"
            />,
            {
                playerRestrictions: [
                    { playerId: "opp", kind: "cantCastSpells" },
                ] as never,
            }
        );
        fireEvent.click(ringOf("opp"));
        const rows = sheetRows();
        expect(rows.map((r) => r.textContent)).toEqual([
            expect.stringContaining("3 poison counters (lose at 10)"),
            expect.stringContaining(
                "Speed 2 (raised once on each of your turns when an opponent loses life)"
            ),
            expect.stringContaining("2 energy counters"),
            expect.stringContaining("1 experience counter"),
            expect.stringContaining(
                "Can't cast spells for the rest of the game"
            ),
        ]);
        for (const row of rows) expect(row.className).toMatch(/\bmin-h-12\b/);
    });
});
