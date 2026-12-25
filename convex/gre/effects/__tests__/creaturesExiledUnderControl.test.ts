// CR 406.2 + CR 603.10a — the `creaturesExiledUnderControlThisTurn`
// EffectValue (Vren, the Relentless, issue #14598), driven through the real
// departure funnel, the real stack resolution and the turn reset.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import type { EffectOp } from "../../../cards/types";
import { advancePhase } from "../../phases";
import { compactState, expandState } from "../../serialize";
import { removePermanentTo, resolveTopOfStack } from "../../state";
import type { GameState } from "../../state";

const CREATURE_ID = "test-exiled-under-control-creature";
registerTokenDefinition({
    id: CREATURE_ID,
    name: "Exile Fodder",
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Creature"],
    power: 1,
    toughness: 1,
});

const SCRIPT_ID = "test-exiled-under-control-script";
const COUNT_SCRIPT: EffectOp[] = [
    {
        op: "createToken",
        token: {
            name: "Rat",
            types: ["Creature"],
            subtypes: ["Rat"],
            power: 1,
            toughness: 1,
            colors: ["B"],
        },
        controller: "controller",
        count: { creaturesExiledUnderControlThisTurn: { of: "opponent" } },
    },
];
registerTokenDefinition({
    id: SCRIPT_ID,
    name: SCRIPT_ID,
    rarity: "common",
    manaCost: { B: 1 },
    types: ["Sorcery"],
    effects: COUNT_SCRIPT,
});

function fodder(id: string, controller: "p1" | "p2") {
    return makeInstance(CREATURE_ID, {
        id,
        controllerId: controller,
        ownerId: controller,
    });
}

function board(): GameState {
    return makeState({
        players: [
            makePlayer("p1", { battlefield: [fodder("a1", "p1")] }),
            makePlayer("p2", {
                battlefield: [fodder("b1", "p2"), fodder("b2", "p2")],
            }),
        ],
    });
}

const rats = (state: GameState) =>
    state.players[0].battlefield.filter((c) => c.subtypes.includes("Rat"));

function cast(state: GameState) {
    pushSpell(state, makeInstance(SCRIPT_ID, { id: "s", controllerId: "p1" }));
    resolveTopOfStack(state);
}

describe("creaturesExiledUnderControlThisTurn (CR 406.2, CR 603.10a)", () => {
    it("counts the opponent's exiled creatures and none of the caster's", () => {
        const state = board();
        removePermanentTo(state, "a1", "exile");
        removePermanentTo(state, "b1", "exile");
        removePermanentTo(state, "b2", "exile");
        cast(state);
        expect(rats(state)).toHaveLength(2);
    });

    it("survives the DB round trip and resets at the new turn", () => {
        const state = board();
        removePermanentTo(state, "b1", "exile");
        const stored = expandState(compactState(state));
        expect(stored.players[1].creaturesExiledUnderControlThisTurn).toBe(1);
        const turn = stored.turn;
        for (let i = 0; i < 20 && stored.turn === turn; i++)
            advancePhase(stored);
        expect(
            stored.players[1].creaturesExiledUnderControlThisTurn
        ).toBeUndefined();
    });
});
