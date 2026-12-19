// The sharded Arm Census (PRD issue #11172, issue #11178): the base game
// played once with its root positions saved through the state serialization,
// shards re-searching disjoint slices of them under every arm, a merge
// joining the shards into one reading. Fixed iterations throughout — never
// wall-clock.

import { describe, it, expect, beforeAll } from "vitest";
import {
    createInitialGameState,
    enumerateMoves,
    type GameState,
} from "../../convex/gre";
import type { DecisionTrace } from "../../convex/gre/search";
import { presetToPlayerInput } from "../../src/lib/ai/selfplay/decks";
import {
    runArmCensusGame,
    type ArmCensusRecord,
    type ArmSearchFn,
} from "../../src/lib/ai/selfplay/armCensus";
import {
    loadCensusRoot,
    playCensusBaseGame,
} from "../../src/lib/ai/selfplay/armCensusPositions";
import { measureCensusRoot } from "../../src/lib/ai/selfplay/armCensus";
import { readSourcedDecks } from "../seed-preset-deck";
import {
    POPULATION_SEED,
    censusPopulation,
    readCubeLists,
} from "../lib/arm-census-population";
import {
    CENSUS_ARMS,
    censusPlan,
    mergeCensusShards,
    parseSlice,
    runCensusShard,
    shardPositions,
    type CensusConfig,
    type CensusGameFile,
} from "../lib/arm-census";

const ITERATIONS = 6;
const CONFIG: CensusConfig = {
    populationSeed: POPULATION_SEED,
    seatings: 1,
    iterations: ITERATIONS,
    only: null,
    games: null,
};

/** A short burn mirror: a few burn spells end it. */
function shortMirror(seed: number): GameState {
    const state = createInitialGameState(
        [
            presetToPlayerInput("mono-red-burn", 0, "A"),
            presetToPlayerInput("mono-red-burn", 1, "B"),
        ],
        seed
    );
    for (const p of state.players) p.life = 6;
    return state;
}

const seats = (seed: number) =>
    [
        { id: "A", budget: { iterations: ITERATIONS } },
        { id: "B", budget: { iterations: ITERATIONS } },
        seed,
    ] as const;

/** One saved base game as a census game file, its positions written to
 *  JSON and read back as a shard reads them from disk. */
function gameFile(id: string, seed: number): CensusGameFile {
    const played = playCensusBaseGame(shortMirror(seed), ...seats(seed));
    return JSON.parse(
        JSON.stringify({
            config: CONFIG,
            id,
            format: "test",
            decks: { A: "mono-red-burn", B: "mono-red-burn" },
            counterSeats: id === "g2" ? ["B"] : [],
            seed,
            result: played.result,
            deckKnowledge: played.deckKnowledge,
            positions: played.positions,
        })
    ) as CensusGameFile;
}

/** `x` as JSON carries it, the search's wall-clock telemetry (`elapsedMs`)
 *  dropped: the one field a re-search never reproduces, and one the reading
 *  never reads. */
const asJson = <T>(x: T): T =>
    JSON.parse(
        JSON.stringify(x, (k, v: unknown) =>
            k === "elapsedMs" ? undefined : v
        )
    ) as T;

/** A cheap stand-in for an arm's search, for the slice and merge tests: a
 *  legal move of the root picked by the arm's seed, so arms differ and every
 *  position reads differently, at no search cost. */
const seededPick: ArmSearchFn = (root, pid, _budget, seed) => {
    const moves = enumerateMoves(root, pid);
    const candidates = moves.map((move, i) => ({
        move,
        visits: 1,
        meanReward: ((seed + i) % 7) / 7,
    }));
    return {
        move: moves.length ? moves[seed % moves.length] : null,
        trace: { candidates } as unknown as DecisionTrace,
    };
};

describe("Arm Census shards — a saved position re-searches as it did in the game", () => {
    it("gives every arm the same choice, record for record, as the in-game census (same seed, same budget)", () => {
        const seed = 4321;
        const inGame = runArmCensusGame(shortMirror(seed), ...seats(seed), {
            arms: CENSUS_ARMS,
        });
        const file = gameFile("g1", seed);

        expect(file.result).toEqual(inGame.result);
        expect(file.positions.length).toBe(inGame.records.length);
        expect(inGame.records.length).toBeGreaterThan(5);
        const resaved: ArmCensusRecord[] = file.positions.map((p) =>
            measureCensusRoot(loadCensusRoot(p), {
                arms: CENSUS_ARMS,
                deckKnowledge: file.deckKnowledge,
            })
        );
        expect(asJson(resaved)).toEqual(asJson(inGame.records));
    }, 300_000);
});

describe("Arm Census shards — slices and merge", () => {
    let games: CensusGameFile[];
    beforeAll(() => {
        games = [gameFile("g1", 4321), gameFile("g2", 1234)];
    }, 300_000);

    it("cuts disjoint slices whose union is every saved position", () => {
        const total = games.reduce((n, g) => n + g.positions.length, 0);
        const seen = new Set<string>();
        for (let i = 1; i <= 3; i++) {
            for (const p of shardPositions(games, { index: i, count: 3 })) {
                const key = `${p.game}#${p.index}`;
                expect(seen.has(key)).toBe(false);
                seen.add(key);
            }
        }
        expect(seen.size).toBe(total);
    });

    it("merges three shards into exactly the unsharded run", () => {
        const whole = mergeCensusShards([
            asJson(
                runCensusShard(
                    games,
                    { index: 1, count: 1 },
                    { searchArm: seededPick }
                )
            ),
        ]);
        const sharded = mergeCensusShards(
            [3, 1, 2].map((i) =>
                asJson(
                    runCensusShard(
                        games,
                        { index: i, count: 3 },
                        { searchArm: seededPick }
                    )
                )
            )
        );
        expect(sharded).toEqual(whole);
        expect(whole.games.map((g) => g.id)).toEqual(["g1", "g2"]);
        expect(whole.games[1].counterSeats).toEqual(["B"]);
        expect(whole.games[0].records).toHaveLength(games[0].positions.length);
    }, 300_000);

    it("refuses a merge missing a shard or holding one twice", () => {
        const shards = [1, 2].map((i) =>
            asJson(
                runCensusShard(
                    games,
                    { index: i, count: 2 },
                    { searchArm: seededPick }
                )
            )
        );
        expect(() => mergeCensusShards([shards[0]])).toThrow(
            /shard\(s\) 2\/2 missing/
        );
        expect(() =>
            mergeCensusShards([shards[0], shards[1], shards[1]])
        ).toThrow(/held twice/);
    }, 300_000);
});

describe("Arm Census shards — the plan", () => {
    const population = censusPopulation(
        readSourcedDecks().decks,
        readCubeLists()
    );

    it("names every game once, seats seating N on the population seed + N - 1, and cuts a small slice by id or by prefix", () => {
        const two = censusPlan(population, { ...CONFIG, seatings: 2 });
        const one = censusPlan(population, CONFIG);
        expect(new Set(two.map((g) => g.id)).size).toBe(two.length);
        expect(two.slice(0, one.length)).toEqual(one);
        expect(two.length).toBe(one.length * 2);
        expect(two[one.length].seating).toBe(2);
        const small = censusPlan(population, { ...CONFIG, games: 2 });
        expect(small).toEqual(one.slice(0, 2));
        // A game cut out by id is the same game, same seed, the plan plays.
        const pick = [one[one.length - 1].id, two[one.length].id];
        const only = censusPlan(population, {
            ...CONFIG,
            seatings: 2,
            only: pick,
        });
        expect(only).toEqual([one[one.length - 1], two[one.length]]);
    });

    it("parses i/n and refuses anything else", () => {
        expect(parseSlice("2/5")).toEqual({ index: 2, count: 5 });
        expect(() => parseSlice("0/5")).toThrow();
        expect(() => parseSlice("6/5")).toThrow();
        expect(() => parseSlice("x")).toThrow();
    });
});
