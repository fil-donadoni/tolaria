// A graveyard play permission that charges a cost (CR 601.2b) beside the
// card's own graveyard cast — retrace (CR 702.81a) or its own "you may cast
// this card from your graveyard" (CR 601.3): the picker offers both, and the
// announcement names the one picked (`viaGraveyardPermission`).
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
import { registerTokenDefinition } from "@convex/cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import type { CardDefinition } from "@convex/cards/types";
import type { GameState } from "@convex/gre/state";

const define = (
    id: string,
    def: Omit<CardDefinition, "id" | "name" | "rarity">
): string => {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        ...def,
    } as CardDefinition);
    return id;
};

const FOOD = define("test-ui-gy-choice-food", {
    types: ["Artifact"],
    subtypes: ["Food"],
});
const OWN_PERMISSION_CREATURE = define("test-ui-gy-choice-own-creature", {
    types: ["Creature"],
    manaCost: { G: 1 },
    power: 2,
    toughness: 2,
    castableFromOwnGraveyard: true,
});
const LIFE_PERMISSION = define("test-ui-gy-choice-life-permission", {
    types: ["Enchantment"],
    graveyardPlayPermission: {
        actions: ["cast"],
        cardTypes: ["Instant", "Sorcery"],
        additionalLife: 3,
    },
});
const RETRACE_INSTANT = define("test-ui-gy-choice-retrace", {
    types: ["Instant"],
    manaCost: { R: 1 },
    staticAbilities: ["retrace"],
    effects: [{ op: "draw", player: "controller", count: 1 }],
});

const mine = { ownerId: "me", controllerId: "me" } as const;

function ownPermissionState(): GameState {
    return makeState({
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
                entersWithCounter: "finality",
            },
        ],
        players: [
            makePlayer("me", {
                graveyard: [
                    makeInstance(OWN_PERMISSION_CREATURE, {
                        id: "spell",
                        zone: "graveyard",
                        ...mine,
                    }),
                ],
                battlefield: [makeInstance(FOOD, { id: "food", ...mine })],
                manaPool: { G: 1 },
            }),
            makePlayer("opp"),
        ],
    });
}

function retraceWithoutLandState(): GameState {
    return makeState({
        activePlayerId: "me",
        priorityPlayerId: "me",
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("me", {
                graveyard: [
                    makeInstance(RETRACE_INSTANT, {
                        id: "spell",
                        zone: "graveyard",
                        ...mine,
                    }),
                ],
                battlefield: [
                    makeInstance(LIFE_PERMISSION, { id: "source", ...mine }),
                ],
                manaPool: { R: 1 },
            }),
            makePlayer("opp"),
        ],
    });
}

function renderSpell(state: GameState) {
    const players = projectPublicState(state, 1, "me")
        .players as unknown as Player[];
    const card = players[0]!.graveyard.find(
        (c) => c.id === "spell"
    ) as CardInstance;
    renderWithBoardContext(
        <PlayerGraveyard
            player={{ ...players[0]!, graveyard: [card] }}
            open
            onOpenChange={() => {}}
        />,
        { ctx: { playerId: "me", allPlayers: players, onSwitchGame: () => {} } }
    );
}

describe("graveyard cast: its own permission or a charging one (CR 601.2b)", () => {
    beforeEach(() => {
        announceCast.mockClear();
        cleanup();
    });

    it("its own permission's cast owes no forage", () => {
        renderSpell(ownPermissionState());
        fireEvent.click(screen.getByRole("button", { name: "Cast" }));
        fireEvent.click(screen.getByText("Cast it with its own permission"));
        expect(announceCast).toHaveBeenCalledTimes(1);
        const args = announceCast.mock.calls[0]![0];
        expect(args).toMatchObject({
            cardInstanceId: "spell",
            additionalCostLegId: undefined,
        });
        expect(args.viaGraveyardPermission).toBeUndefined();
    });

    it("the permission's cast asks the forage half and announces the choice", () => {
        renderSpell(ownPermissionState());
        fireEvent.click(screen.getByRole("button", { name: "Cast" }));
        fireEvent.click(screen.getByText("Cast it by foraging"));
        expect(announceCast).not.toHaveBeenCalled();
        fireEvent.click(screen.getByText("Forage: sacrifice a Food"));
        expect(announceCast).toHaveBeenCalledTimes(1);
        expect(announceCast.mock.calls[0]![0]).toMatchObject({
            cardInstanceId: "spell",
            additionalCostLegId: "forage-sacrifice",
            viaGraveyardPermission: true,
        });
    });

    it("with no land for retrace, the permission's cast is announced at once", () => {
        renderSpell(retraceWithoutLandState());
        fireEvent.click(screen.getByRole("button", { name: "Retrace" }));
        expect(announceCast).toHaveBeenCalledTimes(1);
        expect(announceCast.mock.calls[0]![0]).toMatchObject({
            cardInstanceId: "spell",
            viaGraveyardPermission: true,
        });
    });
});
