// The reflexive intervening "if" on the source's counter tally (CR 603.12 +
// CR 603.4 + CR 122.1), driven through the compiled Earthbender Ascension:
// the land play, the landfall ability, the reflexive ability.
//
//   CR 603.4 — "When the trigger event occurs, the ability checks whether the
//   stated condition is true. The ability triggers only if it is … it checks
//   the stated condition again as it resolves."

import { describe, expect, it } from "vitest";
import {
    destroyWithReplacements,
    getPlayer,
    resolveTopOfStack,
    type GameState,
} from "../state";
import { applyPlayLand } from "../playLand";
import { getDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";

const ascension = getDefinition("590a58ab-5e98-4031-8aa6-ce396dc1429f");
const forest = getDefinition("6f1c8cb0-38eb-408b-94e8-16db83999b3b");
const bears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

/** Ascension with `quest` counters, one creature, a Forest played from hand,
 *  and the landfall ability resolved. */
function landfall(quest: number): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(ascension.id, {
                        id: "asc",
                        controllerId: "p1",
                        counters: { quest },
                    }),
                    makeInstance(bears.id, {
                        id: "bear",
                        controllerId: "p1",
                    }),
                ],
                hand: [
                    makeInstance(forest.id, {
                        id: "land",
                        controllerId: "p1",
                        zone: "hand",
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
    applyPlayLand(state, getPlayer(state, "p1"), "land");
    expect(state.stack).toHaveLength(1);
    resolveTopOfStack(state);
    return state;
}

function permanent(state: GameState, id: string) {
    return getPlayer(state, "p1").battlefield.find((c) => c.id === id)!;
}

function resolveReflexive(state: GameState): void {
    const reflexive =
        state.pendingReflexiveTriggers?.[0] ??
        state.stack.find((s) => s.reflexiveTrigger)!;
    if (state.pendingReflexiveTriggers?.length) {
        state.stack.push(reflexive);
        state.pendingReflexiveTriggers = [];
    }
    reflexive.targets = [{ type: "permanent", id: "bear" }];
    resolveTopOfStack(state);
}

const triggered = (state: GameState) =>
    Boolean(
        state.pendingReflexiveTriggers?.length ||
        state.stack.some((s) => s.reflexiveTrigger)
    );

describe("Earthbender Ascension landfall (CR 603.12 / 603.4)", () => {
    it("third quest counter: the reflexive ability does not trigger", () => {
        const state = landfall(2);
        expect(permanent(state, "asc").counters?.quest).toBe(3);
        expect(triggered(state)).toBe(false);
    });

    it("fourth quest counter: it triggers, pumps and grants trample", () => {
        const state = landfall(3);
        expect(triggered(state)).toBe(true);
        resolveReflexive(state);
        const bear = permanent(state, "bear");
        expect(bear.counters?.["+1/+1"]).toBe(1);
        expect(bear.staticAbilities).toContain("trample");
    });

    it("counters removed before it resolves: nothing happens", () => {
        const state = landfall(3);
        permanent(state, "asc").counters = { quest: 3 };
        resolveReflexive(state);
        expect(permanent(state, "bear").counters?.["+1/+1"]).toBeUndefined();
    });

    it("the Ascension leaves first: its last known tally answers (CR 608.2h)", () => {
        const state = landfall(3);
        expect(destroyWithReplacements(state, "asc")).toBe(true);
        resolveReflexive(state);
        expect(permanent(state, "bear").counters?.["+1/+1"]).toBe(1);
    });
});
