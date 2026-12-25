// "As long as you've lost life this turn, …" (CR 611.3a, CR 119.3) — a static
// ability gated on the per-turn life tallies. Issue #14041.

import { describe, expect, it } from "vitest";
import { expandCompiledStatics } from "../../cards/compiledStatics";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getEffectivePower } from "../layers";
import { advancePhase } from "../phases";
import {
    beginApplyingStaticEffects,
    getPlayer,
    payLifeCost,
    recomputeContinuousEffects,
    type GameState,
} from "../state";

const YOU_LOST = {
    kind: "life-changed-this-turn",
    player: "you",
    directions: ["lost"],
    combine: "any",
} as const;

const CHANNELER = expandCompiledStatics({
    id: "test-life-gated",
    name: "Test Life Gated",
    types: ["Creature"],
    subtypes: ["Bat"],
    power: 2,
    toughness: 1,
    manaCost: { W: 1 },
    compiledStaticEffects: [
        {
            kind: "keyword-grant",
            appliesTo: "self",
            keyword: "flying",
            condition: YOU_LOST,
        },
        {
            kind: "pt-buff",
            appliesTo: "self",
            power: 2,
            toughness: 0,
            condition: YOU_LOST,
        },
    ],
} as unknown as CardDefinition);

function board(over: Partial<GameState> = {}): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(CHANNELER.id, {
                        id: "bat",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "battlefield",
                        types: ["Creature"],
                        subtypes: ["Bat"],
                        power: 2,
                        toughness: 1,
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
        ...over,
    });
    beginApplyingStaticEffects(state, getPlayer(state, "p1").battlefield[0]!);
    return state;
}

/** What the permanent is, re-derived the way every save does. */
function read(state: GameState) {
    recomputeContinuousEffects(state);
    const bat = getPlayer(state, "p1").battlefield[0]!;
    return {
        flying: bat.staticAbilities.includes("flying"),
        power: getEffectivePower(state, bat),
    };
}

describe("a static gated on life lost this turn (CR 611.3a)", () => {
    it("is off until its controller loses life, a paid cost included (CR 119.4)", () => {
        withTemporaryDefinition(CHANNELER, () => {
            const state = board();
            expect(read(state)).toEqual({ flying: false, power: 2 });
            payLifeCost(state, getPlayer(state, "p1"), 1);
            expect(read(state)).toEqual({ flying: true, power: 4 });
        });
    });

    it("reads the controller's own loss: not the opponent's, not a gain", () => {
        withTemporaryDefinition(CHANNELER, () => {
            const off = { flying: false, power: 2 };
            expect(read(board({ lifeLostThisTurn: { p2: 3 } }))).toEqual(off);
            expect(read(board({ lifeGainedThisTurn: { p1: 3 } }))).toEqual(off);
        });
    });

    it("ends with the turn", () => {
        withTemporaryDefinition(CHANNELER, () => {
            const state = board({ lifeLostThisTurn: { p1: 1 } });
            expect(read(state).flying).toBe(true);
            const { turn } = state;
            for (let i = 0; i < 30 && state.turn === turn; i++)
                advancePhase(state);
            expect(state.turn).toBeGreaterThan(turn);
            expect(read(state)).toEqual({ flying: false, power: 2 });
        });
    });
});
