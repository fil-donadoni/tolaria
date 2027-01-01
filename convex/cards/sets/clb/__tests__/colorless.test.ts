// CLB colorless — Campfire (issue #14471): the gain-life ability, and the
// exile-as-cost graveyard shuffle with no commanders to return.
import { describe, it, expect, beforeAll } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import { preloadDefinitions } from "../../../registry";
import { resolveTopOfStack } from "../../../../gre/state";
import type { GameState } from "../../../../gre/state";
import { activateAbilityOnState } from "../../../../game";
import { campfire } from "../colorless.cards";

const CAMPFIRE_ID = "ba581225-0966-4ff0-be04-1ad11f37937f";
const SOLDIER = "27cf53e3-76f6-4831-800e-1259394d779d";

beforeAll(() => preloadDefinitions([campfire()]));

function board(): GameState {
    const fire = makeInstance(CAMPFIRE_ID, {
        id: "fire",
        controllerId: "p1",
        ownerId: "p1",
    });
    const g1 = makeInstance(SOLDIER, {
        id: "g1",
        controllerId: "p1",
        ownerId: "p1",
        zone: "graveyard",
    });
    const lib = makeInstance(SOLDIER, {
        id: "lib",
        controllerId: "p1",
        ownerId: "p1",
        zone: "library",
    });
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [fire],
                graveyard: [g1],
                library: [lib],
            }),
            makePlayer("p2"),
        ],
    });
}

describe("Campfire", () => {
    it("{1},{T}: gains its controller 2 life", () => {
        const state = board();
        const before = state.players[0].life;
        state.players[0].manaPool = { C: 1 };
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: "fire",
            abilityId: "campfire-gain-life",
        });
        resolveTopOfStack(state);
        expect(state.players[0].life).toBe(before + 2);
    });

    it("{2},{T}, exile: the exile is a cost, and the graveyard is shuffled into the library", () => {
        const state = board();
        state.players[0].manaPool = { C: 2 };
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: "fire",
            abilityId: "campfire-shuffle-graveyard",
        });
        // Exiled on activation, before the ability resolves (CR 118.1).
        expect(state.stack).toHaveLength(1);
        expect(state.players[0].exile.some((c) => c.id === "fire")).toBe(true);
        expect(state.players[0].graveyard).toHaveLength(1);

        resolveTopOfStack(state);
        expect(state.players[0].graveyard).toHaveLength(0);
        const libIds = state.players[0].library.map((c) => c.id);
        expect(libIds).toHaveLength(2);
        expect(libIds).toContain("g1");
        expect(libIds).not.toContain("fire");
        // No commander exists, so nothing is put into the hand.
        expect(state.players[0].hand).toHaveLength(0);
    });
});
