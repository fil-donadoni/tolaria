// CR 701.21a + CR 608.2h — the `sacrificedThisTurn` EffectValue: the
// permanents a player sacrificed this turn (tokens included), optionally
// narrowed by type line, driven through the real departure funnel
// (`removePermanentTo`) and stack resolution (issue #14319).

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import type { EffectOp } from "../../../cards/types";
import { projectPublicState } from "../../../gameProjections";
import { removePermanentTo, resolveTopOfStack } from "../../state";
import type { GameState } from "../../state";
import { validateEffectScript } from "../validate";

const FOOD_ID = "test-14319-food";
registerTokenDefinition({
    id: FOOD_ID,
    name: "Test Food",
    rarity: "common",
    types: ["Artifact"],
    subtypes: ["Food"],
});
const BEAR_ID = "test-14319-bear";
registerTokenDefinition({
    id: BEAR_ID,
    name: "Test Bear",
    rarity: "common",
    types: ["Creature"],
    power: 2,
    toughness: 2,
});

const ALL = { sacrificedThisTurn: { of: "controller" as const } };
const FOODS = {
    sacrificedThisTurn: {
        of: "controller" as const,
        filter: { subtype: "Food" },
    },
};
const SCRIPT: EffectOp[] = [
    { op: "gainLife", player: "controller", amount: ALL },
    { op: "loseLife", player: "opponent", amount: FOODS },
    {
        op: "if",
        predicate: { left: ALL, op: "ge", right: 3 },
        then: [{ op: "draw", player: "controller", count: 1 }],
    },
];
const SCRIPT_ID = "test-14319-script";
registerTokenDefinition({
    id: SCRIPT_ID,
    name: SCRIPT_ID,
    rarity: "common",
    types: ["Sorcery"],
    effects: SCRIPT,
});

function board(): GameState {
    const own = (id: string, def: string) =>
        makeInstance(def, { id, controllerId: "p1", ownerId: "p1" });
    return makeState({
        players: [
            makePlayer("p1", {
                life: 20,
                battlefield: [
                    own("food", FOOD_ID),
                    own("a", BEAR_ID),
                    own("b", BEAR_ID),
                ],
                library: [own("top", BEAR_ID)],
            }),
            makePlayer("p2", {
                life: 20,
                battlefield: [
                    makeInstance(FOOD_ID, {
                        id: "theirs",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
    });
}

function resolve(state: GameState) {
    pushSpell(state, SCRIPT_ID, "p1", []);
    resolveTopOfStack(state);
    return projectPublicState(state, 1, "p1");
}

describe("sacrificedThisTurn value (CR 701.21a)", () => {
    it("is a legal value and predicate operand", () => {
        expect(
            validateEffectScript({
                id: SCRIPT_ID,
                name: SCRIPT_ID,
                effects: SCRIPT,
            })
        ).toEqual([]);
    });

    it("counts the controller's sacrifices, Foods apart, and gates on three", () => {
        const state = board();
        for (const id of ["food", "a", "b"])
            removePermanentTo(state, id, "graveyard", "sacrifice");
        removePermanentTo(state, "theirs", "graveyard", "sacrifice");
        const view = resolve(state);
        expect(view.players[0].life).toBe(23);
        expect(view.players[1].life).toBe(19);
        expect(view.players[0].hand).toHaveLength(1);
    });

    it("does not count a permanent that left without being sacrificed", () => {
        const state = board();
        removePermanentTo(state, "a", "graveyard", "sacrifice");
        removePermanentTo(state, "b", "graveyard", "destroy");
        removePermanentTo(state, "food", "exile");
        const view = resolve(state);
        expect(view.players[0].life).toBe(21);
        expect(view.players[1].life).toBe(20);
        expect(view.players[0].hand).toHaveLength(0);
    });
});
