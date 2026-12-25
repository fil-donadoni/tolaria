// A graveyard play permission that charges a forage (CR 601.2b, CR 701.61a)
// beside a card's own permission scoped to one cast (CR 118.9b, Detective's
// Phoenix: "using its bestow ability"). The picker offers both casts: the
// creature cast asks which forage half, the bestow cast asks none.
//
// Through the REAL projection, definitions and pickers; only the mutation is
// a spy.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, cleanup } from "@testing-library/react";
import type { CardInstance, Player } from "~/types/game";

vi.mock("convex/react", () =>
    import("~/lib/testing/graveyard-cast-mocks").then((m) => m.convexReactMock)
);
vi.mock("@convex/_generated/api", () =>
    import("~/lib/testing/graveyard-cast-mocks").then((m) => m.gameApiMock)
);
vi.mock("../../cards/card-image", () => ({
    default: () => <div data-testid="card-image" />,
}));

import { announceCast } from "~/lib/testing/graveyard-cast-mocks";
import { renderWithBoardContext } from "~/lib/testing/board-context";
import PlayerGraveyard from "../player-graveyard";
import { projectPublicState } from "@convex/gameProjections";
import { getCardByName, registerTokenDefinition } from "@convex/cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import type { CardDefinition } from "@convex/cards/types";

const FOOD = "test-ui-forage-scoped-food";
registerTokenDefinition({
    id: FOOD,
    name: "Test UI Food",
    rarity: "common",
    types: ["Artifact"],
    subtypes: ["Food"],
} satisfies CardDefinition);
const HOST = "test-ui-forage-scoped-host";
registerTokenDefinition({
    id: HOST,
    name: "Test UI Host",
    rarity: "common",
    types: ["Creature"],
    power: 1,
    toughness: 1,
} satisfies CardDefinition);

const mine = { ownerId: "me", controllerId: "me" } as const;

function projected(): { card: CardInstance; players: Player[] } {
    const phoenix = getCardByName("Detective's Phoenix")!;
    const state = makeState({
        activePlayerId: "me",
        priorityPlayerId: "me",
        phase: "PRECOMBAT_MAIN",
        graveyardPlayPermissionThisTurn: [
            {
                playerId: "me",
                sourceId: "adept",
                actions: ["cast"],
                cardTypes: ["Creature"],
                additionalCost: "forage",
            },
        ],
        players: [
            makePlayer("me", {
                graveyard: ["phoenix", "evidence-1", "evidence-2"].map((id) =>
                    makeInstance(phoenix.id, { id, zone: "graveyard", ...mine })
                ),
                battlefield: [
                    makeInstance(FOOD, {
                        id: "food",
                        zone: "battlefield",
                        ...mine,
                    }),
                    makeInstance(HOST, {
                        id: "host",
                        zone: "battlefield",
                        ...mine,
                    }),
                ],
                manaPool: { R: 3 },
            }),
            makePlayer("opp"),
        ],
    });
    const players = projectPublicState(state, 1, "me")
        .players as unknown as Player[];
    return {
        card: players[0]!.graveyard.find(
            (c) => c.id === "phoenix"
        ) as CardInstance,
        players,
    };
}

function renderPhoenix() {
    const { card, players } = projected();
    renderWithBoardContext(
        <PlayerGraveyard
            player={{ ...players[0]!, graveyard: [card] }}
            open
            onOpenChange={() => {}}
        />,
        { ctx: { playerId: "me", allPlayers: players, onSwitchGame: () => {} } }
    );
}

describe("graveyard cast under a forage permission, beside a scoped own permission (CR 118.9b)", () => {
    beforeEach(() => {
        announceCast.mockClear();
        cleanup();
    });

    it("the creature cast asks the forage half and announces it", () => {
        renderPhoenix();
        fireEvent.click(screen.getByRole("button", { name: "Cast" }));
        fireEvent.click(screen.getByText("Pay mana cost"));
        expect(announceCast).not.toHaveBeenCalled();
        fireEvent.click(screen.getByText("Forage: sacrifice a Food"));
        expect(announceCast).toHaveBeenCalledTimes(1);
        expect(announceCast.mock.calls[0]![0]).toMatchObject({
            cardInstanceId: "phoenix",
            alternativeCostId: undefined,
            additionalCostLegId: "forage-sacrifice",
        });
    });

    it("the bestow cast asks no forage half", () => {
        renderPhoenix();
        fireEvent.click(screen.getByRole("button", { name: "Cast" }));
        fireEvent.click(screen.getByText(/^Bestow/));
        expect(announceCast).toHaveBeenCalledTimes(1);
        expect(announceCast.mock.calls[0]![0]).toMatchObject({
            cardInstanceId: "phoenix",
            alternativeCostId: "bestow",
            additionalCostLegId: undefined,
        });
    });
});
