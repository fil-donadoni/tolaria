// Player plaque states (ADR 0103, AC: "plaque states render for
// active / attacked / low life").
//
// The precedence itself is proved in `src/lib/__tests__/board-chrome-v4.test.ts`
// (a rendered plaque only ever shows the winner, so a DOM test cannot see that
// `attacked` beat `low`). What THIS file proves is the wiring, which the pure
// test cannot reach: that `BoardPlayer` actually derives `underAttack` from the
// projected combat state and hands it to the plaque, and that each state paints
// a distinguishable ring. Drop the `underAttack` prop from `board-player.tsx`
// and the attacked case below goes red.
//
// It also pins that the 88px seat medallion (issue #11676) belongs to the
// FULL plaque only: a phone draws the seat as a 44px ring instead
// (`phone-seat-ring.tsx`, issue #13112).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import type { Combat, Player } from "~/types/game";
import type { ViewportMode } from "~/hooks/useViewportMode";
import { GameContext } from "~/hooks/useGameContext";
import {
    PendingChoiceBufferContext,
    type PendingChoiceBuffer,
} from "~/hooks/usePendingChoiceBuffer";

vi.mock("convex/react", () => ({ useMutation: () => vi.fn() }));

const ho = vi.hoisted(() => ({ portrait: false }));
vi.mock("~/hooks/useIsPortrait", () => ({ useIsPortrait: () => ho.portrait }));

const viewportHolder = vi.hoisted(() => ({ mode: "desktop" as ViewportMode }));
vi.mock("~/hooks/useViewportMode", () => ({
    useViewportMode: () => viewportHolder.mode,
}));

import BoardPlayer from "../board-player";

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

function makeCombat(overrides: Partial<Combat> = {}): Combat {
    return {
        attackerIds: [],
        confirmed: false,
        blockerAssignments: {},
        blockersConfirmed: false,
        ...overrides,
    };
}

type Ctx = React.ContextType<typeof GameContext>;

const buffer = {
    buffer: [],
    toggle: vi.fn(),
    clear: vi.fn(),
    submit: vi.fn(async () => {}),
    isPending: false,
    lastError: null,
    dismissError: vi.fn(),
    reportError: vi.fn(),
} as unknown as PendingChoiceBuffer;

function renderPlaque(player: Player, ctx: Partial<NonNullable<Ctx>> = {}) {
    const { container } = render(
        <GameContext
            value={
                {
                    gameId: "game-id" as never,
                    playerId: "me",
                    activePlayerId: "opp",
                    priorityPlayerId: "opp",
                    phase: "DECLARE_ATTACKERS",
                    turn: 1,
                    engineTurn: 1,
                    stackCount: 0,
                    stackItems: [],
                    allPlayers: [],
                    showAllCards: false,
                    debugAllActions: false,
                    ...ctx,
                } as Ctx
            }
        >
            <PendingChoiceBufferContext value={buffer}>
                <BoardPlayer player={player} side="bottom" />
            </PendingChoiceBufferContext>
        </GameContext>
    );
    return container.querySelector<HTMLElement>(
        `[data-arrow-anchor-player="${player.id}"]`
    )!;
}

beforeEach(() => {
    cleanup();
    ho.portrait = false;
    viewportHolder.mode = "desktop";
});

/** The ring's own shadow: the seat's state is painted there, never as a box
 *  around the whole seat (issue #13159, prototype variant A). */
function ringShadow(plate: HTMLElement): string {
    expect(plate.style.boxShadow).toBe("");
    return plate.querySelector<HTMLElement>("[data-seat-medallion-ring]")!.style
        .boxShadow;
}

describe("plaque states (ADR 0103, issue #2727)", () => {
    it("rests with no state and no ring", () => {
        const plate = renderPlaque(makePlayer("me"));
        expect(plate.dataset.plaqueState).toBeUndefined();
        expect(ringShadow(plate)).not.toContain("--color-");
    });

    it("active — the seat holding priority glows, with no second ring line", () => {
        const plate = renderPlaque(makePlayer("me"), {
            priorityPlayerId: "me",
        });
        expect(plate.dataset.plaqueState).toBe("active");
        expect(ringShadow(plate)).toContain("--color-secondary-accent");
        expect(ringShadow(plate)).not.toContain("0 0 0 2px");
    });

    it("low life — a seat at or under the threshold wears the danger ring", () => {
        const plate = renderPlaque(makePlayer("me", { life: 3 }));
        expect(plate.dataset.plaqueState).toBe("low");
        expect(ringShadow(plate)).toContain("--color-danger");
    });

    it("attacked — derived from the REAL projected combat, not a prop the caller invents", () => {
        // `BoardPlayer` reads `combat` + `activePlayerId` off the game context
        // (CR 506.2: the defending player is the non-active one) and hands the
        // result to the presentational plaque. Without that derivation this
        // renders the resting plaque.
        const plate = renderPlaque(makePlayer("me"), {
            activePlayerId: "opp",
            combat: makeCombat({ attackerIds: ["bear"] }),
        });
        expect(plate.dataset.plaqueState).toBe("attacked");
        expect(ringShadow(plate)).toContain("--color-signal-opponent");
    });

    // The turn's glow is a slow light; a state the player must act on is not.
    it("paints the state over the turn glow, and faster than it", () => {
        const plate = renderPlaque(makePlayer("me", { life: 3 }), {
            activePlayerId: "me",
        });
        const ring = plate.querySelector<HTMLElement>(
            "[data-seat-medallion-ring]"
        )!;
        expect(ring.style.boxShadow).toContain("--color-danger");
        expect(ring.style.boxShadow).not.toContain("--color-signal-self");
        expect(ring.style.transition).toContain("box-shadow 200ms");
        const glow = ring.parentElement!;
        expect(glow.style.boxShadow).toContain("--color-signal-self");
        expect(glow.style.transition).toContain("--motion-light");
    });

    it("attacked beats low life on the rendered plaque too", () => {
        const plate = renderPlaque(makePlayer("me", { life: 2 }), {
            activePlayerId: "opp",
            combat: makeCombat({ attackerIds: ["bear"] }),
        });
        expect(plate.dataset.plaqueState).toBe("attacked");
    });
});

describe("the seat medallion (issue #11676)", () => {
    function medallionOf(plate: HTMLElement) {
        return plate.querySelector<HTMLElement>("[data-seat-medallion]");
    }
    function ringOf(plate: HTMLElement) {
        return plate.querySelector<HTMLElement>("[data-seat-medallion-ring]")!;
    }

    it("the full plaque carries it: the initial in the ring, the life in the pill", () => {
        const plate = renderPlaque(
            makePlayer("me", { name: "jace", life: 17 })
        );
        expect(medallionOf(plate)).toBeTruthy();
        expect(ringOf(plate).textContent).toBe("J");
        const life = plate.querySelector<HTMLElement>(
            "[data-seat-medallion-life]"
        );
        expect(life?.textContent).toBe("17");
    });

    it("lights the viewer's ring in the self hue on the viewer's turn", () => {
        const plate = renderPlaque(makePlayer("me"), { activePlayerId: "me" });
        expect(ringOf(plate).dataset.seatMedallionRing).toBe("self");
        expect(ringOf(plate).style.color).toContain("--color-signal-self");
    });

    it("lights the opponent's ring in the opponent hue on the opponent's turn", () => {
        const plate = renderPlaque(makePlayer("opp"), {
            activePlayerId: "opp",
        });
        expect(ringOf(plate).dataset.seatMedallionRing).toBe("opponent");
        expect(ringOf(plate).style.color).toContain("--color-signal-opponent");
    });

    it("leaves the ring dark when it is the other seat's turn", () => {
        const plate = renderPlaque(makePlayer("me"), {
            activePlayerId: "opp",
        });
        expect(ringOf(plate).dataset.seatMedallionRing).toBe("none");
        expect(ringOf(plate).style.color).not.toContain("--color-signal");
    });

    // Issue #13134 — prototype variant A: no panel around the seat, the life
    // on a pill over the ring, the counter pills inside the medallion.
    it("draws no panel, puts the life on the ring's pill and the pills beside it", () => {
        const plate = renderPlaque(makePlayer("me", { life: 17 }));
        expect(plate.className).not.toMatch(/(^| )border( |$)/);
        expect(plate.className).not.toContain("bg-surface");
        expect(plate.className).not.toContain("backdrop-blur");
        const medallion = medallionOf(plate)!;
        expect(
            medallion.querySelector("[data-seat-medallion-life]")?.textContent
        ).toBe("17");
        expect(medallion.querySelector("[data-counter-pills]")).toBeTruthy();
    });

    // Issue #13159 — the owner's prototype, not a bigger cousin of it: a small
    // pill in the ring's hue that leaves the portrait visible.
    it("hooks a small life pill to the ring, edged in the ring's hue", () => {
        const pillOf = (plate: HTMLElement) =>
            plate.querySelector<HTMLElement>("[data-seat-medallion-life]")!;
        const lit = pillOf(
            renderPlaque(makePlayer("me"), { activePlayerId: "me" })
        );
        expect(lit.className).toMatch(/(^| )h-9( |$)/);
        expect(lit.querySelector(".type-display")).toBeNull();
        expect(lit.style.borderColor).toContain("--color-signal-self");
        cleanup();
        const dark = pillOf(renderPlaque(makePlayer("me")));
        expect(dark.style.borderColor).toContain("--hairline-strong");
    });

    it("keeps one footprint whatever the name and the life", () => {
        const short = medallionOf(
            renderPlaque(makePlayer("me", { name: "Al", life: 1 }))
        )!.className;
        cleanup();
        const long = medallionOf(
            renderPlaque(
                makePlayer("me", {
                    name: "An extremely long nickname for a seat",
                    life: -120,
                })
            )
        )!.className;
        expect(long).toBe(short);
        expect(short).toMatch(/(^| )h-\d/);
        expect(short).toMatch(/(^| )w-\d/);
    });

    // Issue #13159 — the prototype's `mc=1` case: every counter is the same
    // chip, and six of them wrap onto a second row beside the ring instead of
    // being cut off. The medallion's fixed height keeps the seat still.
    it("draws every counter as the same chip, wrapping beside the ring", () => {
        const plate = renderPlaque(
            makePlayer("me", {
                poisonCounters: 3,
                energyCounters: 4,
                experienceCounters: 5,
                speed: 2,
            }),
            {
                playerRestrictions: [
                    { playerId: "me", kind: "cantGainLife" },
                    { playerId: "me", kind: "cantCastSpells" },
                ] as never,
            }
        );
        const row = plate.querySelector<HTMLElement>("[data-counter-pills]")!;
        expect(row.className).toContain("flex-wrap");
        expect(row.className).not.toContain("overflow-hidden");
        const chips = [...row.children] as HTMLElement[];
        expect(chips).toHaveLength(6);
        for (const chip of chips) {
            expect(chip.className).toContain("rounded-round");
            expect(chip.className).toMatch(/(^| )h-6( |$)/);
            expect(chip.className).toContain("border");
        }
        expect(new Set(chips.map((c) => c.className)).size).toBe(1);
    });

    it("a portrait phone draws no plaque for the viewer on the board — their ring is in the bar", () => {
        ho.portrait = true;
        viewportHolder.mode = "portrait";
        expect(renderPlaque(makePlayer("me"))).toBeNull();
    });

    it("a landscape phone draws the ring, not the medallion plaque", () => {
        viewportHolder.mode = "landscape-compact";
        const plate = renderPlaque(makePlayer("me"));
        expect(plate?.getAttribute("data-seat-ring")).toBe("me");
        expect(medallionOf(plate)).toBeNull();
    });
});
