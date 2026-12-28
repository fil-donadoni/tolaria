/**
 * The sharded Arm Census (PRD issue #11172, issue #11178): play once, save
 * positions, re-search them in shards, merge.
 *
 *  1. **plan** — the population seated `seatings` times
 *     (`seatPopulation`, seating N on `populationSeed + N - 1`), one game per
 *     seating row, optionally cut to its first `games` (a small slice);
 *  2. **play** — each base game is played once, the base arm deciding every
 *     root, and every root a census measures is saved through the state
 *     serialization (`playCensusBaseGame`): one game file per game;
 *  3. **shard** — slice `i/n` re-searches the saved positions whose global
 *     order `k` (games by id, positions by index) has `k % n === i - 1`,
 *     under every arm: disjoint slices whose union is every position, and a
 *     long game spread over every slice, so no single game has to fit one
 *     hosted job;
 *  4. **merge** — the shards of one census joined, refused when a slice is
 *     missing or held twice, into the games `readArmCensus` reads.
 *
 * `scripts/arm-census.ts` is the CLI; `.github/workflows/arm-census.yml` the
 * hand-dispatched hosted run. A measuring instrument: no weight, preference
 * or root rule is read from here (ADR 0186).
 */

import { createInitialGameState } from "../../convex/gre";
import { derivedSeed } from "../../convex/gre/rng";
import {
    LADDER_VARIANTS,
    type SearchVariant,
} from "../../convex/gre/ai/searchVariant";
import type { DeckKnowledgeBySeat } from "../../convex/gre/deckKnowledge";
import {
    measureCensusRoot,
    type ArmCensusRecord,
    type ArmSearchFn,
} from "../../src/lib/ai/selfplay/armCensus";
import {
    loadCensusRoot,
    playCensusBaseGame,
    type SavedCensusPosition,
} from "../../src/lib/ai/selfplay/armCensusPositions";
import type { CensusGame } from "../../src/lib/ai/selfplay/armCensusReading";
import { DIFFICULTY_BUDGETS } from "../../convex/gre/difficulty";
import { deckToPlayerInput } from "../../src/lib/ai/selfplay/decks";
import type { GameResult } from "../../src/lib/ai/selfplay/playGame";
import { seatPopulation, type CensusDeck } from "./arm-census-population";

/** The `expert` Difficulty budget the deciding run searches at (PRD
 *  § The harness): fixed iterations, never wall-clock. */
export const EXPERT_ITERATIONS: number = DIFFICULTY_BUDGETS.expert.iterations!;

/** The measuring arms every shard runs, beside the base arm and the judge:
 *  the three the exit rule reads and the second dose. */
export const CENSUS_ARMS: readonly SearchVariant[] = [
    LADDER_VARIANTS.placebo,
    LADDER_VARIANTS.clairvoyant,
    LADDER_VARIANTS["dose-50"],
    LADDER_VARIANTS["dose-25"],
];

/** What fixes a census: the same config plays the same games and saves the
 *  same positions. */
export type CensusConfig = {
    populationSeed: number;
    /** How many times the whole population is seated. */
    seatings: number;
    iterations: number;
    /** Only these games, by id (a small slice); `null` = every game. */
    only: string[] | null;
    /** Only the first N games left (a small slice); `null` = every game. */
    games: number | null;
};

export type Slice = { index: number; count: number };

/** One planned game: seat A (`a`) is on the play. */
export type PlannedGame = {
    id: string;
    seating: number;
    format: string;
    a: CensusDeck;
    b: CensusDeck;
    seed: number;
};

/** One played base game and its saved positions, as a game file holds it. */
export type CensusGameFile = {
    config: CensusConfig;
    id: string;
    format: string;
    decks: { A: string; B: string };
    /** The seats whose list holds counter effects. */
    counterSeats: string[];
    seed: number;
    result: GameResult;
    deckKnowledge: DeckKnowledgeBySeat;
    positions: SavedCensusPosition[];
};

/** A game as a shard and the merge describe it: the file without its
 *  positions. */
export type CensusGameMeta = Omit<
    CensusGameFile,
    "config" | "deckKnowledge" | "positions"
> & { positions: number };

export type ShardRecord = {
    game: string;
    index: number;
    record: ArmCensusRecord;
};

export type CensusShard = {
    config: CensusConfig;
    arms: string[];
    slice: Slice;
    games: CensusGameMeta[];
    records: ShardRecord[];
};

/** A merged census: every game with its records in position order — what
 *  `readArmCensus` reads. */
export type MergedCensus = {
    config: CensusConfig;
    arms: string[];
    games: (Omit<CensusGameMeta, "positions"> & CensusGame)[];
};

/** `i/n`, 1 ≤ i ≤ n. */
export function parseSlice(spec: string): Slice {
    const m = /^(\d+)\/(\d+)$/.exec(spec.trim());
    if (!m) throw new Error(`slice "${spec}" is not i/n`);
    const index = Number(m[1]);
    const count = Number(m[2]);
    if (count < 1 || index < 1 || index > count) {
        throw new Error(`slice "${spec}" needs 1 <= i <= n`);
    }
    return { index, count };
}

/** The census's games, seating by seating, in pairing order. A game's seed
 *  is derived from its seating's seed and its row, so a game cut out by
 *  `only` or `games` is the same game the whole plan plays. */
export function censusPlan(
    population: readonly CensusDeck[],
    config: CensusConfig
): PlannedGame[] {
    const out: PlannedGame[] = [];
    for (let seating = 1; seating <= config.seatings; seating++) {
        const seatingSeed = config.populationSeed + seating - 1;
        const perFormat = new Map<string, number>();
        seatPopulation(population, seatingSeed).forEach((s, row) => {
            const n = (perFormat.get(s.format) ?? 0) + 1;
            perFormat.set(s.format, n);
            out.push({
                id: `s${seating}-${s.format}-${String(n).padStart(2, "0")}`,
                seating,
                format: s.format,
                a: s.a,
                b: s.b,
                seed: derivedSeed(seatingSeed, row) >>> 0,
            });
        });
    }
    const only = config.only;
    const kept = only === null ? out : out.filter((g) => only.includes(g.id));
    return config.games === null ? kept : kept.slice(0, config.games);
}

/** The plan's slice `i/n`, by game: game `k` when `k % n === i - 1`. */
export function sliceOf<T>(items: readonly T[], slice: Slice): T[] {
    return items.filter((_, k) => k % slice.count === slice.index - 1);
}

/** Play one planned base game and save its positions. */
export function playCensusGame(
    game: PlannedGame,
    config: CensusConfig,
    options: {
        searchArm?: ArmSearchFn;
        onPosition?: (saved: number) => void;
    } = {}
): CensusGameFile {
    const state = createInitialGameState(
        [
            deckToPlayerInput(game.a.deck, 0, "A"),
            deckToPlayerInput(game.b.deck, 1, "B"),
        ],
        game.seed
    );
    const budget = { iterations: config.iterations };
    const played = playCensusBaseGame(
        state,
        { id: "A", budget },
        { id: "B", budget },
        game.seed,
        options
    );
    const counterSeats: string[] = [];
    if (game.a.holdsCounters) counterSeats.push("A");
    if (game.b.holdsCounters) counterSeats.push("B");
    return {
        config,
        id: game.id,
        format: game.format,
        decks: { A: game.a.deck.id, B: game.b.deck.id },
        counterSeats,
        seed: game.seed,
        result: played.result,
        deckKnowledge: played.deckKnowledge,
        positions: played.positions,
    };
}

function sameJson(a: unknown, b: unknown): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

/** Throw unless `games` are exactly the plan's games, one file each, played
 *  under `config`. */
export function assertGamesMatchPlan(
    games: readonly CensusGameFile[],
    plan: readonly PlannedGame[]
): void {
    const want = plan.map((g) => g.id).sort();
    const have = games.map((g) => g.id).sort();
    if (!sameJson(want, have)) {
        const missing = want.filter((id) => !have.includes(id));
        const extra = have.filter((id) => !want.includes(id));
        throw new Error(
            `Arm Census: the game files are not the plan's games ` +
                `(missing ${missing.join(", ") || "none"}; ` +
                `extra ${extra.join(", ") || "none"}).`
        );
    }
}

function gameMeta(g: CensusGameFile): CensusGameMeta {
    return {
        id: g.id,
        format: g.format,
        decks: g.decks,
        counterSeats: g.counterSeats,
        seed: g.seed,
        result: g.result,
        positions: g.positions.length,
    };
}

/** The positions of slice `i/n`, over the games in the order given:
 *  position `k` of the flattened list when `k % n === i - 1`. */
export function shardPositions(
    games: readonly CensusGameFile[],
    slice: Slice
): { game: string; index: number }[] {
    const all = games.flatMap((g) =>
        g.positions.map((p) => ({ game: g.id, index: p.index }))
    );
    return sliceOf(all, slice);
}

/** Re-search slice `i/n` of the saved positions under every arm. Games are
 *  ordered by id, so every shard of one census cuts the same list whatever
 *  order the files were read in. */
export function runCensusShard(
    files: readonly CensusGameFile[],
    slice: Slice,
    options: {
        arms?: readonly SearchVariant[];
        searchArm?: ArmSearchFn;
        onRecord?: (done: number, total: number) => void;
    } = {}
): CensusShard {
    const arms = options.arms ?? CENSUS_ARMS;
    const games = [...files].sort((a, b) => (a.id < b.id ? -1 : 1));
    for (let i = 1; i < games.length; i++) {
        if (games[i].id === games[i - 1].id) {
            throw new Error(`Arm Census: game ${games[i].id} is read twice.`);
        }
    }
    const config = games[0]?.config;
    for (const g of games) {
        if (!sameJson(g.config, config)) {
            throw new Error(
                `Arm Census: game ${g.id} was played under another config.`
            );
        }
    }
    const byId = new Map(games.map((g) => [g.id, g]));
    const todo = shardPositions(games, slice);
    const records: ShardRecord[] = [];
    for (const { game, index } of todo) {
        const file = byId.get(game)!;
        const record = measureCensusRoot(
            loadCensusRoot(file.positions[index]),
            {
                arms,
                deckKnowledge: file.deckKnowledge,
                searchArm: options.searchArm,
            }
        );
        records.push({ game, index, record });
        options.onRecord?.(records.length, todo.length);
    }
    return {
        config,
        arms: arms.map((a) => a.name),
        slice,
        games: games.map(gameMeta),
        records,
    };
}

/** Join the shards of one census. Throws when they disagree on the census,
 *  when a slice is missing or held twice, or when a position is not
 *  measured exactly once. */
export function mergeCensusShards(
    shards: readonly CensusShard[]
): MergedCensus {
    if (shards.length === 0) throw new Error("Arm Census: no shard to merge.");
    const [first] = shards;
    const count = first.slice.count;
    const seen = new Set<number>();
    for (const s of shards) {
        if (
            !sameJson(s.config, first.config) ||
            !sameJson(s.arms, first.arms) ||
            !sameJson(s.games, first.games) ||
            s.slice.count !== count
        ) {
            throw new Error(
                `Arm Census: shard ${s.slice.index}/${s.slice.count} is ` +
                    `not a shard of the same census.`
            );
        }
        if (seen.has(s.slice.index)) {
            throw new Error(
                `Arm Census: shard ${s.slice.index}/${count} is held twice.`
            );
        }
        seen.add(s.slice.index);
    }
    const missing: number[] = [];
    for (let i = 1; i <= count; i++) if (!seen.has(i)) missing.push(i);
    if (missing.length > 0) {
        throw new Error(
            `Arm Census: shard(s) ${missing.map((i) => `${i}/${count}`).join(", ")} missing.`
        );
    }

    const byGame = new Map<string, (ArmCensusRecord | undefined)[]>(
        first.games.map((g) => [g.id, new Array(g.positions)])
    );
    for (const s of shards) {
        for (const r of s.records) {
            const slots = byGame.get(r.game);
            if (!slots || r.index < 0 || r.index >= slots.length) {
                throw new Error(
                    `Arm Census: record ${r.game}#${r.index} names no ` +
                        `saved position.`
                );
            }
            if (slots[r.index] !== undefined) {
                throw new Error(
                    `Arm Census: position ${r.game}#${r.index} is measured twice.`
                );
            }
            slots[r.index] = r.record;
        }
    }
    const games = first.games.map(({ positions: _n, ...meta }) => {
        const slots = byGame.get(meta.id)!;
        // A plain loop: `forEach` would skip the holes it must report.
        const records: ArmCensusRecord[] = [];
        for (let i = 0; i < slots.length; i++) {
            const r = slots[i];
            if (r === undefined) {
                throw new Error(
                    `Arm Census: position ${meta.id}#${i} is missing.`
                );
            }
            records.push(r);
        }
        return { ...meta, records };
    });
    return { config: first.config, arms: first.arms, games };
}
