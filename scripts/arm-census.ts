#!/usr/bin/env bun
/**
 * `bun run arm-census` — the Arm Census (PRD issue #11172, issue #11178):
 * the same root positions re-searched under every arm, played once, saved,
 * sharded, merged into one reading.
 *
 *   bun run arm-census local --out <dir> [--games 1] [--iterations 1320]
 *   bun run arm-census play  --out <dir> [--slice i/n]
 *   bun run arm-census shard --positions <dir> --slice i/n --out <file>
 *   bun run arm-census merge --out <file> <shard.json>…
 *
 * Census options (`local` and `play`): `--seed <n>` (the population seed,
 * default `POPULATION_SEED`), `--seatings <n>` (default 1), `--iterations
 * <n>` (default the `expert` budget, 1320), `--only <id,…>` (only these
 * games of the plan, by id: `s1-vintage-cube-01`), `--games <n>` (only the
 * first n games left; `local` defaults to 1, `play` to every game).
 *
 * - `play` plays the base games of slice `i/n` of the plan (game k when
 *   k % n = i − 1) and writes one `game-<id>.json` per game: the result and
 *   every saved root position.
 * - `shard` reads every game file under `--positions`, checks they are the
 *   plan's games, and re-searches slice `i/n` of their positions under every
 *   arm.
 * - `merge` joins the shards (refused on a missing or doubled slice), writes
 *   the merged census with its reading, and prints the reading.
 * - `local` is the three in one process, slice 1/1: the same census on a
 *   small slice.
 *
 * The hosted run is `.github/workflows/arm-census.yml`, dispatched by hand.
 * Guide: `docs/guides/arm-census.md`. Exit 0: done (the verdict is the
 * answer, not the exit code); 1: a refusal or a crash.
 */

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
    formatArmCensusReading,
    readArmCensus,
} from "../src/lib/ai/selfplay/armCensusReading";
import { readSourcedDecks } from "./seed-preset-deck";
import {
    POPULATION_SEED,
    censusPopulation,
    readCubeLists,
    type CensusDeck,
} from "./lib/arm-census-population";
import {
    EXPERT_ITERATIONS,
    assertGamesMatchPlan,
    censusPlan,
    mergeCensusShards,
    parseSlice,
    playCensusGame,
    runCensusShard,
    sliceOf,
    type CensusConfig,
    type CensusGameFile,
    type CensusShard,
    type MergedCensus,
    type Slice,
} from "./lib/arm-census";

const GAME_PREFIX = "game-";
/** A progress line every this many saved positions. */
const PROGRESS_EVERY = 10;

type Flags = { values: Map<string, string>; rest: string[] };

function parseFlags(argv: readonly string[]): Flags {
    const values = new Map<string, string>();
    const rest: string[] = [];
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (!a.startsWith("--")) {
            rest.push(a);
            continue;
        }
        const v = argv[i + 1];
        if (v === undefined || v.startsWith("--")) fail(`${a} needs a value`);
        values.set(a.slice(2), v);
        i++;
    }
    return { values, rest };
}

function fail(message: string): never {
    console.error(`arm-census: ${message}`);
    process.exit(1);
}

function intFlag(flags: Flags, name: string, fallback: number): number {
    const raw = flags.values.get(name);
    if (raw === undefined) return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1)
        fail(`--${name} must be a positive integer`);
    return n;
}

function required(flags: Flags, name: string): string {
    const v = flags.values.get(name);
    if (v === undefined) fail(`--${name} is required`);
    return v;
}

function readPopulation(): CensusDeck[] {
    const { decks, unread } = readSourcedDecks();
    for (const u of unread) console.error(`unread: ${u}`);
    return censusPopulation(decks, readCubeLists());
}

function censusConfig(flags: Flags, defaultGames: number | null): CensusConfig {
    const games = flags.values.has("games")
        ? intFlag(flags, "games", 1)
        : defaultGames;
    return {
        populationSeed: intFlag(flags, "seed", POPULATION_SEED),
        only:
            flags.values
                .get("only")
                ?.split(",")
                .map((id) => id.trim()) ?? null,
        seatings: intFlag(flags, "seatings", 1),
        iterations: intFlag(flags, "iterations", EXPERT_ITERATIONS),
        games,
    };
}

function writeJson(path: string, value: unknown): void {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(value));
}

function minutes(ms: number): string {
    return `${(ms / 60_000).toFixed(1)} min`;
}

function play(
    population: readonly CensusDeck[],
    config: CensusConfig,
    slice: Slice,
    outDir: string
): CensusGameFile[] {
    const games = sliceOf(censusPlan(population, config), slice);
    console.error(
        `play ${slice.index}/${slice.count}: ${games.length} game(s), ` +
            `${config.iterations} iterations`
    );
    const files: CensusGameFile[] = [];
    for (const game of games) {
        const t0 = Date.now();
        const file = playCensusGame(game, config, {
            onPosition: (n) => {
                if (n % PROGRESS_EVERY === 0) {
                    console.error(
                        `  ${game.id}: ${n} positions (${minutes(Date.now() - t0)})`
                    );
                }
            },
        });
        writeJson(join(outDir, `${GAME_PREFIX}${game.id}.json`), file);
        files.push(file);
        console.error(
            `  ${game.id}: ${file.positions.length} positions, ` +
                `${file.result.reason}, ${file.result.turns} turns ` +
                `(${minutes(Date.now() - t0)})`
        );
    }
    return files;
}

function readGameFiles(dir: string): CensusGameFile[] {
    return readdirSync(dir)
        .filter((f) => f.startsWith(GAME_PREFIX) && f.endsWith(".json"))
        .map(
            (f) =>
                JSON.parse(readFileSync(join(dir, f), "utf8")) as CensusGameFile
        );
}

function shard(
    population: readonly CensusDeck[],
    games: readonly CensusGameFile[],
    slice: Slice
): CensusShard {
    if (games.length === 0) fail("no game file to shard");
    assertGamesMatchPlan(games, censusPlan(population, games[0].config));
    const t0 = Date.now();
    const out = runCensusShard(games, slice, {
        onRecord: (done, total) =>
            console.error(
                `  shard ${slice.index}/${slice.count}: ${done}/${total} ` +
                    `positions (${minutes(Date.now() - t0)})`
            ),
    });
    return out;
}

function headCommit(): string {
    const r = spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" });
    return r.status === 0 ? r.stdout.trim() : "unknown";
}

/** The merged census, its reading, and the report the run prints. */
function merge(shards: readonly CensusShard[], out: string): string {
    const merged: MergedCensus = mergeCensusShards(shards);
    const reading = readArmCensus(merged.games);
    const commit = headCommit();
    writeJson(out, { commit, ...merged, reading });
    const positions = merged.games.reduce((n, g) => n + g.records.length, 0);
    const c = merged.config;
    const lines = [
        `Arm Census at ${commit}`,
        `population seed ${c.populationSeed}, ${c.seatings} seating(s), ` +
            `${c.iterations} iterations, ` +
            `${c.games === null ? "every game" : `first ${c.games} game(s)`}; ` +
            `arms ${merged.arms.join(", ")}`,
        `${merged.games.length} games, ${positions} positions, ` +
            `${shards.length} shard(s)`,
        "",
        ...merged.games.map(
            (g) =>
                `- ${g.id}: ${g.decks.A} vs ${g.decks.B}, ` +
                `${g.result.reason}, ${g.result.turns} turns, ` +
                `${g.records.length} positions`
        ),
        "",
        formatArmCensusReading(reading),
    ];
    return lines.join("\n");
}

function main(): void {
    const [mode, ...argv] = process.argv.slice(2);
    const flags = parseFlags(argv);
    switch (mode) {
        case "play": {
            const slice = parseSlice(flags.values.get("slice") ?? "1/1");
            play(
                readPopulation(),
                censusConfig(flags, null),
                slice,
                resolve(required(flags, "out"))
            );
            return;
        }
        case "shard": {
            const slice = parseSlice(required(flags, "slice"));
            const games = readGameFiles(resolve(required(flags, "positions")));
            writeJson(
                resolve(required(flags, "out")),
                shard(readPopulation(), games, slice)
            );
            return;
        }
        case "merge": {
            if (flags.rest.length === 0) fail("merge needs shard files");
            const shards = flags.rest.map(
                (f) => JSON.parse(readFileSync(f, "utf8")) as CensusShard
            );
            console.log(merge(shards, resolve(required(flags, "out"))));
            return;
        }
        case "local": {
            const dir = resolve(required(flags, "out"));
            const population = readPopulation();
            const games = play(
                population,
                censusConfig(flags, 1),
                { index: 1, count: 1 },
                dir
            );
            const one = shard(population, games, { index: 1, count: 1 });
            writeJson(join(dir, "shard-1.json"), one);
            console.log(merge([one], join(dir, "arm-census.json")));
            return;
        }
        default:
            fail(
                `unknown mode "${mode ?? ""}": local | play | shard | merge ` +
                    `(see the header of scripts/arm-census.ts)`
            );
    }
}

if (import.meta.main) {
    try {
        main();
    } catch (e) {
        fail(e instanceof Error ? e.message : String(e));
    }
}
