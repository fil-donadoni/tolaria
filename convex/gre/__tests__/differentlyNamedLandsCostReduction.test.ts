// CR 601.2f + CR 201.2a/201.2b: Warp Speed's "Strange new worlds" ability
// costs {1} less to activate for each differently named land its activator
// controls (the `differently-named-lands` census), through the real
// activation-cost path and the wire projection.

import { describe, expect, it } from "vitest";
import { projectPublicState } from "../../gameProjections";
import {
    applyCostModifiers,
    getCostModifiers,
    normalizeManaCost,
    type GameState,
} from "../state";
import { getCardByName, getDefinition, preloadDefinitions } from "../../cards";
import { warpSpeed } from "../../cards/sets/trk/green.cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";

const FOREST = getCardByName("Forest").id;
const ISLAND = getCardByName("Island").id;
const PLAINS = getCardByName("Plains").id;
const WARP = warpSpeed().id;

preloadDefinitions([warpSpeed()]);

function land(cardId: string, id: string, owner = "p1") {
    return makeInstance(cardId, { id, controllerId: owner, ownerId: owner });
}

function activationCost(state: GameState): Record<string, number> {
    const host = makeInstance(WARP, {
        id: "warp",
        controllerId: "p1",
        ownerId: "p1",
    });
    const ability = getDefinition(WARP).activatedAbilities![0];
    const cost = normalizeManaCost(ability.cost.mana ?? {});
    applyCostModifiers(
        cost,
        getCostModifiers(state, host, "ability", ability, "p1")
    );
    return cost;
}

function board(
    p1: ReturnType<typeof land>[],
    p2: ReturnType<typeof land>[] = []
) {
    return makeState({
        players: [
            makePlayer("p1", { battlefield: p1 }),
            makePlayer("p2", { battlefield: p2 }),
        ],
    });
}

describe("differently-named-lands cost reduction (CR 601.2f, CR 201.2a)", () => {
    it("costs the full {7}{U}{U} with no lands", () => {
        expect(activationCost(board([]))).toEqual({ X: 7, U: 2 });
    });

    it("counts names, not lands (three Forests are one name)", () => {
        const state = board([
            land(FOREST, "f1"),
            land(FOREST, "f2"),
            land(FOREST, "f3"),
        ]);
        expect(activationCost(state)).toEqual({ X: 6, U: 2 });
    });

    it("counts each distinct name once", () => {
        const state = board([
            land(FOREST, "f1"),
            land(FOREST, "f2"),
            land(ISLAND, "i1"),
            land(PLAINS, "p1"),
        ]);
        expect(activationCost(state)).toEqual({ X: 4, U: 2 });
    });

    it("ignores the opponent's lands and never touches coloured pips", () => {
        const state = board(
            [land(FOREST, "f1")],
            [land(ISLAND, "o1", "p2"), land(PLAINS, "o2", "p2")]
        );
        expect(activationCost(state)).toEqual({ X: 6, U: 2 });
    });

    it("survives the wire projection", () => {
        const state = board([land(FOREST, "f1"), land(ISLAND, "i1")]);
        const projected = projectPublicState(state, 1, "p1");
        expect(activationCost(projected as unknown as GameState)).toEqual({
            X: 5,
            U: 2,
        });
    });
});
