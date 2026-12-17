// Issue #11688 — the seat that looks at the board reaches the arrows: the REAL
// `Board` → `BoardSurface` → `BoardArrows`, given one projected combat state,
// paints it the other way round for the two players. Only Convex, the viewport
// hooks, unrelated chrome and the battlefield layout (replaced by a stub that
// publishes fixed permanent anchors) are stubbed.
import { afterEach, describe, expect, it, vi } from "vitest";
import { useEffect } from "react";
import { cleanup, render } from "@testing-library/react";
import { useArrowAnchors } from "~/hooks/arrowAnchorContext";
import type { CardInstance, Player } from "~/types/game";

vi.mock("~/hooks/useIsPortrait", () => ({ useIsPortrait: () => false }));
vi.mock("~/hooks/useViewportMode", () => ({
    useViewportMode: () => "desktop",
}));
vi.mock("~/hooks/useViewportHeight", () => ({
    useViewportHeight: () => 900,
}));
vi.mock("~/hooks/useElementSize", () => ({
    useElementSize: () => ({
        ref: { current: null },
        size: { width: 1200, height: 300 },
    }),
}));

const h = vi.hoisted(() => ({ state: undefined as unknown }));
vi.mock("convex/react", async () => {
    const { mockUseQueries } =
        await import("~/lib/testing/convex-react-query-mock");
    const resolve = () => h.state;
    return {
        useQuery: resolve,
        useQueries: mockUseQueries(resolve),
        useMutation: () => async () => {},
        useAction: () => async () => {},
    };
});
vi.mock("~/lib/image-preload", () => ({ preloadCardImages: () => {} }));
import {
    mockInstanceManaCost,
    type ManaCostSource,
} from "~/lib/testing/convex-cards-mock";
vi.mock("@convex/cards", () => ({
    getInstanceManaCost: (c: ManaCostSource) =>
        mockInstanceManaCost(c, (id: string) => ({ id, name: id })),
    getDefinition: (id: string) => ({ id, name: id }),
    tryGetDefinition: (id: string) => ({ id, name: id }),
    FACE_DOWN_CARD_ID: "__faceDownDef",
    getAllCards: () => [],
    tokenDefinitionId: () => "__tokenDef",
    tokenSpecFromDefinitionId: () => undefined,
}));

vi.mock("../controller", () => ({ default: () => null }));
vi.mock("../auto-pass-controller", () => ({ default: () => null }));
vi.mock("../pause-menu-dialog", () => ({ default: () => null }));
vi.mock("../board-notices", () => ({ default: () => null }));
vi.mock("../board-background", () => ({ default: () => null }));
vi.mock("../vs-ai-driver", () => ({ default: () => null }));
vi.mock("../verdict-proposal-capture", () => ({ default: () => null }));
vi.mock("../board-piles", () => ({ default: () => null }));
vi.mock("../../cards/card-image", () => ({ default: () => <div /> }));
vi.mock("../board-battlefield", () => ({
    default: function AnchorStub({ player }: { player: Player }) {
        const publish = useArrowAnchors()?.publish;
        useEffect(() => {
            player.battlefield.forEach((c, i) =>
                publish?.("permanent", c.id, {
                    x: 100 + i * 100,
                    y: player.id === "p1" ? 100 : 400,
                })
            );
        }, [publish, player]);
        return null;
    },
}));

import Board from "../board";

function permanent(
    id: string,
    ownerId: string,
    type: "Creature" | "Planeswalker"
): CardInstance {
    return {
        id,
        card: { id: `def-${id}` },
        controllerId: ownerId,
        ownerId,
        zone: "battlefield",
        isTapped: false,
        types: [type],
        subtypes: [],
        staticAbilities: [],
    } as unknown as CardInstance;
}

function seat(id: string, battlefield: CardInstance[]): Player {
    return {
        id,
        name: id,
        bgColor: "#000",
        life: 20,
        hand: [],
        library: { count: 0 },
        graveyard: [],
        exile: [],
        battlefield,
        manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
    } as unknown as Player;
}

// p1 attacks p2's planeswalker (CR 508.1b); p2 blocks (CR 509.1a).
const STATE = {
    players: [
        seat("p1", [permanent("atk", "p1", "Creature")]),
        seat("p2", [
            permanent("pw", "p2", "Planeswalker"),
            permanent("blk", "p2", "Creature"),
        ]),
    ],
    activePlayerId: "p1",
    priorityPlayerId: "p1",
    phase: "DECLARE_BLOCKERS",
    turn: 1,
    stack: [],
    combat: {
        attackerIds: ["atk"],
        attackTargets: { atk: "pw" },
        confirmed: true,
        blockerAssignments: { blk: ["atk"] },
        blockersConfirmed: true,
    },
};

function huesSeenBy(playerId: string) {
    h.state = STATE;
    const { container } = render(
        <Board
            gameId={"game-id" as never}
            playerId={playerId}
            solo={false}
            vsAi={false}
            showAllCards={false}
            debugAllActions={false}
            onSwitchGame={() => {}}
        />
    );
    const hue = (key: string) =>
        container
            .querySelector(`path[data-arrow-key="${key}"]`)
            ?.getAttribute("data-arrow-hue");
    return { attack: hue("attack:atk->pw"), block: hue("block:blk->atk") };
}

afterEach(cleanup);

describe("arrow colours through the real board, from both seats", () => {
    it("the attacking player: own attack, the opponent's block", () => {
        expect(huesSeenBy("p1")).toEqual({ attack: "self", block: "opponent" });
    });

    it("the defending player: the opponent's attack, own block", () => {
        expect(huesSeenBy("p2")).toEqual({ attack: "opponent", block: "self" });
    });
});
