// Issue #10466 — attaching Equipment to a host must not remount the host's card
// (and so its image). The renderer used to return a bare card for an
// unattached host and wrapper + cluster for an attached one: a different tree
// shape, so React unmounted and re-mounted the host on every attach.
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import type { CardInstance, Player } from "~/types/game";
import { GameContext } from "~/hooks/useGameContext";

vi.mock("~/hooks/useElementSize", () => ({
    useElementSize: () => ({
        ref: { current: null },
        size: { width: 900, height: 400 },
    }),
}));

vi.mock("convex/react", () => ({
    useQuery: () => undefined,
    useMutation: () => async () => {},
    useAction: () => async () => {},
}));

const DEFS: Record<string, { id: string; name: string }> = {
    "face-down-sentinel": {
        id: "face-down-sentinel",
        name: "Face-down creature",
    },
    "def-djinn": { id: "def-djinn", name: "Mahamoti Djinn" },
    "def-aura": { id: "def-aura", name: "Holy Strength" },
};
import {
    mockInstanceManaCost,
    type ManaCostSource,
} from "~/lib/testing/convex-cards-mock";
vi.mock("@convex/cards", () => ({
    getInstanceManaCost: (c: ManaCostSource) =>
        mockInstanceManaCost(c, (id: string) => DEFS[id] ?? null),
    getDefinition: (id: string) => DEFS[id] ?? { id, name: id },
    tryGetDefinition: (id: string) => DEFS[id],
}));

vi.mock("~/hooks/usePendingChoiceBuffer", () => ({
    usePendingChoiceBuffer: () => ({
        buffer: [],
        toggle: vi.fn(),
        clear: vi.fn(),
        submit: vi.fn(),
    }),
}));

const mounts: string[] = [];
vi.mock("../../cards/card-image", async () => {
    const { useEffect } = await import("react");
    function MountSpyImage({ card }: { card: { id: string } }) {
        useEffect(() => {
            mounts.push(card.id);
        }, [card.id]);
        return <div data-testid="card-image" />;
    }
    return { default: MountSpyImage };
});
vi.mock("../../cards/card-back", () => ({
    default: () => <div data-testid="card-back" />,
}));
vi.mock("~/hooks/useInertialScroll", () => ({
    useInertialScroll: () => ({ current: null }),
}));
vi.mock("../card-tilt-3d", () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("../combat-panels", () => ({ default: () => null }));

import BoardBattlefield from "../board-battlefield";

function permanent(id: string, extra: Partial<CardInstance>): CardInstance {
    return {
        id,
        card: { id: "def-djinn" },
        controllerId: "me",
        ownerId: "me",
        zone: "battlefield",
        isTapped: false,
        types: ["Creature"],
        ...extra,
    } as CardInstance;
}

function ui(battlefield: CardInstance[], exile: CardInstance[] = []) {
    const player: Player = {
        id: "me",
        name: "me",
        bgColor: "#000",
        life: 20,
        hand: [],
        library: { count: 0 },
        graveyard: [],
        exile,
        battlefield,
        manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
    };
    return (
        <GameContext
            value={
                {
                    gameId: "game-id" as never,
                    playerId: "me",
                    activePlayerId: "me",
                    priorityPlayerId: "me",
                    phase: "PRECOMBAT_MAIN",
                    turn: 1,
                    engineTurn: 1,
                    stackCount: 0,
                    stackItems: [],
                    allPlayers: [player],
                    showAllCards: false,
                    debugAllActions: false,
                    onSwitchGame: () => {},
                } as React.ContextType<typeof GameContext>
            }
        >
            <BoardBattlefield player={player} />
        </GameContext>
    );
}

describe("board-battlefield host tree shape (issue #10466)", () => {
    it("does not remount the host card when Equipment attaches and detaches", () => {
        mounts.length = 0;
        const host = permanent("host-1", {});
        const equipment = permanent("equip-1", {
            card: { id: "def-aura" },
            types: ["Artifact"],
            subtypes: ["Equipment"],
            attachedTo: "host-1",
        });
        const { rerender } = render(ui([host]));
        expect(mounts.filter((id) => id === "host-1")).toHaveLength(1);

        rerender(ui([host, equipment]));
        expect(mounts.filter((id) => id === "host-1")).toHaveLength(1);

        rerender(ui([host]));
        expect(mounts.filter((id) => id === "host-1")).toHaveLength(1);
    });
});

describe("a host with attachments AND cards held in exile (issue #15124)", () => {
    const host = permanent("host-1", {});
    const held = permanent("held-1", {
        zone: "exile",
        exiledByPermanentId: "host-1",
    } as Partial<CardInstance>);
    const equipment = permanent("equip-1", {
        card: { id: "def-aura" },
        types: ["Artifact"],
        subtypes: ["Equipment"],
        attachedTo: "host-1",
    });
    const heldPeek = (root: HTMLElement) =>
        root.querySelector<HTMLElement>(
            '[aria-label="1 attached — open pile"]'
        )!.parentElement!.style;

    it("gives each its own corner, so neither takes the other's click", () => {
        const { container, rerender } = render(ui([host], [held]));
        expect(heldPeek(container).left).toBe("-12%");

        rerender(ui([host, equipment], [held]));
        expect(heldPeek(container).left).toBe("");
        expect(heldPeek(container).right).toBe("-12%");
    });
});
