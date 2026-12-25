// Per-turn tally of creatures exiled from the battlefield, keyed by the
// controller they were exiled under (CR 406.2 / 701.13a, last known
// information CR 603.10a). Vren, the Relentless counts it (issue #14598).

import { describe, it, expect } from "vitest";
import { removePermanentTo } from "../state";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getDefinition } from "../../cards/index";

const ornithopter = () => getDefinition("59cc9bdb-7cf2-4795-bac7-ffff605c9eb0");

function board() {
    const creature = (id: string, controllerId: string) =>
        makeInstance(ornithopter().id, {
            id,
            controllerId,
            ownerId: controllerId,
        });
    return makeState({
        players: [
            makePlayer("p1", { battlefield: [creature("a", "p1")] }),
            makePlayer("p2", {
                battlefield: [creature("b", "p2"), creature("c", "p2")],
            }),
        ],
    });
}

describe("creatures exiled under a player's control this turn (CR 406.2)", () => {
    it("charges each exile to the controller it left under", () => {
        const state = board();
        removePermanentTo(state, "b", "exile");
        removePermanentTo(state, "c", "exile");
        removePermanentTo(state, "a", "exile");
        expect(state.players[1].creaturesExiledUnderControlThisTurn).toBe(2);
        expect(state.players[0].creaturesExiledUnderControlThisTurn).toBe(1);
    });

    it("counts no departure to another zone", () => {
        const state = board();
        removePermanentTo(state, "b", "graveyard");
        removePermanentTo(state, "c", "hand");
        expect(
            state.players[1].creaturesExiledUnderControlThisTurn
        ).toBeUndefined();
    });
});
