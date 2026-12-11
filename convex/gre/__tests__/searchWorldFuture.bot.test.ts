// The search's worlds draw their own random future: a coin flip, a random
// discard or a shuffle a playout reaches is drawn from a seed each world
// derives for itself, never from the game's real `rngSeed`. A world that kept
// the real seed handed every playout the flip the game will actually make, so
// the search read a coin's result before choosing to flip it.

import { describe, expect, it } from "vitest";
import { resampleWorldFuture } from "../determinize";
import { BLADE_SCENARIOS } from "../ai/blade/scenarios";
import { runBladeScenario } from "../ai/blade/runner";
import type { GameState } from "../state";

const LOSING_FLIP_ENTRY =
    "coin flip: casts Winter Sky for the win at even odds when the game's real flip will lose";

describe("search worlds draw their own random future", () => {
    it("derives a distinct seed per world, none of them the game's own", () => {
        const seeds = new Set<number>();
        for (let i = 0; i < 64; i++) {
            const world = { rngSeed: 7, rngCounter: 0 } as GameState;
            resampleWorldFuture(world, i);
            seeds.add(world.rngSeed);
        }
        expect(seeds.size).toBe(64);
        expect(seeds.has(7)).toBe(false);
    });

    it("casts a coin-flip spell worth its odds when the game's real flip will lose", () => {
        const entry = BLADE_SCENARIOS.find(
            (s) => s.label === LOSING_FLIP_ENTRY
        );
        expect(entry).toBeDefined();
        const result = runBladeScenario({ ...entry!, seeds: [0xb1ade, 1] });
        expect(result.ok, result.failureMessage).toBe(true);
    });
});
