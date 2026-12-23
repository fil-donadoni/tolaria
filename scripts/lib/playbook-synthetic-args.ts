// `bun run playbook:synthetic` flags (issue #11346). Pure: argv in, options
// or a thrown usage error out.

import { availableParallelism } from "node:os";
import { decisionClassesOfText } from "../../convex/gre/ai/playbook/classGate";

export const PLAYBOOK_SYNTHETIC_COMMANDS = [
    "sample",
    "plan",
    "render",
    "judge",
    "lower",
    "report",
    "paired",
    "paired-report",
    "bottoming",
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
    /** sample: CPU seconds of its own work before a game is killed as
     *  undecided (issue #13552) — never wall-clock. */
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
     *  at, instead of the admitted classes. Empty: a class round.
     *  sample: the move kinds to chase supply of (issue #12173). */
    kinds: string[];
    /** plan: an opening-hand round (issue #12023) — the deck its hands are
     *  dealt from, by id. Unset: positions come from the sampled games. */
    deck?: string;
    /** sample/plan: a vertical round (issue #12192) — the deck, by id, seated
     *  in every game against its whole pool, mirror included; `plan` keeps only
     *  the positions that deck decides. Unset: every pair of decks. */
    focus?: string;
    /** sample: with `--focus`, keep extending the games by `--games` until the
     *  focus deck has decided this many positions (0 = one batch). */
    targetPositions: number;
    /** plan: the deck's own Deck Primer, the text every position of the round
     *  reads (written into the run's guidance map) — an opening-hand round's
     *  hands, or a vertical round's positions. */
    primer?: string;
    /** plan: distinct hands dealt per hand size, on the play and on the draw. */
    hands: number;
    /** plan: the hand sizes dealt — 7 is the keep-or-mulligan declaration, a
     *  smaller size the bottoming after `7 − size` mulligans. */
    handSizes: number[];
    /** sample --kind: kept positions every aimed kind is brought up to. */
    kindSupply: number;
    /** sample --kind: games per deck that asked a short kind, per round. */
    kindGames: number;
    /** plan: keep the positions of a stalled seat (one land, or nothing
     *  played, after three turns each — issue #13553); off by default. */
    keepStalled: boolean;
    /** judge: the Playbook checkout holding `guidelines/` and `primers/`. */
    guidance?: string;
    model: string;
    effort: string;
    concurrency: number;
    /** report: Synthetic Verdicts in the owner's reading sample;
     *  paired-report: moved decisions in it. */
    sample: number;
    /** paired: the Playbook store's entries file the `with` arm reads. */
    store?: string;
    /** paired: its calibration (default: the store's `.calibration.json`). */
    calibration?: string;
    /** paired: the directory of the exported Playbook Policy pair the `with`
     *  arm proposes with, in place of the likeness reading (issue #13712). */
    policy?: string;
    /** paired: the Decision Classes the `with` arm's proposal is kept in, by
     *  the class of the proposed move (issue #13712); unset, every class. */
    classes?: string;
    /** paired-report: other paired runs read together with `--run`, each with
     *  its own seeds (issue #13712). */
    also: string[];
};

/** The budget the owner approved for the first batch (issue #11346): at the
 *  ladder's 400 most games outran the time limit and the batch would have
 *  taken three times as long. */
export const SYNTHETIC_ITERATIONS = 100;
/** The ticket's own number: games, selection and sample are reproducible. */
export const SYNTHETIC_SEED = 11346;
/** `paired`'s seed (issue #12396): games the store never saw. The store's
 *  games were sampled at {@link SYNTHETIC_SEED} and its top-ups. */
export const PAIRED_SEED = 12396;

/** `plan --deck`'s value for every deck of the population (issue #13542). */
export const ALL_DECKS = "all";

/** `paired --focus`'s value for a field round: every deck of the population
 *  takes the focus seat in turn (issue #13712). */
export const FIELD_FOCUS = ALL_DECKS;

/** Whether `--deck <spec>` names several decks: a comma list, or `all`. */
export function namesSeveralDecks(spec: string): boolean {
    return spec === ALL_DECKS || spec.includes(",");
}

export const PLAYBOOK_SYNTHETIC_USAGE = `usage: bun run playbook:synthetic -- <sample|plan|render|judge|lower|report|paired|paired-report|bottoming> --run <dir outside the checkout>
  sample  [--focus <deck id> [--target-positions N]]   a vertical round: that deck against its whole pool, mirror included
          [--games 400] [--workers N] [--iterations ${SYNTHETIC_ITERATIONS}] [--game-timeout 1800] [--seed ${SYNTHETIC_SEED}]
          [--top-up K] [--top-up-rounds 4]   then play more games until every deck has K decided games
          [--kind <move kind>[,…] [--kind-supply 20] [--kind-games 4]]   then, in rounds, more games of the decks
              that asked a kind short of --kind-supply kept positions (at most --top-up-rounds rounds)
  plan    [--total 1400] [--per-game-cap 2] [--seed ${SYNTHETIC_SEED}]
          [--kind <move kind>[,…]]   a hole round: aim at those move kinds, not the admitted classes
          [--keep-stalled]   keep the positions where a seat is stalled (one land, or nothing played, after three turns each)
          [--focus <deck id> --primer <Deck Primer file>]   a vertical round: only that deck's positions, read with its Deck Primer
  plan    --deck <deck id> --primer <Deck Primer file> [--hands 20] [--hand-sizes 7,6,5] [--seed ${SYNTHETIC_SEED}]
          an opening-hand round: hands dealt from the deck, judged with its Deck Primer
  plan    --deck <deck id>[,…]|all [--hands 20] [--hand-sizes 7,6,5] [--seed ${SYNTHETIC_SEED}]
          the same with no Deck Primer, over those decks: the hands read the mulligan Guideline alone
  render
  judge   --guidance <tolaria-playbook checkout> (optional for an opening-hand round with a Deck Primer) [--model claude-opus-5-5] [--effort high] [--concurrency 4]
  lower
  report  [--sample 30] [--seed ${SYNTHETIC_SEED}]
  paired  --focus <deck id> --store <entries.jsonl> [--calibration <file>] --primer <Deck Primer file>
          [--games 40] [--workers N] [--iterations ${SYNTHETIC_ITERATIONS}] [--game-timeout 1800] [--seed ${PAIRED_SEED}]
          the Playbook in real games: each game twice, the focus deck without and with the Playbook;
          writes the moved decisions as the selection (then render, judge as above)
  paired  --focus all --store <entries.jsonl> [--policy <dir>]   a field round: every deck takes the focus seat in turn,
          no Deck Primer (the judge reads the Guidelines and Archetype Primers)
          --policy <dir>   the with arm proposes with the exported Playbook Policy pair in <dir>, at weight 1
          --classes <class>[,…]   only the proposals whose move is in those Decision Classes
  paired-report [--also <run>[,<run>…]] [--sample 30] [--seed ${PAIRED_SEED}]   the aggregates (with --also, over every run named, into --run), and the owner's reading file of moved decisions
  bottoming   a judged opening-hand round: the bottoming rule's agreement with its Verdicts, and the split of the rest
  rejudge-plan, rejudge   a slice of a store's Synthetic Verdicts asked again (their own flags: rejudge-plan --help)`;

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
        gameTimeout: 1800,
        topUp: 0,
        topUpRounds: 4,
        seed: SYNTHETIC_SEED,
        total: 1400,
        perGameCap: 2,
        kinds: [],
        hands: 20,
        targetPositions: 0,
        handSizes: [7, 6, 5],
        kindSupply: 20,
        kindGames: 4,
        keepStalled: false,
        model: "claude-opus-5-5",
        effort: "high",
        concurrency: 4,
        sample: 30,
        also: [],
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
    const paired = command === "paired" || command === "paired-report";
    if (paired) {
        args.seed = PAIRED_SEED;
        args.games = 40;
    }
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
        "--hands": "hands",
        "--target-positions": "targetPositions",
        "--kind-supply": "kindSupply",
        "--kind-games": "kindGames",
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
        } else if (flag === "--store") {
            args.store = value(i++, flag);
        } else if (flag === "--calibration") {
            args.calibration = value(i++, flag);
        } else if (flag === "--also") {
            args.also = value(i++, flag).split(",").filter(Boolean);
        } else if (flag === "--policy") {
            args.policy = value(i++, flag);
        } else if (flag === "--classes") {
            args.classes = value(i++, flag);
            // A wrong name fails here, not in every game of the arm.
            decisionClassesOfText(args.classes);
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
        } else if (flag === "--deck") {
            args.deck = value(i++, flag);
        } else if (flag === "--focus") {
            args.focus = value(i++, flag);
        } else if (flag === "--primer") {
            args.primer = value(i++, flag);
        } else if (flag === "--hand-sizes") {
            const raw = value(i++, flag);
            const sizes = raw.split(",").map((n) => Number(n.trim()));
            if (sizes.some((n) => !Number.isInteger(n) || n < 1 || n > 7)) {
                throw new Error(
                    `--hand-sizes: ${raw} is not a list of hand sizes 1 to 7`
                );
            }
            args.handSizes = [...new Set(sizes)].sort((a, b) => b - a);
        } else if (flag === "--keep-stalled") {
            args.keepStalled = true;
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
    if (
        args.keepStalled &&
        (args.command !== "plan" || args.deck !== undefined)
    ) {
        throw new Error(
            "--keep-stalled is read by plan on played games only: a dealt hand has no seat that stalled"
        );
    }
    if (args.deck !== undefined && args.kinds.length > 0) {
        throw new Error(
            "--deck and --kind are two rounds: an opening-hand round aims at the mulligan kinds itself"
        );
    }
    if (
        args.deck !== undefined &&
        args.primer !== undefined &&
        namesSeveralDecks(args.deck)
    ) {
        throw new Error(
            "--primer with several decks: a Deck Primer is one deck's (leave it out and the hands read the mulligan Guideline alone)"
        );
    }
    if (paired && args.seed === SYNTHETIC_SEED) {
        throw new Error(
            `--seed ${SYNTHETIC_SEED} is the sampled games' seed: the paired games are games the store never saw`
        );
    }
    if (
        (args.store !== undefined || args.calibration !== undefined) &&
        args.command !== "paired"
    ) {
        throw new Error("--store and --calibration are read by paired only");
    }
    if (args.also.length > 0 && args.command !== "paired-report") {
        throw new Error("--also is read by paired-report only");
    }
    if (args.policy !== undefined && args.command !== "paired") {
        throw new Error("--policy is read by paired only");
    }
    if (args.classes !== undefined && args.command !== "paired") {
        throw new Error("--classes is read by paired only");
    }
    if (args.command === "paired") {
        if (args.policy !== undefined && args.calibration !== undefined) {
            throw new Error(
                "--policy and --calibration are two readings: the Policy's pull comes off its own margin curve"
            );
        }
        const field = args.focus === FIELD_FOCUS;
        if (field && args.primer !== undefined) {
            throw new Error(
                "--primer with --focus all: a Deck Primer is one deck's"
            );
        }
        const missing = [
            args.focus === undefined ? "--focus" : null,
            args.store === undefined ? "--store" : null,
            args.primer === undefined && !field ? "--primer" : null,
        ].filter(Boolean);
        if (missing.length > 0) {
            throw new Error(
                `paired needs ${missing.join(", ")}: the deck it measures, the store the with arm reads, and the Deck Primer its moved decisions are judged with`
            );
        }
        if (
            args.topUp > 0 ||
            args.kinds.length > 0 ||
            args.targetPositions > 0
        ) {
            throw new Error(
                "paired plays its --games and nothing more: no --top-up, --kind or --target-positions"
            );
        }
        return { ...args, run: args.run };
    }
    if (
        args.focus !== undefined &&
        args.command !== "sample" &&
        args.command !== "plan"
    ) {
        throw new Error(
            "--focus is read by sample and plan only: the later steps follow the plan"
        );
    }
    if (args.targetPositions > 0 && args.command !== "sample") {
        throw new Error("--target-positions is read by sample only");
    }
    if (args.command === "sample" && args.primer !== undefined) {
        throw new Error(
            "--primer is read by plan: sample plays the games, it reads no text"
        );
    }
    if (args.focus !== undefined && args.deck !== undefined) {
        throw new Error(
            "--focus and --deck are two rounds: --deck deals opening hands, --focus keeps one deck's positions from played games"
        );
    }
    if (args.focus !== undefined && args.topUp > 0) {
        throw new Error(
            "--focus and --top-up: a vertical round extends its own games (--target-positions), never tops up the other decks"
        );
    }
    if (
        args.command === "sample" &&
        args.focus !== undefined &&
        args.kinds.length > 0
    ) {
        throw new Error(
            "sample --focus and --kind: a kind round plays more games of the decks that asked the kind, a vertical round only its own deck's"
        );
    }
    if (args.targetPositions > 0 && args.focus === undefined) {
        throw new Error(
            "--target-positions counts the --focus deck's positions"
        );
    }
    if (
        args.command === "plan" &&
        args.focus !== undefined &&
        args.primer === undefined
    ) {
        throw new Error(
            "plan --focus needs --primer: every position of the round reads the deck's own Deck Primer"
        );
    }
    if (
        args.primer !== undefined &&
        args.deck === undefined &&
        args.focus === undefined
    ) {
        throw new Error(
            "--primer is read only by an opening-hand round (--deck) or a vertical round (--focus)"
        );
    }
    return { ...args, run: args.run };
}
