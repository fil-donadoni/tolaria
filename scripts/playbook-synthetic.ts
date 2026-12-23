#!/usr/bin/env bun
// `bun run playbook:synthetic` — Synthetic Verdicts at volume (ADR 0187
// Decision 5, issue #11346): positions taken from decided Bot-against-Bot
// games on the Preset Decks and the owner's `[VC]` lists, judged by a
// language model with the approved Play Guidelines and Archetype Primers,
// only in the admitted Decision Classes, aimed where the Brain is weak, and
// lowered to Playbook entries. How to run it: `docs/guides/playbook-synthetic.md`.
//
// Every artefact lives in a RUN DIRECTORY outside the checkout — positions,
// answers and entries are the Playbook, which is not published with the code:
//
//   sample   plays the games (one `playbook-synthetic-worker.ts` process per
//            worker)
//   plan     chooses the positions to judge; prints the volume per class and
//            plan and its list-price equivalent — what the owner approves.
//            `plan --deck <id> --primer <file>` deals opening hands from one
//            deck instead (issue #12023), every hand reading the deck's own
//            Deck Primer through the run's guidance map
//            `plan --deck <id>[,…]|all` with no `--primer` deals them from
//            several decks, reading the mulligan Guideline alone
//   render   rebuilds the chosen positions and renders them for the model
//            (the engine half, in the blade vitest config)
//   judge    asks the model, once per position (the usage: through the
//            `claude` CLI it is drawn from the subscription, not billed)
//   lower    turns each answer into an entry (the engine half)
//   report   counts, usage, and the owner's reading sample
//   paired   the Playbook in real games: the focus deck's
//            games, each played without the Playbook and with it; the
//            decisions it moved become the selection for render and judge
//   paired-report  the paired round's aggregates and the owner's file
import { execFile, spawn } from "node:child_process";
import {
    appendFileSync,
    existsSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    rmSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { JUDGE_PROMPT_VERSION } from "../convex/gre/ai/verdicts/judgePosition";
import { isInsideCheckout } from "./lib/playbook-export";
import {
    ADMISSION_READING,
    admittedClasses,
    approvedGuidance,
    assertMapCovers,
    parseGuidanceFile,
    classWeights,
    estimateSpendUsd,
    formatSyntheticReport,
    holeKindOfPosition,
    holeKindWeights,
    judgeRows,
    ownerSample,
    planFieldGames,
    planFocusedGames,
    planGames,
    planTopUp,
    decidedByDeck,
    decksAskingKind,
    formatKindCensus,
    formatUndecidedCensus,
    psCpuTimeMs,
    kindCensus,
    planKindTopUp,
    type PlannedGame,
    selectPositions,
    type JudgedRow,
    type LowerSummary,
    type SampledRow,
} from "./lib/playbook-synthetic";
import { type SeatedDeck } from "./lib/playbook-synthetic-decks";
import { syntheticPopulation } from "./lib/playbook-synthetic-population";
import {
    FIELD_FOCUS,
    parsePlaybookSyntheticArgs,
} from "./lib/playbook-synthetic-args";
import {
    cardFactsByName,
    formatStalledCounts,
    leaveOutStalled,
} from "./lib/playbook-synthetic-stalled";
import { claudeCliModel } from "./lib/verdict-judge-model";
import { readGuidanceMap } from "./lib/verdict-judge";
import {
    BOTTOMING_DISAGREEMENTS,
    MULLIGAN_ROUND_KINDS,
    bottomingReading,
    colourBlindReader,
    mulliganCardReaderOf,
    mulliganGuidanceMap,
    openingHandDecks,
    planMulliganRounds,
    presentRulePickIndex,
} from "./lib/playbook-synthetic-mulligan";
import type { MulliganSpot } from "../convex/gre/ai/playbook/mulliganCandidates";
import type { SyntheticPosition } from "../convex/gre/ai/playbook/syntheticTypes";
import {
    syntheticGameIdOf,
    type SyntheticKindTally,
} from "../src/lib/ai/selfplay/syntheticPositions";
import { playbookSideOfGame } from "../convex/gre/ai/playbook/split";
import { CLASS_OF_MOVE_KIND } from "../convex/gre/ai/verdicts/coverage";
import { parseReviewFile } from "../convex/playbookReviewFile";
import {
    playbookEntriesOfFiles,
    playbookPositionIdOf,
} from "../convex/gre/ai/playbook/entriesFile";
import type { PlaybookEntry } from "../convex/gre/ai/playbook/types";
import {
    formatRejudgePlan,
    formatRejudgeReport,
    guidanceIndexOf,
    isRejudgeCommand,
    overwriteRows,
    parseRejudgeArgs,
    planRejudge,
    rejudgeItems,
    selectRejudgeSlice,
    settledStore,
    settleRejudge,
    suspectEntryIdsOf,
    unsettledOwnerSample,
    type RejudgeAnswer,
    type RejudgeArgs,
    type RejudgeItem,
    type RejudgeMissing,
    type RejudgeStoreEntry,
} from "./lib/playbook-synthetic-rejudge";
import {
    formatPairedReport,
    isTimeout,
    modelCall,
    movedDecisions,
    ownerCall,
    pairedOwnerSample,
    type JudgedMoved,
    type PairedLine,
} from "./lib/playbook-synthetic-paired";

const ENGINE_SPEC = "convex/gre/ai/blade/__tests__/playbook-synthetic.spec.ts";
const CATALOGUE_VERSION_FILE = "data/catalogue/source-hash.json";

function readJsonLines<T>(path: string): T[] {
    return readFileSync(path, "utf8")
        .split("\n")
        .filter((l) => l.trim().length > 0)
        .map((l) => JSON.parse(l) as T);
}

const WORKER = "scripts/playbook-synthetic-worker.ts";

/** The exit code `runProcess` reports for a child it killed at its limit. */
const TIMED_OUT = -1;

/** How often a limited child's CPU time is read. */
const CPU_POLL_MS = 5_000;

/** Run `argv`, its output to `logPath`. With `cpuLimitMs`, the child is
 *  killed once its CPU time reaches it (issue #13552): CPU, not wall-clock,
 *  so a host asleep or busy with other work never kills a game that is still
 *  progressing — only the game's own work counts. */
function runProcess(
    root: string,
    argv: string[],
    env: Record<string, string>,
    logPath: string,
    cpuLimitMs?: number
): Promise<number> {
    return new Promise((done) => {
        const child = spawn(argv[0], argv.slice(1), {
            cwd: root,
            env: { ...process.env, ...env },
        });
        let killed = false;
        const poll =
            cpuLimitMs === undefined || child.pid === undefined
                ? undefined
                : setInterval(() => {
                      execFile(
                          "ps",
                          ["-o", "time=", "-p", String(child.pid)],
                          (err, out) => {
                              const used = err ? null : psCpuTimeMs(out);
                              if (
                                  used !== null &&
                                  used >= cpuLimitMs &&
                                  !killed
                              ) {
                                  killed = true;
                                  child.kill("SIGKILL");
                              }
                          }
                      );
                  }, CPU_POLL_MS);
        const chunks: Buffer[] = [];
        child.stdout.on("data", (c: Buffer) => chunks.push(c));
        child.stderr.on("data", (c: Buffer) => chunks.push(c));
        child.on("close", (code) => {
            if (poll) clearInterval(poll);
            writeFileSync(logPath, Buffer.concat(chunks));
            done(killed ? TIMED_OUT : (code ?? 1));
        });
    });
}

async function pool(
    jobs: readonly (() => Promise<void>)[],
    concurrency: number
): Promise<void> {
    let next = 0;
    const worker = async () => {
        while (next < jobs.length) await jobs[next++]();
    };
    await Promise.all(
        Array.from({ length: Math.max(1, concurrency) }, () => worker())
    );
}

function runEngine(
    root: string,
    env: Record<string, string>,
    logPath: string
): Promise<number> {
    return runProcess(
        root,
        [
            "bunx",
            "vitest",
            "run",
            "--config",
            "vitest.blade.config.ts",
            ENGINE_SPEC,
        ],
        env,
        logPath
    );
}

function sampleFiles(run: string): string[] {
    const dir = join(run, "sample");
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
        .filter((f) => /^game-\d+\.jsonl$/.test(f))
        .sort()
        .map((f) => join(dir, f));
}

type PositionLine = { position: SampledRow["position"] };

type GameLine = {
    game: {
        gameId: string;
        side: string;
        decided: boolean;
        reason: string;
        positions: number;
        /** Every decision by move kind (issue #12173); absent on a game
         *  written before the census, or killed at its time limit. */
        byKind?: Record<string, SyntheticKindTally>;
        /** What ended an error game (issue #13552); absent before it. */
        error?: string;
    };
};

/** `--kind`'s kinds, refused unless each is a move kind. */
function assertMoveKinds(kinds: readonly string[]): void {
    const unknown = kinds.filter((k) => !(k in CLASS_OF_MOVE_KIND));
    if (unknown.length > 0) {
        throw new Error(
            `--kind: ${unknown.join(", ")} is not a move kind (one of ${Object.keys(CLASS_OF_MOVE_KIND).sort().join(", ")})`
        );
    }
}

/** The index after every game file in `dir` (planned or written). */
function nextGameIndex(dir: string): number {
    let max = -1;
    for (const f of readdirSync(dir)) {
        const m = /^game-(\d+)\.json$/.exec(f);
        if (m) max = Math.max(max, Number(m[1]));
    }
    return max + 1;
}

/** The file `plan --kind` writes: the hole round's move kinds. */
const HOLE_KINDS_FILE = "hole-kinds.json";

/** The file an opening-hand round's plan writes (issue #12023): per position,
 *  the Deck Primer it reads — `verdicts:judge --guidance-map`'s format. */
const GUIDANCE_MAP_FILE = "guidance-map.json";

/** The move kinds a hole round's plan aimed at; empty for a class round. */
function readHoleKinds(run: string): string[] {
    const path = join(run, HOLE_KINDS_FILE);
    if (!existsSync(path)) return [];
    return (JSON.parse(readFileSync(path, "utf8")) as { kinds: string[] })
        .kinds;
}

function readSample(run: string): {
    games: GameLine["game"][];
    rows: PositionLine[];
} {
    const games: GameLine["game"][] = [];
    const rows: PositionLine[] = [];
    for (const f of sampleFiles(run)) {
        for (const line of readJsonLines<GameLine | PositionLine>(f)) {
            if ("game" in line) games.push(line.game);
            else rows.push(line);
        }
    }
    return { games, rows };
}

/** The run's guidance map, every text it names checked `status: approved`
 *  first: a Synthetic Verdict reads only approved texts (ADR 0187). */
function readApprovedGuidanceMap(path: string) {
    const files = new Set(
        Object.values(
            JSON.parse(readFileSync(path, "utf8")) as Record<string, string>
        ).map((rel) => resolve(dirname(path), rel))
    );
    for (const file of files) {
        const { header } = parseGuidanceFile(readFileSync(file, "utf8"));
        if (header.status !== "approved") {
            throw new Error(
                `${file} is not approved (status: ${header.status ?? "none"}): a Synthetic Verdict reads only approved texts`
            );
        }
    }
    return readGuidanceMap(path);
}

/** A vertical round stops extending its games after this many batches, so
 *  a deck whose games never end cannot loop the sample forever. */
const MAX_FOCUS_BATCHES = 10;

/** The `--focus` deck of a vertical round (issue #12192), or null for a
 *  round over every pair. A deck left out of the population is refused by
 *  name: its games cannot be played. */
function focusDeck(
    decks: readonly SeatedDeck[],
    left: readonly string[],
    id: string | undefined
): SeatedDeck | null {
    if (id === undefined) return null;
    const deck = decks.find((d) => d.id === id);
    if (deck) return deck;
    // `left` rows read "<id> (not fully playable)" or "<id>: <names>".
    const out = left.find(
        (l) => l.startsWith(`${id} `) || l.startsWith(`${id}:`)
    );
    throw new Error(
        out
            ? `--focus ${id} is left out of the population: ${out}`
            : `--focus ${id} is not a deck of the population (one of ${decks
                  .map((d) => d.id)
                  .sort()
                  .join(", ")})`
    );
}

/** The positions `deckId` decides in the sample. */
function focusPositions(
    rows: readonly { position: { deck: string } }[],
    deckId: string
): number {
    return rows.filter((r) => r.position.deck === deckId).length;
}

/** `plan --deck`: an opening-hand round (issue #12023). Deals the hands,
 *  writes them as the selection, the Deck Primer as the guidance map, and the
 *  mulligan kinds as the round's hole kinds (`lower` admits by them); prints
 *  the count and the estimate. Never calls the model. With no `--primer`
 *  (issue #13542) the round has no guidance map — the hands read the
 *  `mulligan` Guideline alone, through `judge --guidance` — and `--deck` may
 *  name several decks, or `all`. */
function planOpeningHands(
    root: string,
    run: string,
    args: ReturnType<typeof parsePlaybookSyntheticArgs>
): void {
    const dealt = openingHandDecks(
        syntheticPopulation(root).decks,
        args.deck as string
    );
    const primer = args.primer === undefined ? undefined : resolve(args.primer);
    if (primer !== undefined && !existsSync(primer))
        throw new Error(`--primer ${primer}: no such file`);
    const round = planMulliganRounds(dealt, {
        hands: args.hands,
        handSizes: args.handSizes,
        seed: args.seed,
    });
    writeFileSync(
        join(run, "selection.jsonl"),
        round.positions
            .map((position) => JSON.stringify({ position }))
            .join("\n") + "\n"
    );
    // A round with no Primer leaves no map behind: an earlier round's would
    // hand these hands another deck's text.
    const guidanceMapFile = join(run, GUIDANCE_MAP_FILE);
    if (primer !== undefined) {
        writeFileSync(
            guidanceMapFile,
            JSON.stringify(
                mulliganGuidanceMap(round.positions, primer),
                null,
                2
            ) + "\n"
        );
    } else if (existsSync(guidanceMapFile)) {
        rmSync(guidanceMapFile);
    }
    writeFileSync(
        join(run, HOLE_KINDS_FILE),
        JSON.stringify({ kinds: [...MULLIGAN_ROUND_KINDS] }, null, 2) + "\n"
    );
    const [first] = dealt;
    const asked = args.hands * dealt.length;
    const lines = [
        dealt.length === 1
            ? `playbook:synthetic plan — opening hands of ${first.id} (${first.pool}, plan ${first.plan}), seed ${args.seed}; ${primer === undefined ? "no Deck Primer: the mulligan Guideline alone" : `Deck Primer ${primer}`}`
            : `playbook:synthetic plan — opening hands of ${dealt.length} decks, seed ${args.seed}; no Deck Primer: the mulligan Guideline alone`,
        `  admitted by kind: ${MULLIGAN_ROUND_KINDS.join(", ")} (ADR 0187 Amendment IV)`,
        "",
        "  hand size  side      positions",
        ...round.windows.map(
            (w) =>
                `  ${String(w.handSize).padStart(9)}  ${(w.onThePlay ? "play" : "draw").padEnd(8)}  ${String(w.dealt).padStart(9)}${w.dealt < asked ? `  (of ${asked} asked: ${dealt.length === 1 ? "the deck deals" : "a deck dealt"} no more distinct hands)` : ""}`
        ),
        ...(dealt.length === 1
            ? []
            : [
                  "",
                  `  positions per deck: ${Math.min(...round.perDeck.map((d) => d.positions))} to ${Math.max(...round.perDeck.map((d) => d.positions))}`,
              ]),
        "",
        `  ${round.positions.length} positions; ${round.examSkipped} deals on the exam side skipped`,
        `  usage: ~$${estimateSpendUsd(round.positions.length).toFixed(2)} list-price equivalent (one answer per position; through the claude CLI it draws on the subscription, it is not billed)`,
    ];
    writeFileSync(join(run, "plan.txt"), lines.join("\n") + "\n");
    console.log(lines.join("\n"));
}

/** The paired games' directory (issue #12396). */
const PAIRED_DIR = "paired";

/** What the `with` arm of the run reads: one reading per run. */
const PAIRED_INPUTS_FILE = "paired-inputs.json";

/** Every line `paired` wrote: the games of both arms, and the with arm's
 *  moved positions. */
function readPaired(run: string): {
    lines: PairedLine[];
    positions: SampledRow["position"][];
} {
    const dir = join(run, PAIRED_DIR);
    const lines: PairedLine[] = [];
    const positions: SampledRow["position"][] = [];
    if (!existsSync(dir)) return { lines, positions };
    for (const f of readdirSync(dir)
        .filter((f) => /^game-\d+\.(with|without)\.jsonl$/.test(f))
        .sort()) {
        for (const line of readJsonLines<
            { paired: PairedLine } | { position: SampledRow["position"] }
        >(join(dir, f))) {
            if ("paired" in line) lines.push(line.paired);
            else positions.push(line.position);
        }
    }
    return { lines, positions };
}

/** `paired` (issue #12396): the focus deck's games against its whole pool,
 *  each played twice on its seed — without the Playbook and with it — one
 *  process per game and arm. The with arm's moved decisions become the
 *  run's selection, mapped to the Deck Primer, for `render` and `judge`. */
async function runPaired(
    root: string,
    run: string,
    args: ReturnType<typeof parsePlaybookSyntheticArgs>
): Promise<void> {
    const store = resolve(args.store as string);
    const policy = args.policy === undefined ? undefined : resolve(args.policy);
    const calibration =
        policy === undefined
            ? resolve(
                  args.calibration ??
                      store.replace(/\.jsonl$/, ".calibration.json")
              )
            : undefined;
    const primer = args.primer === undefined ? undefined : resolve(args.primer);
    for (const [flag, file] of [
        ["--store", store],
        ["--calibration", calibration],
        ["--policy", policy],
        ["--primer", primer],
    ]) {
        if (file !== undefined && !existsSync(file))
            throw new Error(`${flag} ${file}: no such file`);
    }
    const { decks, left } = syntheticPopulation(root);
    const plan = {
        games: args.games,
        seed: args.seed,
        iterations: args.iterations,
    };
    const field = args.focus === FIELD_FOCUS;
    const focus = field
        ? null
        : (focusDeck(decks, left, args.focus) as SeatedDeck);
    const games = focus
        ? planFocusedGames(focus, decks, plan).map((game) => ({
              focus: focus.id,
              game,
          }))
        : planFieldGames(decks, plan);
    const dir = join(run, PAIRED_DIR);
    mkdirSync(dir, { recursive: true });
    // A finished game is kept by a re-run, so the run holds one reading: the
    // same store under another Policy is another run.
    const inputs = JSON.stringify({
        focus: args.focus,
        store,
        policy,
        calibration,
        // Left out of the text when unset, as in runs before the flag.
        classes: args.classes,
    });
    const inputsFile = join(run, PAIRED_INPUTS_FILE);
    if (existsSync(inputsFile) && readFileSync(inputsFile, "utf8") !== inputs) {
        throw new Error(
            `${inputsFile} names another reading's inputs — use a fresh --run for another focus, store or Policy`
        );
    }
    writeFileSync(inputsFile, inputs);
    const workers = Math.max(1, Math.min(args.workers, games.length * 2));
    console.log(
        `playbook:synthetic paired — ${focus ? `${focus.id} against its ${focus.pool} pool` : `${decks.length} decks taking the focus seat in turn, each against its pool`}, mirror included: ${games.length} games × 2 arms at ${args.iterations} iterations, seed ${args.seed}, ${workers} workers, ${args.gameTimeout} CPU seconds a game; store ${store}${policy ? `, Policy ${policy}` : ""}${args.classes ? `, proposals only in ${args.classes}` : ""} → ${run}`
    );
    let failed = 0;
    let finished = 0;
    const jobs = games.flatMap(({ focus: focusId, game }, k) =>
        (["without", "with"] as const).map((arm) => async () => {
            const stem = join(dir, `game-${String(k).padStart(5, "0")}.${arm}`);
            const out = `${stem}.jsonl`;
            const text = JSON.stringify([game]);
            if (existsSync(out) && statSync(out).size > 0) {
                if (readFileSync(`${stem}.json`, "utf8") !== text) {
                    throw new Error(
                        `${stem}.json is another plan's game — use a fresh --run for a different seed, budget or population`
                    );
                }
                return;
            }
            writeFileSync(`${stem}.json`, text);
            const gameId = syntheticGameIdOf(game);
            const side = playbookSideOfGame(gameId);
            if (side === "exam") {
                // Never played: the worker would only say so.
                writeFileSync(
                    out,
                    JSON.stringify({
                        paired: {
                            gameId,
                            arm,
                            side,
                            reason: "exam-side",
                            focus: focusId,
                            decisions: [],
                        },
                    }) + "\n"
                );
                return;
            }
            const code = await runProcess(
                root,
                ["bun", WORKER, `${stem}.json`, out],
                {
                    PLAYBOOK_PAIRED_ARM: arm,
                    PLAYBOOK_PAIRED_FOCUS: focusId,
                    PLAYBOOK_PAIRED_STORE: store,
                    ...(policy ? { PLAYBOOK_PAIRED_POLICY: policy } : {}),
                    ...(args.classes
                        ? { PLAYBOOK_PAIRED_CLASSES: args.classes }
                        : {}),
                    ...(calibration
                        ? { PLAYBOOK_PAIRED_CALIBRATION: calibration }
                        : {}),
                },
                `${stem}.log`,
                args.gameTimeout * 1000
            );
            if (code === TIMED_OUT) {
                writeFileSync(
                    out,
                    JSON.stringify({
                        paired: { gameId, arm, side, reason: "timeout" },
                    }) + "\n"
                );
            } else if (code !== 0) {
                failed++;
                rmSync(out, { force: true });
            }
            if (++finished % 10 === 0) {
                console.log(`  ${finished} game-arms played`);
            }
        })
    );
    await pool(jobs, workers);
    const { lines, positions } = readPaired(run);
    writeFileSync(
        join(run, "selection.jsonl"),
        positions.map((position) => JSON.stringify({ position })).join("\n") +
            (positions.length > 0 ? "\n" : "")
    );
    // A field round has no one deck's Primer: no map, and the judge reads the
    // Guidelines and the Archetype Primers.
    if (primer !== undefined) {
        writeFileSync(
            join(run, GUIDANCE_MAP_FILE),
            JSON.stringify(mulliganGuidanceMap(positions, primer), null, 2) +
                "\n"
        );
    }
    const moved = movedDecisions(lines).length;
    console.log(
        `  ${lines.length} game-arms written (${lines.filter((l) => isTimeout(l)).length} timed out, ${lines.filter((l) => l.side === "exam").length} exam-side); ${moved} moved decisions, ${positions.length} lowered → ${join(run, "selection.jsonl")}`
    );
    if (failed > 0) {
        throw new Error(
            `${failed} game process(es) failed — logs ${join(dir, "*.log")}; re-run to retry them`
        );
    }
}

/** `paired-report` (issue #12396): the aggregates, read with the model's
 *  answers and, once ruled, the owner's; and the owner's reading file. */
function pairedReport(
    run: string,
    args: ReturnType<typeof parsePlaybookSyntheticArgs>
): void {
    const runs = [run, ...args.also.map((r) => resolve(r))];
    const lines = runs.flatMap((r) => {
        const read = readPaired(r).lines;
        if (read.length === 0) throw new Error(`${r}: no paired games`);
        return read;
    });
    // Runs are pooled over fits and seeds, never over what the arm read: two
    // class lists or two stores are two measurements.
    const read = runs.map((r) => {
        const file = join(r, PAIRED_INPUTS_FILE);
        if (!existsSync(file)) return "";
        const { store, classes } = JSON.parse(readFileSync(file, "utf8")) as {
            store?: string;
            classes?: string;
        };
        return `store ${store ?? "-"}, classes ${classes ?? "all"}`;
    });
    if (new Set(read).size > 1) {
        throw new Error(
            `--also: the runs did not read the same inputs — ${[...new Set(read)].join(" / ")}`
        );
    }
    // A game is known by its id: the same one in two runs would be paired
    // across Policies and counted once.
    const arms = lines.map((l) => `${l.gameId} ${l.arm}`);
    if (new Set(arms).size !== arms.length) {
        throw new Error(
            "--also: two runs hold the same game — give each run its own --seed"
        );
    }
    const moved = movedDecisions(lines);
    const answers = new Map(
        runs
            .map((r) => join(r, "judged.jsonl"))
            .filter((f) => existsSync(f))
            .flatMap((f) => readJsonLines<JudgedRow>(f))
            .filter((r) => !r.error)
            .map((r) => [r.position.positionId, r.answer.verdictIndexes])
    );
    const ruledFile = join(run, "owner-sample.ruled.md");
    const rulings = existsSync(ruledFile)
        ? parseReviewFile(readFileSync(ruledFile, "utf8")).rulings
        : new Map();
    const judged: JudgedMoved[] = moved
        .filter(
            (d) =>
                d.playbook?.positionId !== undefined &&
                d.playbook.playbookPickIndex !== undefined &&
                d.playbook.ownPickIndex !== undefined
        )
        .map((d) => {
            const pb = d.playbook!;
            const id = pb.positionId as string;
            const answer = answers.get(id);
            const ruling = rulings.get(id);
            return {
                positionId: id,
                decisionClass: d.decisionClass,
                playbookPickIndex: pb.playbookPickIndex as number,
                ownPickIndex: pb.ownPickIndex as number,
                ...(answer
                    ? {
                          model: modelCall(
                              answer,
                              pb.playbookPickIndex as number,
                              pb.ownPickIndex as number
                          ),
                      }
                    : {}),
                ...(ruling
                    ? { owner: ownerCall(ruling, pb.ownPickIndex as number) }
                    : {}),
            };
        });
    const report = formatPairedReport({ lines, judged });
    writeFileSync(
        join(run, args.also.length > 0 ? "report-pooled.md" : "report.md"),
        report + "\n"
    );
    console.log(report);
    if (args.also.length > 0) return;
    const renderedFile = join(run, "rendered.jsonl");
    if (!existsSync(renderedFile)) {
        console.log(
            "\nno rendered.jsonl: render the selection for the owner's file"
        );
        return;
    }
    const byId = new Map(moved.map((d) => [d.playbook?.positionId, d]));
    const rows = readJsonLines<SampledRow>(renderedFile).flatMap((r) => {
        const d = byId.get(r.position.positionId);
        return d?.playbook?.playbookPickIndex === undefined
            ? []
            : [
                  {
                      ...r,
                      playbookPickIndex: d.playbook.playbookPickIndex,
                      distance: d.playbook.distance,
                      pull: d.playbook.pull,
                      notCaptured: d.playbook.notCaptured,
                  },
              ];
    });
    const samplePath = join(run, "owner-sample.md");
    writeFileSync(samplePath, pairedOwnerSample(rows, args.sample, args.seed));
    console.log(`\nowner's sample (private, never committed): ${samplePath}`);
}

/** `bottoming` (issue #13676): the bottoming rule's agreement with a judged
 *  opening-hand round's Verdicts at three points — the rule the round
 *  recorded (`botPickIndex`), today's rule reading lands only, and today's
 *  rule reading colours and costs too — each with the split of the rest.
 *  Prints aggregates only. */
function bottomingReport(root: string, run: string): void {
    const judged = readJsonLines<JudgedRow>(join(run, "judged.jsonl"));
    const { decks } = syntheticPopulation(root);
    const cardOf = mulliganCardReaderOf(decks.flatMap((d) => d.cards));
    const isLand = (name: string) => cardOf(name).isLand;
    const points: [
        string,
        (spot: MulliganSpot, p: SyntheticPosition) => number,
    ][] = [
        [
            "recorded (the rule the round was planned with)",
            (_s, p) => p.botPickIndex,
        ],
        [
            "land count alone",
            (spot) => presentRulePickIndex(spot, colourBlindReader(cardOf)),
        ],
        [
            "land count + colour ordering",
            (spot) => presentRulePickIndex(spot, cardOf),
        ],
    ];
    for (const [label, pick] of points) {
        const r = bottomingReading(judged, pick, isLand);
        const pct =
            r.positions > 0
                ? ((100 * r.agree) / r.positions).toFixed(1)
                : "0.0";
        console.log(`${label}: ${r.agree} of ${r.positions} (${pct}%)`);
        for (const kind of BOTTOMING_DISAGREEMENTS) {
            console.log(`  ${kind}: ${r.split[kind]}`);
        }
    }
}

const REJUDGE_PLAN_FILE = "rejudge-plan.json";

/** Every `.md` file under `dir`, paths relative to it. */
function markdownFiles(
    dir: string,
    rel = ""
): { path: string; text: string }[] {
    const out: { path: string; text: string }[] = [];
    for (const name of readdirSync(join(dir, rel))) {
        const path = rel ? `${rel}/${name}` : name;
        if (statSync(join(dir, path)).isDirectory()) {
            out.push(...markdownFiles(dir, path));
        } else if (name.endsWith(".md")) {
            out.push({ path, text: readFileSync(join(dir, path), "utf8") });
        }
    }
    return out;
}

function writeJsonLines(path: string, rows: readonly unknown[]): void {
    writeFileSync(path, rows.map((r) => JSON.stringify(r) + "\n").join(""));
}

/** `rejudge-plan`: the slice, its renderings and texts found, and what it
 *  would cost — before any question (issue #13799). */
function rejudgePlan(run: string, args: RejudgeArgs): void {
    const store = args.store.map((f) => resolve(f));
    const entries = playbookEntriesOfFiles(
        store.map((name) => ({ name, text: readFileSync(name, "utf8") }))
    ) as RejudgeStoreEntry[];
    const suspects = args.suspects
        ? suspectEntryIdsOf(
              readFileSync(resolve(args.suspects), "utf8"),
              args.suspects,
              args.minConfidence
          )
        : undefined;
    const slice = selectRejudgeSlice(entries, {
        ...(suspects ? { suspects } : {}),
        ...(args.sources ? { sources: args.sources } : {}),
        ...(args.textsRead ? { textsRead: args.textsRead } : {}),
        ...(args.classes ? { classes: args.classes } : {}),
        ...(args.decks ? { decks: args.decks } : {}),
    });
    const rendered = args.from.flatMap((dir) => {
        const file = join(resolve(dir), "rendered.jsonl");
        if (!existsSync(file))
            throw new Error(`no rendered positions at ${file}`);
        return readJsonLines<SampledRow>(file);
    });
    const guidance = guidanceIndexOf(
        markdownFiles(resolve(args.guidance as string))
    );
    const { items, missing } = planRejudge(
        slice,
        rendered,
        guidance,
        JUDGE_PROMPT_VERSION
    );
    writeFileSync(
        join(run, REJUDGE_PLAN_FILE),
        JSON.stringify({ store, items, missing })
    );
    console.log(formatRejudgePlan(items, missing));
    console.log(`\nthe slice (private): ${join(run, REJUDGE_PLAN_FILE)}`);
}

/** `rejudge`: three passes per position, the settling, the new answers
 *  lowered, then the settled store file, the Unsettled set, the old answers
 *  beside the new, the report and the owner's sample (issue #13799). */
async function rejudge(
    root: string,
    run: string,
    args: RejudgeArgs,
    admitted: readonly string[]
): Promise<void> {
    const planFile = join(run, REJUDGE_PLAN_FILE);
    if (!existsSync(planFile)) {
        throw new Error(`no slice at ${planFile}: run rejudge-plan first`);
    }
    const plan = JSON.parse(readFileSync(planFile, "utf8")) as {
        store: string[];
        items: RejudgeItem[];
        missing: RejudgeMissing[];
    };
    const partial = join(run, "rejudge.partial.jsonl");
    const kept = existsSync(partial)
        ? readJsonLines<RejudgeAnswer>(partial).filter((a) => !a.judged.error)
        : [];
    writeJsonLines(partial, kept);
    if (kept.length > 0)
        console.log(`  ${kept.length} answers kept from an earlier run`);
    const answers = await rejudgeItems(plan.items, claudeCliModel, {
        concurrency: args.concurrency,
        kept,
        onAnswer: (a, done, total) => {
            appendFileSync(partial, JSON.stringify(a) + "\n");
            if (done % 25 === 0 || done === total || a.judged.error) {
                console.log(
                    `  ${done}/${total}${a.judged.error ? ` — ${a.positionId}: ${a.judged.error.slice(0, 120)}` : ""}`
                );
            }
        },
    });
    const settlements = settleRejudge(plan.items, answers);
    const lowered = new Map<string, PlaybookEntry | { refused: string }>();
    const rows = overwriteRows(settlements);
    if (rows.length > 0) {
        const judged = join(run, "rejudge-overwrite.judged.jsonl");
        const out = join(run, "rejudge-overwrite.entries.jsonl");
        const summaryPath = join(run, "rejudge-overwrite.summary.json");
        writeJsonLines(judged, rows);
        const versionPath = join(root, CATALOGUE_VERSION_FILE);
        const version = existsSync(versionPath)
            ? ((
                  JSON.parse(readFileSync(versionPath, "utf8")) as {
                      hash?: string;
                  }
              ).hash ?? "unknown")
            : "unknown";
        const holeKinds = [
            ...new Set(
                plan.items.flatMap((i) => (i.holeKind ? [i.holeKind] : []))
            ),
        ];
        const code = await runEngine(
            root,
            {
                PLAYBOOK_SYNTH_PHASE: "lower",
                PLAYBOOK_SYNTH_JUDGED: judged,
                PLAYBOOK_SYNTH_OUT: out,
                PLAYBOOK_SYNTH_SUMMARY: summaryPath,
                PLAYBOOK_SYNTH_ADMITTED: admitted.join(","),
                PLAYBOOK_SYNTH_HOLE_KINDS: holeKinds.join(","),
                PLAYBOOK_CATALOGUE_VERSION: version,
            },
            join(run, "rejudge-lower.log")
        );
        if (code !== 0) {
            throw new Error(
                `the engine half failed — log ${join(run, "rejudge-lower.log")}`
            );
        }
        for (const e of playbookEntriesOfFiles([
            { name: out, text: readFileSync(out, "utf8") },
        ])) {
            lowered.set(playbookPositionIdOf(e), e);
        }
        const summary = JSON.parse(
            readFileSync(summaryPath, "utf8")
        ) as LowerSummary;
        for (const r of summary.refusals) {
            lowered.set(r.positionId, { refused: r.refused });
        }
    }
    const store = playbookEntriesOfFiles(
        plan.store.map((name) => ({ name, text: readFileSync(name, "utf8") }))
    ) as RejudgeStoreEntry[];
    const settled = settledStore(store, settlements, lowered);
    writeJsonLines(join(run, "entries.jsonl"), settled.entries);
    writeJsonLines(join(run, "unsettled.jsonl"), settled.unsettled);
    writeJsonLines(join(run, "rejudged.jsonl"), settled.history);
    const report = formatRejudgeReport(settled.settlements, plan.missing);
    writeFileSync(join(run, "rejudge-report.txt"), report + "\n");
    console.log(report);
    const samplePath = join(run, "unsettled-sample.md");
    writeFileSync(
        samplePath,
        unsettledOwnerSample(settled.settlements, args.sample, args.seed)
    );
    console.log(
        "\nthe settled store file replaces the --store files in playbook:export --store; load the export's file with playbook-service load --replace — a plain load keeps every old entry beside the new"
    );
    console.log(
        `settled store (private): ${join(run, "entries.jsonl")} — ${settled.entries.length} entries; Unsettled set: ${join(run, "unsettled.jsonl")} — ${settled.unsettled.length}; owner's sample: ${samplePath}`
    );
}

async function main(): Promise<void> {
    const root = process.cwd();
    if (isRejudgeCommand(process.argv[2])) {
        const args = parseRejudgeArgs(process.argv.slice(2));
        const run = resolve(args.run);
        if (isInsideCheckout(root, run)) {
            throw new Error(
                `${run} is inside the checkout: positions, answers and entries are the Playbook, never published with the code (ADR 0187)`
            );
        }
        mkdirSync(run, { recursive: true });
        if (args.command === "rejudge-plan") rejudgePlan(run, args);
        else await rejudge(root, run, args, admittedClasses(ADMISSION_READING));
        return;
    }
    const args = parsePlaybookSyntheticArgs(process.argv.slice(2));
    const run = resolve(args.run);
    if (isInsideCheckout(root, run)) {
        throw new Error(
            `${run} is inside the checkout: positions, answers and entries are the Playbook, never published with the code (ADR 0187)`
        );
    }
    mkdirSync(run, { recursive: true });
    const admitted = admittedClasses(ADMISSION_READING);

    if (args.command === "paired") {
        await runPaired(root, run, args);
        return;
    }
    if (args.command === "paired-report") {
        pairedReport(run, args);
        return;
    }
    if (args.command === "bottoming") {
        bottomingReport(root, run);
        return;
    }

    if (args.command === "sample") {
        assertMoveKinds(args.kinds);
        const { decks, left } = syntheticPopulation(root);
        const focus = focusDeck(decks, left, args.focus);
        const planFor = (games: number) =>
            focus
                ? planFocusedGames(focus, decks, {
                      games,
                      seed: args.seed,
                      iterations: args.iterations,
                  })
                : planGames(decks, {
                      games,
                      seed: args.seed,
                      iterations: args.iterations,
                  });
        const games = planFor(args.games);
        writeFileSync(
            join(run, "population.json"),
            JSON.stringify(
                {
                    decks: decks.map((d) => ({
                        id: d.id,
                        pool: d.pool,
                        plan: d.plan,
                        cards: d.cards.length,
                    })),
                    left,
                },
                null,
                2
            )
        );
        const workers = Math.max(1, Math.min(args.workers, games.length));
        console.log(
            `playbook:synthetic sample — ${decks.length} decks (${left.length} left out)${focus ? `, vertical round: ${focus.id} against its ${focus.pool} pool, mirror included` : ""}, ${games.length} games at ${args.iterations} iterations, ${workers} workers, ${args.gameTimeout} CPU seconds a game → ${run}`
        );
        // One process per game, so a game that never ends (issue #3590's
        // optional loops) is killed at its CPU-time limit and recorded as
        // undecided — its positions never count. A game already written is
        // not played again: a run that died resumes.
        const dir = join(run, "sample");
        mkdirSync(dir, { recursive: true });
        let failed = 0;
        const play = async (
            planned: readonly PlannedGame[],
            firstIndex: number,
            samePlan: boolean
        ) => {
            let finished = 0;
            const jobs = planned.map((game, k) => async () => {
                const stem = join(
                    dir,
                    `game-${String(firstIndex + k).padStart(5, "0")}`
                );
                const out = `${stem}.jsonl`;
                const text = JSON.stringify([game]);
                if (existsSync(out) && statSync(out).size > 0) {
                    // Resume only the same plan: a run directory holds one.
                    if (
                        samePlan &&
                        readFileSync(`${stem}.json`, "utf8") !== text
                    ) {
                        throw new Error(
                            `${stem}.json is another plan's game — use a fresh --run for a different seed, budget or population`
                        );
                    }
                    return;
                }
                writeFileSync(`${stem}.json`, text);
                const code = await runProcess(
                    root,
                    ["bun", WORKER, `${stem}.json`, out],
                    {},
                    `${stem}.log`,
                    args.gameTimeout * 1000
                );
                if (code === TIMED_OUT) {
                    writeFileSync(
                        out,
                        JSON.stringify({
                            game: {
                                gameId: syntheticGameIdOf(game),
                                side: playbookSideOfGame(
                                    syntheticGameIdOf(game)
                                ),
                                decided: false,
                                reason: "timeout",
                                positions: 0,
                            },
                        }) + "\n"
                    );
                } else if (code !== 0) {
                    failed++;
                    rmSync(out, { force: true });
                }
                if (++finished % 10 === 0 || finished === planned.length) {
                    console.log(`  ${finished}/${planned.length} games`);
                }
            });
            await pool(
                jobs,
                Math.max(1, Math.min(args.workers, planned.length))
            );
        };
        await play(games, 0, true);
        // A vertical round extends its own games, `--games` at a time, until
        // the focus deck has decided `--target-positions` positions: the same
        // pairings again with fresh seeds (the plan for more games is a prefix
        // extension, so every game already written is skipped).
        for (
            let asked = games.length, batch = 1;
            focus !== null &&
            args.targetPositions > 0 &&
            batch < MAX_FOCUS_BATCHES;
            batch++
        ) {
            const have = focusPositions(readSample(run).rows, focus.id);
            console.log(
                `  ${focus.id}: ${have} of ${args.targetPositions} positions after ${asked} games`
            );
            if (have >= args.targetPositions) break;
            asked += args.games;
            await play(planFor(asked), 0, true);
        }
        // Top-up: every deck brought to `--top-up` decided games, in rounds —
        // a round's outcomes decide the next, and a deck whose games never
        // end gives up after `--top-up-rounds`. Top-up games are numbered
        // after every game file already written, so none is ever replanned.
        for (
            let round = 1;
            args.topUp > 0 && round <= args.topUpRounds;
            round++
        ) {
            const { games: written } = readSample(run);
            const played = written.filter((g) => g.side !== "exam");
            const decided = decidedByDeck(written);
            const extra = planTopUp(decks, decided, {
                minDecided: args.topUp,
                decidedRate:
                    played.length > 0
                        ? played.filter((g) => g.decided).length / played.length
                        : 0.5,
                seed: args.seed * 1000 + round,
                iterations: args.iterations,
                takenIds: new Set(written.map((g) => g.gameId)),
            });
            const short = decks.filter(
                (d) => (decided.get(d.id) ?? 0) < args.topUp
            ).length;
            console.log(
                `  top-up round ${round}: ${short} deck(s) under ${args.topUp} decided games — ${extra.length} game(s)`
            );
            if (extra.length === 0) break;
            await play(extra, nextGameIndex(dir), false);
        }
        // Kind rounds (issue #12173): a kind the sample keeps fewer than
        // `--kind-supply` positions of is chased by playing more games of
        // the decks whose games asked it. A kind no game asked has no deck
        // to chase it with: the census says so, and the round leaves it.
        for (
            let round = 1;
            args.kinds.length > 0 && round <= args.topUpRounds;
            round++
        ) {
            const { games: written } = readSample(run);
            const census = kindCensus(written);
            const askers = new Set<string>();
            const short: string[] = [];
            for (const kind of args.kinds) {
                if ((census.get(kind)?.positions ?? 0) >= args.kindSupply) {
                    continue;
                }
                const asking = decksAskingKind(written, kind);
                short.push(`${kind} (${asking.size} deck(s) asked it)`);
                for (const id of asking) askers.add(id);
            }
            const extra = planKindTopUp(decks, askers, {
                perDeck: args.kindGames,
                seed: args.seed * 1000 + 500 + round,
                iterations: args.iterations,
                takenIds: new Set(written.map((g) => g.gameId)),
            });
            console.log(
                `  kind round ${round}: under ${args.kindSupply} kept positions — ${short.join(", ") || "none"} — ${extra.length} game(s)`
            );
            if (extra.length === 0) break;
            await play(extra, nextGameIndex(dir), false);
        }
        const { games: played, rows } = readSample(run);
        if (focus) {
            console.log(
                `  ${focus.id}: ${focusPositions(rows, focus.id)} positions it decides`
            );
        }
        console.log(
            `  ${played.length} games written (${played.filter((g) => g.decided).length} decided, ${played.filter((g) => g.reason === "timeout").length} timed out, ${played.filter((g) => g.side === "exam").length} exam-side skipped), ${rows.length} positions`
        );
        console.log(
            formatUndecidedCensus(played)
                .map((l) => `  ${l}`)
                .join("\n")
        );
        if (args.topUp > 0) {
            const decided = decidedByDeck(played);
            const under = decks
                .filter((d) => (decided.get(d.id) ?? 0) < args.topUp)
                .map((d) => `${d.id} (${decided.get(d.id) ?? 0})`);
            console.log(
                `  decks under ${args.topUp} decided games: ${under.length === 0 ? "none" : under.join(", ")}`
            );
        }
        const census = formatKindCensus(played, args.kinds);
        writeFileSync(join(run, "sample-kinds.txt"), census.join("\n") + "\n");
        console.log(census.map((l) => `  ${l}`).join("\n"));
        if (failed > 0) {
            throw new Error(
                `${failed} game process(es) failed — logs ${join(dir, "*.log")}; re-run to retry them`
            );
        }
        return;
    }

    if (args.command === "plan" && args.deck !== undefined) {
        planOpeningHands(root, run, args);
        return;
    }
    if (args.command === "plan") {
        // Checked before the map is deleted: a refused plan leaves the run as it was.
        if (args.focus !== undefined) {
            const primer = resolve(args.primer as string);
            if (!existsSync(primer))
                throw new Error(`--primer ${primer}: no such file`);
        }
        const guidanceMapFile = join(run, GUIDANCE_MAP_FILE);
        if (existsSync(guidanceMapFile)) rmSync(guidanceMapFile);
        const { rows: sampled } = readSample(run);
        // A vertical round keeps only the positions its deck decides.
        const decided =
            args.focus === undefined
                ? sampled
                : sampled.filter((r) => r.position.deck === args.focus);
        if (args.focus !== undefined && decided.length === 0) {
            throw new Error(
                `--focus ${args.focus}: the sample holds no position that deck decides — sample with the same --focus first`
            );
        }
        // A seat that is not playing Magic teaches decisions real games do
        // not ask (issue #13553): its positions are left out unless asked.
        const stalled = args.keepStalled
            ? { kept: decided, leftOut: {} }
            : leaveOutStalled(decided, cardFactsByName());
        const rows = stalled.kept;
        assertMoveKinds(args.kinds);
        const hole = args.kinds.length > 0;
        const weights = hole
            ? holeKindWeights(args.kinds)
            : classWeights(ADMISSION_READING);
        const plan = selectPositions(rows, {
            total: args.total,
            weights,
            perGameCap: args.perGameCap,
            seed: args.seed,
            ...(hole
                ? {
                      stratumOf: (p: SampledRow["position"]) =>
                          holeKindOfPosition(p, args.kinds),
                  }
                : {}),
        });
        writeFileSync(
            join(run, "selection.jsonl"),
            plan.selected.map((r) => JSON.stringify(r)).join("\n") + "\n"
        );
        // A vertical round's positions read the deck's own Deck Primer, through
        // the run's guidance map (as an opening-hand round's hands do).
        if (args.focus !== undefined) {
            writeFileSync(
                guidanceMapFile,
                JSON.stringify(
                    mulliganGuidanceMap(
                        plan.selected.map((r) => r.position),
                        resolve(args.primer as string)
                    ),
                    null,
                    2
                ) + "\n"
            );
        }
        // `lower` admits a hole round's answers by kind: the plan says which.
        const holeFile = join(run, HOLE_KINDS_FILE);
        if (hole) {
            writeFileSync(
                holeFile,
                JSON.stringify({ kinds: args.kinds }, null, 2) + "\n"
            );
        } else if (existsSync(holeFile)) {
            rmSync(holeFile);
        }
        const lines = [
            ...(args.focus !== undefined
                ? [
                      `playbook:synthetic plan — vertical round: ${args.focus}'s positions only (${decided.length} of ${sampled.length} sampled); Deck Primer ${resolve(args.primer as string)}`,
                  ]
                : []),
            hole
                ? `playbook:synthetic plan — hole round at ${args.kinds.join(", ")} (ADR 0187 Amendment IV: admitted by kind, outside the Judge gate's classes)`
                : `playbook:synthetic plan — admitted ${admitted.join(", ")} (reading: ${ADMISSION_READING.source})`,
            `  ${decided.length} positions sampled; ${plan.selected.length} chosen of ${args.total} asked`,
            args.keepStalled
                ? "  stalled seats kept (--keep-stalled)"
                : formatStalledCounts(stalled.leftOut, decided.length),
            "",
            `  ${(hole ? "kind" : "class").padEnd(20)} weight  planned  supply   per plan`,
        ];
        for (const cls of Object.keys(plan.byClass).sort()) {
            const planned = Object.values(plan.byClass[cls]).reduce(
                (s, n) => s + n,
                0
            );
            const supply = Object.values(plan.supply[cls]).reduce(
                (s, n) => s + n,
                0
            );
            const perPlan = Object.entries(plan.byClass[cls])
                .filter(([, n]) => n > 0)
                .map(([p, n]) => `${p} ${n}`)
                .join(", ");
            lines.push(
                `  ${cls.padEnd(20)} ${weights[cls].toFixed(3)}  ${String(planned).padStart(7)}  ${String(supply).padStart(6)}   ${perPlan}`
            );
        }
        lines.push(
            "",
            `  usage: ~$${estimateSpendUsd(plan.selected.length).toFixed(2)} list-price equivalent (one answer per position; through the claude CLI it draws on the subscription, it is not billed)`
        );
        writeFileSync(join(run, "plan.txt"), lines.join("\n") + "\n");
        console.log(lines.join("\n"));
        return;
    }

    if (args.command === "render") {
        const out = join(run, "rendered.jsonl");
        const code = await runEngine(
            root,
            {
                PLAYBOOK_SYNTH_PHASE: "render",
                PLAYBOOK_SYNTH_SELECTION: join(run, "selection.jsonl"),
                PLAYBOOK_SYNTH_OUT: out,
            },
            join(run, "render.log")
        );
        if (code !== 0) {
            throw new Error(
                `the engine half failed — log ${join(run, "render.log")}`
            );
        }
        const errors = JSON.parse(
            readFileSync(`${out}.errors.json`, "utf8")
        ) as unknown[];
        console.log(
            `playbook:synthetic render — ${readJsonLines<SampledRow>(out).length} rendered, ${errors.length} no longer rebuild → ${out}`
        );
        return;
    }

    if (args.command === "judge") {
        const mapFile = join(run, GUIDANCE_MAP_FILE);
        const guidanceMap = existsSync(mapFile)
            ? readApprovedGuidanceMap(mapFile)
            : undefined;
        if (!args.guidance && !guidanceMap)
            throw new Error("judge needs --guidance <Playbook checkout>");
        const rows = readJsonLines<SampledRow>(join(run, "rendered.jsonl"));
        if (guidanceMap) assertMapCovers(rows, guidanceMap);
        const files: { path: string; text: string }[] = [];
        for (const dir of args.guidance ? ["guidelines", "primers"] : []) {
            const abs = join(args.guidance as string, dir);
            if (!existsSync(abs)) continue;
            for (const f of readdirSync(abs).filter(
                (f) => f.endsWith(".md") && f !== "README.md"
            )) {
                files.push({
                    path: `${dir}/${f}`,
                    text: readFileSync(join(abs, f), "utf8"),
                });
            }
        }
        const guidance = approvedGuidance(files);
        console.log(
            `playbook:synthetic judge — ${rows.length} positions, ${args.model} effort ${args.effort}; Guidelines: ${[...guidance.guidelines.keys()].join(", ") || "none"}; Primers: ${[...guidance.primers.keys()].join(", ") || "none"}${guidanceMap ? `; every position's Primer from the guidance map: ${[...new Set([...guidanceMap.byVerdict.values()].map((t) => t.name))].join(", ")}` : ""}`
        );
        // Answers already paid for are kept: a re-run asks only the rest.
        const partial = join(run, "judged.partial.jsonl");
        const kept = existsSync(partial)
            ? readJsonLines<JudgedRow>(partial).filter((r) => !r.error)
            : [];
        writeFileSync(
            partial,
            kept.map((r) => JSON.stringify(r) + "\n").join("")
        );
        const answered = new Set(kept.map((r) => r.position.positionId));
        const asked = rows.filter((r) => !answered.has(r.position.positionId));
        if (kept.length > 0) {
            console.log(`  ${kept.length} answers kept from an earlier run`);
        }
        const fresh = await judgeRows(asked, claudeCliModel, {
            model: args.model,
            effort: args.effort,
            promptVersion: JUDGE_PROMPT_VERSION,
            guidance,
            ...(guidanceMap ? { guidanceMap } : {}),
            concurrency: args.concurrency,
            onAnswer: (r, done, total) => {
                appendFileSync(partial, JSON.stringify(r) + "\n");
                if (done % 25 === 0 || done === total || r.error) {
                    console.log(
                        `  ${done}/${total}${r.error ? ` — ${r.position.positionId}: ${r.error.slice(0, 120)}` : ""}`
                    );
                }
            },
        });
        const judged = [...kept, ...fresh];
        writeFileSync(
            join(run, "judged.jsonl"),
            judged.map((r) => JSON.stringify(r)).join("\n") + "\n"
        );
        const cost = judged.reduce((s, r) => s + (r.usage?.costUsd ?? 0), 0);
        console.log(`  usage $${cost.toFixed(2)} list-price equivalent`);
        return;
    }

    if (args.command === "lower") {
        const versionPath = join(root, CATALOGUE_VERSION_FILE);
        const version = existsSync(versionPath)
            ? ((
                  JSON.parse(readFileSync(versionPath, "utf8")) as {
                      hash?: string;
                  }
              ).hash ?? "unknown")
            : "unknown";
        const code = await runEngine(
            root,
            {
                PLAYBOOK_SYNTH_PHASE: "lower",
                PLAYBOOK_SYNTH_JUDGED: join(run, "judged.jsonl"),
                PLAYBOOK_SYNTH_OUT: join(run, "entries.jsonl"),
                PLAYBOOK_SYNTH_SUMMARY: join(run, "lower-summary.json"),
                PLAYBOOK_SYNTH_ADMITTED: admitted.join(","),
                PLAYBOOK_SYNTH_HOLE_KINDS: readHoleKinds(run).join(","),
                PLAYBOOK_CATALOGUE_VERSION: version,
            },
            join(run, "lower.log")
        );
        if (code !== 0) {
            throw new Error(
                `the engine half failed — log ${join(run, "lower.log")}`
            );
        }
        const summary = JSON.parse(
            readFileSync(join(run, "lower-summary.json"), "utf8")
        ) as LowerSummary;
        console.log(
            `playbook:synthetic lower — ${summary.entries.length} entries, ${summary.refusals.length} refused → ${join(run, "entries.jsonl")}`
        );
        return;
    }

    // report
    const { games, rows } = readSample(run);
    const selection = readJsonLines<SampledRow>(join(run, "rendered.jsonl"));
    const judged = readJsonLines<JudgedRow>(join(run, "judged.jsonl"));
    const summary = JSON.parse(
        readFileSync(join(run, "lower-summary.json"), "utf8")
    ) as LowerSummary;
    const report = formatSyntheticReport({
        games: {
            written: games.length,
            exam: games.filter((g) => g.side === "exam").length,
            played: games.filter((g) => g.side !== "exam").length,
            decided: games.filter((g) => g.decided).length,
        },
        sampled: rows.length,
        selected: selection.length,
        judged,
        summary,
    });
    writeFileSync(join(run, "report.txt"), report + "\n");
    console.log(report);
    const classOf = new Map(
        summary.entries.map((e) => [e.positionId, e.decisionClass])
    );
    const byId = new Map(judged.map((j) => [j.position.positionId, j]));
    const readable = selection
        .filter((r) => classOf.has(r.position.positionId))
        .map((r) => ({
            ...r,
            judged: byId.get(r.position.positionId) as JudgedRow,
            decisionClass: classOf.get(r.position.positionId) as string,
        }));
    const samplePath = join(run, "owner-sample.md");
    writeFileSync(
        samplePath,
        ownerSample(readable, args.sample, args.seed, readHoleKinds(run))
    );
    console.log(`\nowner's sample (private, never committed): ${samplePath}`);
}

main().catch((error: unknown) => {
    console.error(
        `playbook:synthetic: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
});
