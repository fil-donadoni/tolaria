// Issue #11967 — a Playbook candidate label names a permanent that has a
// same-named one beside it by its instance id ("Savannah Lions [131]"). The
// owner reads the same position on the real board and must find that copy, so
// the review board shows the id on exactly the permanents it is given — and
// no game board ever shows one.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import type { CardInstance, Player } from "~/types/game";
import type { CardVisualState } from "~/types/battlefield";
import { GameContext } from "~/hooks/useGameContext";

const MOTION_PROPS = new Set([
    "initial",
    "animate",
    "transition",
    "layout",
    "layoutId",
    "onAnimationComplete",
]);
vi.mock("motion/react", () => ({
    useReducedMotion: () => false,
    motion: new Proxy(
        {},
        {
            get:
                () =>
                (props: {
                    children?: React.ReactNode;
                    [k: string]: unknown;
                }) => {
                    const domProps: Record<string, unknown> = {};
                    for (const [k, v] of Object.entries(props)) {
                        if (k === "children" || MOTION_PROPS.has(k)) continue;
                        domProps[k] = v;
                    }
                    return <div {...domProps}>{props.children}</div>;
                },
        }
    ),
}));

vi.mock("../../cards/card-image", () => ({
    default: ({ card }: { card: CardInstance | { id: string } }) => (
        <div
            data-testid="card-image"
            data-card-id={"id" in card ? card.id : "?"}
        />
    ),
}));
vi.mock("../card-tilt-3d", () => ({
    default: ({ children }: { children: React.ReactNode }) => (
        <div data-card-tilt-root>{children}</div>
    ),
}));

import BoardBattlefieldCard from "../board-battlefield-card";
import { CardIdBadgeContext } from "~/hooks/cardIdBadgeContext";

// "Bird Maiden" (ARN) — a real 1/2 creature def so the P/T badge resolves.
const CREATURE_DEF_ID = "5c1ba0b9-db01-447f-90cc-a2fc2c24146e";

function makeCreature(id: string): CardInstance {
    return {
        id,
        card: { id: CREATURE_DEF_ID },
        controllerId: "me",
        ownerId: "me",
        zone: "battlefield",
        isTapped: false,
        types: ["Creature"],
    } as CardInstance;
}

function makePlayer(battlefield: CardInstance[]): Player {
    return {
        id: "me",
        name: "me",
        bgColor: "#000",
        life: 20,
        hand: [],
        library: { count: 0 },
        graveyard: [],
        exile: [],
        battlefield,
        manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
    };
}

const NEUTRAL_VS: CardVisualState = {
    interactive: false,
    enabled: false,
    dimmed: false,
    combatOffset: "",
    ringClass: "",
    badge: null,
};

function renderCard(card: CardInstance, badged?: ReadonlySet<string>) {
    const value = {
        gameId: "game-id" as never,
        playerId: "me",
        activePlayerId: "me",
        priorityPlayerId: "me",
        phase: "PRECOMBAT_MAIN",
        turn: 1,
        engineTurn: 1,
        stackCount: 0,
        stackItems: [],
        allPlayers: [makePlayer([card])],
        showAllCards: false,
        debugAllActions: false,
        onSwitchGame: () => {},
    } as React.ContextType<typeof GameContext>;
    const board = (
        <GameContext value={value}>
            <BoardBattlefieldCard card={card} vs={NEUTRAL_VS} />
        </GameContext>
    );
    return render(
        badged ? (
            <CardIdBadgeContext value={badged}>{board}</CardIdBadgeContext>
        ) : (
            board
        )
    );
}

describe("battlefield instance-id badge (issue #11967)", () => {
    beforeEach(() => cleanup());

    it("shows the id of a permanent the board names", () => {
        const { container } = renderCard(makeCreature("131"), new Set(["131"]));
        const badge = container.querySelector("[data-instance-id-badge]");
        expect(badge?.textContent).toBe("131");
        expect(badge?.getAttribute("title")).toBe(
            "Named [131] in the candidates"
        );
    });

    it("shows nothing on a permanent the board does not name", () => {
        const { container } = renderCard(makeCreature("132"), new Set(["131"]));
        expect(container.querySelector("[data-instance-id-badge]")).toBeNull();
    });

    it("shows nothing outside a review board", () => {
        const { container } = renderCard(makeCreature("131"));
        expect(container.querySelector("[data-instance-id-badge]")).toBeNull();
    });
});
