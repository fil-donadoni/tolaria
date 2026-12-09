// `bun run playbook:synthetic` flags (issue #11346). Pure: argv in, options
// or a thrown usage error out.

import { availableParallelism } from "node:os";

export const PLAYBOOK_SYNTHETIC_COMMANDS = [
    "sample",
    "plan",
    "render",
    "judge",
    "lower",
    "report",
] as const;

export type PlaybookSyntheticCommand =
    (typeof PLAYBOOK_SYNTHETIC_COMMANDS)[number];

export type PlaybookSyntheticArgs = {
    command: PlaybookSyntheticCommand;
    /** The run directory — never inside the checkout. */
    run: string;
    /** sample: games to play. */
    games: number;
    /** sample: engine processes at once. */
    workers: number;
    /** sample: wall-clock seconds before a game is killed as undecided. */
    gameTimeout: number;
    /** sample: decided games every deck is brought up to (0 = off). */
    topUp: number;
    /** sample: top-up rounds at most — a deck whose games never end stops. */
    topUpRounds: number;
    /** sample: search iterations per decision, both seats. */
    iterations: number;
    /** sample/plan/report: the seed of games, selection and reading sample. */
    seed: number;
    /** plan: positions to judge. */
    total: number;
    /** plan: most positions of one Decision Class taken from one game. */
    perGameCap: number;
    /** plan: a hole round (ADR 0187 Amendment IV) — the move kinds it aims
     *  at, instead of the admitted classes. Empty: a class round. */
    kinds: string[];
    /** judge: the Playbook checkout holding `guidelines/` and `primers/`. */
    guidance?: string;
    model: string;
    effort: string;
    concurrency: number;
    /** report: Synthetic Verdicts in the owner's reading sample. */
    sample: number;
};

/** The budget the owner approved for the first batch (issue #11346): at the
 *  ladder's 400 most games outran the time limit and the batch would have
 *  taken three times as long. */
export const SYNTHETIC_ITERATIONS = 100;
/** The ticket's own number: games, selection and sample are reproducible. */
export const SYNTHETIC_SEED = 11346;

export const PLAYBOOK_SYNTHETIC_USAGE = `usage: bun run playbook:synthetic -- <sample|plan|render|judge|lower|report> --run <dir outside the checkout>
  sample  [--games 400] [--workers N] [--iterations ${SYNTHETIC_ITERATIONS}] [--game-timeout 1200] [--seed ${SYNTHETIC_SEED}]
          [--top-up K] [--top-up-rounds 4]   then play more games until every deck has K decided games
  plan    [--total 1400] [--per-game-cap 2] [--seed ${SYNTHETIC_SEED}]
          [--kind <move kind>[,…]]   a hole round: aim at those move kinds, not the admitted classes
  render
  judge   --guidance <tolaria-playbook checkout> [--model claude-opus-5-5] [--effort high] [--concurrency 4]
  lower
  report  [--sample 30] [--seed ${SYNTHETIC_SEED}]`;

export function parsePlaybookSyntheticArgs(
    argv: readonly string[]
): PlaybookSyntheticArgs {
    const [command, ...rest] = argv;
    if (
        !PLAYBOOK_SYNTHETIC_COMMANDS.includes(
            command as PlaybookSyntheticCommand
        )
    ) {
        throw new Error(
            `unknown command ${command ?? "(none)"}\n${PLAYBOOK_SYNTHETIC_USAGE}`
        );
    }
    const args: Omit<PlaybookSyntheticArgs, "run"> & { run?: string } = {
        command: command as PlaybookSyntheticCommand,
        games: 400,
        workers: Math.max(1, Math.min(availableParallelism() - 1, 4)),
        iterations: SYNTHETIC_ITERATIONS,
        gameTimeout: 1200,
        topUp: 0,
        topUpRounds: 4,
        seed: SYNTHETIC_SEED,
        total: 1400,
        perGameCap: 2,
        kinds: [],
        model: "claude-opus-5-5",
        effort: "high",
        concurrency: 4,
        sample: 30,
    };
    const value = (i: number, flag: string): string => {
        const v = rest[i + 1];
        if (v === undefined || v.startsWith("--")) {
            throw new Error(
                `${flag} needs a value\n${PLAYBOOK_SYNTHETIC_USAGE}`
            );
        }
        return v;
    };
    const positive = (raw: string, flag: string): number => {
        const n = Number(raw);
        if (!Number.isInteger(n) || n < 1) {
            throw new Error(`${flag} must be a positive integer, got ${raw}`);
        }
        return n;
    };
    const numeric: Record<string, keyof PlaybookSyntheticArgs> = {
        "--games": "games",
        "--workers": "workers",
        "--iterations": "iterations",
        "--game-timeout": "gameTimeout",
        "--top-up": "topUp",
        "--top-up-rounds": "topUpRounds",
        "--seed": "seed",
        "--total": "total",
        "--per-game-cap": "perGameCap",
        "--concurrency": "concurrency",
        "--sample": "sample",
    };
    for (let i = 0; i < rest.length; i++) {
        const flag = rest[i];
        if (flag in numeric) {
            (args as Record<string, unknown>)[numeric[flag]] = positive(
                value(i++, flag),
                flag
            );
        } else if (flag === "--run") {
            args.run = value(i++, flag);
        } else if (flag === "--guidance") {
            args.guidance = value(i++, flag);
        } else if (flag === "--kind") {
            const kinds = value(i++, flag)
                .split(",")
                .map((k) => k.trim())
                .filter(Boolean);
            for (const k of kinds) {
                if (!/^[a-z]+(-[a-z]+)*$/.test(k)) {
                    throw new Error(`--kind: ${k} is not a move kind`);
                }
            }
            args.kinds = [...new Set([...args.kinds, ...kinds])];
        } else if (flag === "--model") {
            args.model = value(i++, flag);
        } else if (flag === "--effort") {
            args.effort = value(i++, flag);
        } else {
            throw new Error(
                `unknown flag ${flag}\n${PLAYBOOK_SYNTHETIC_USAGE}`
            );
        }
    }
    if (!args.run) {
        throw new Error(`--run is required\n${PLAYBOOK_SYNTHETIC_USAGE}`);
    }
    return { ...args, run: args.run };
}
