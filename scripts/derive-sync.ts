#!/usr/bin/env bun
/**
 * `bun run derive:sync` — the base writes its own derived whole-file state
 * (ADR 0157 § Option 1b, issue #6247).
 *
 * The lockfile's header hashes (`compilerHash`, `registryHash`, `poolHash`,
 * `botHash`) and the four `data/catalogue/*` files summarise the WHOLE tree,
 * so two PRs that each change any row collide on them textually and the
 * merge queue dequeues one (ADR 0157 § Context). Here the BASE regenerates them
 * after each merge, from `housekeeping`'s throwaway worktree at
 * `origin/<base>`:
 *
 *   0. the BOT REFIT: `catalogue:pack` on the tip, then `bot:refit --derive`
 *      re-fits the eval weights and re-records the search / census pins
 *      (`REFIT_ARTIFACT_PATHS`, derived paths since the PR stopped carrying
 *      them) on THAT catalogue — the refit reads the card pool the registry
 *      imports from `data/catalogue/`, and the one HEAD commits is the
 *      previous tree's after a revert (`runRegeneration`).
 *      Before the sweep, so the drift sweep below plays on the weights the
 *      tip will hold. A refit that fails is put back to HEAD and said — the
 *      header and catalogue still land; `--settled` reports the lag until a
 *      run refits;
 *   1. the DRIFT SWEEP (ADR 0158 § 2b, issue #6687): the tip's misses —
 *      `ready` rows whose Bot verdict was not played on the definition the
 *      tip compiles (`staleVerdicts`, `check-oracle-lockfile.ts`) — counted
 *      with no lock; zero → `oracle:compile --carry-bot`, seconds, as before;
 *      else `oracle:compile --play-misses`, which plays exactly them — the
 *      drift rows a session's bare compile carried (`botStale`, issue
 *      #6688) and any graduation — in place up to `LOCK_FREE_MISSES`, under
 *      the heavy mutex past it, and keeps the header's Bot hash. A card it took out of `ready` is committed — its
 *      Bot Gap is `gaps:sync`'s to file; one it brought in gets its
 *      `oracle:index` row. Misses, played and wall are logged and appended
 *      to `$GITHUB_STEP_SUMMARY`;
 *   2. `catalogue:pack` on the tip again — every generator on a corpus cache
 *      matching the tip's pin: the primary checkout's when it matches, else
 *      the pinned bulk (`lib/corpus-cache.ts`); a catalogue the sweep moved
 *      (a card in or out of `ready`) is refitted once more;
 *   3. the derived paths (and the card index) compared, blob by blob, with
 *      the tip's (`lib/derive-sync.ts` `derivePlan`): equal everywhere → no
 *      commit;
 *   4. else ONE commit with exactly the changed paths, built on a scratch
 *      index (`lib/commit-tree.ts`, the `gaps:sync` mechanics) and pushed
 *      to the base;
 *   5. COALESCING: a refused push is not rebuilt on the fetched tip and
 *      retried — if the base moved meanwhile, the newer tip's own post-merge
 *      run regenerates from scratch and this commit is dropped (exit 0, said);
 *      a refusal with the base unmoved is the run's red (exit 1). The hourly
 *      `housekeeping` is the backstop for a dropped commit.
 *
 * `--fresh` asks the other question: is THIS tree derived-fresh? — the
 * header-hash tier of `check:oracle` plus `catalogue:check`'s byte
 * comparison, no corpus, about a second. Exit 0 fresh, 1 stale with the
 * reason on stderr. `post-merge sync` runs it from the job worktree at the
 * pushed tip and fast-forwards the primary checkout (the local Convex
 * deployment) only on 0, so the deployment never serves a catalogue that
 * disagrees with its source; a stale tip leaves it on the previous fresh
 * one. `--dry-run` regenerates (the refit and the drift sweep included) and
 * prints the plan, commits nothing; `--check` is the same run with a verdict:
 * exit 1 when any derived path — the refit artefacts among them — is stale.
 * Both REWRITE the working tree (refit, sweep, pack) and leave it so; a
 * failed refit puts the refit artefacts back to HEAD.
 *
 * `--settled` is health's question (ADR 0158 § 2b, ADR 0159): `--fresh` —
 * the same exit and stale line, so health waits on it within the grace and
 * reds past it, plus `bot:refit --check` on the refit artefacts (issue
 * #7653: the base's tests read them, so a lag is stale, not late) — AND
 * whether a maintenance job is LATE with the Bot state:
 * a stale row (the drift sweep's), the header's Bot hash not the tree's
 * (the replay's) unless this Bot's regression issue is open. Lateness is
 * exit 0 with a `derived state is late` line health carries onto its GREEN
 * record, and past `DERIVED_GRACE_MS` an issue filed once (`area:workflow`,
 * by title) — never a RED, never `pending` (ADR 0159: three hours of a
 * blocked queue were a 75-min replay's push timeout). A compile on the
 * pinned corpus, seconds. The deployment keeps asking `--fresh`: a stale
 * verdict never holds it.
 *
 * Until the PR stops carrying derived paths (ADR 0157's last ticket), PRs
 * still carry fresh derived state, so the
 * write path is a no-op on most tips — the safe rollout order. Measured
 * (MacBook, load 6): `oracle:compile --check` 3.7 s, `catalogue:check`
 * 1.0 s; the write path adds the two generators' disk writes and one push.
 *
 * `--replay-bot` is the Bot-play replay on the base, the
 * `bot-replay` job of `post-merge.yml`: a session's bare `oracle:compile`
 * carries the committed verdicts whatever the Bot hash says, so the header's
 * Bot hash moves only here. Seconds when the header's hash is the tree's
 * (nothing pushed); else ONE whole sweep (`oracle:compile --replay-bot`,
 * 20–40 min under the heavy mutex) on this tip, its catalogue packed first
 * (a tip whose derive commit has not landed would otherwise be played on a
 * stale Definition Index), then:
 *
 *   - no card left `ready` → the derived paths plus the card index
 *     regenerated (`oracle:index` for a card the Bot unfroze, `catalogue:pack`)
 *     and ONE commit pushed, header = this tree's Bot hash. A base that moved
 *     meanwhile is not a dropped sweep: the swept verdicts are laid over the
 *     new tip's lockfile through the merge driver's overlay
 *     (`lib/oracle-verdict-overlay.ts`), the tree moved to that
 *     tip and `oracle:compile --play-misses` plays its misses, and the commit is
 *     built there; a second Bot-hash move in the meantime simply leaves a
 *     mismatch for the next run;
 *   - a card left `ready` → nothing committed; one `bug` issue
 *     (`area:game-bot`) names the cards, their verdicts and the
 *     commit range that moved the hash. The same Bot is not swept again
 *     while that issue is open.
 *
 * The decisions are `lib/derive-sync.ts`; this file is the I/O.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
    appendFileSync,
    copyFileSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildCatalogue } from "./catalogue-artifact";
import { headerHashDrift, staleVerdicts } from "./check-oracle-lockfile";
import { GIT_NET_TIMEOUT_MS } from "./gaps-sync";
import { BASE_BRANCH, ORIGIN_BASE } from "./lib/branches";
import { CATALOGUE_DIR, SOURCE_HASH_FILE } from "./lib/catalogue-merge";
import { DEFINITION_INDEX_PATH } from "./lib/definition-index";
import {
    REFIT_ARTIFACT_PATHS,
    fitUnreadable,
    refitPlan,
} from "./lib/bot-refit";
import { onHostedRunner } from "./lib/hosted-runner";
import { verdictStoreReadKeyPath } from "./lib/verdict-store";
import {
    botReplayCadence,
    botHashLateSinceMs,
    parseBotReplayConfig,
    type BotReplayConfig,
} from "./lib/bot-replay-cadence";
import {
    botReplayJournalPath,
    readReplayAttempt,
    writeReplayAttempt,
} from "./lib/bot-replay-journal";
import {
    BOT_REGRESSION_LABELS,
    BOT_REPLAY_COMMIT_SUBJECT,
    BOT_REPLAY_PATHS,
    CAPABILITIES_PATH,
    CATALOGUE_PATHS,
    DERIVED_LATE_LABELS,
    DERIVED_LATE_TITLE_PREFIX,
    DERIVED_PATHS,
    DERIVE_SYNC_COMMIT_SUBJECT,
    DERIVE_SYNC_PATHS,
    LOCKFILE_PATH,
    PUSH_RETRY_BACKOFF_MS,
    botRegressionTitle,
    botReplayOutcome,
    botReplayPlan,
    derivePlan,
    derivedFreshness,
    derivedLateLine,
    derivedLateTitle,
    derivedStaleLine,
    pushDerivedCommit,
    refitStaleReason,
    renderBotRegressionIssue,
    SWEEP_POOL_LOSS_TOLERANCE,
    sweepPoolLosses,
    renderDerivedLateIssue,
    runDriftSweep,
    runRegeneration,
    verdictCurrency,
    type CatalogueEntry,
    type Currency,
    type DerivedEntry,
    type DriftSweepResult,
    type Freshness,
    type LateKind,
    type LostCard,
    type RegenerationBudget,
    type RegenerationWalls,
} from "./lib/derive-sync";
import { gh } from "./lib/gh";
import { DERIVED_GRACE_MS } from "./lib/health-step";
import { botHash, botSourceFiles } from "./lib/oracle-bot-reach";
import {
    compilerHash,
    parseLockfile,
    poolHash,
    registryHash,
    serializeLockfile,
    type Lockfile,
} from "./lib/oracle-lockfile";
import {
    REGRESSION_LEDGER_PATH,
    parseRegressionLedger,
} from "./lib/oracle-state-regressions";
import { overlayBranchVerdicts } from "./lib/oracle-verdict-overlay";
import { readCorpus } from "./oracle-corpus";
import { PACKED_CORPUS_PATH } from "./lib/packed-corpus";
import { primaryCheckout } from "./lib/primary-checkout";
import { runBounded } from "./lib/process-tree";
import { commitOnScratchIndex } from "./lib/commit-tree";
import { SEARCH_INDEX_PATH } from "./lib/search-index";
import {
    CORPUS_BOT_GAPS_PATH,
    CORPUS_COVERAGE_PATH,
} from "./lib/corpus-coverage";
import {
    pinnedSha,
    realCorpusSeedDeps,
    seedPinnedCorpus,
} from "./lib/corpus-cache";
import { poolOracleIds } from "./oracle-compile";

/** This tree — the only tree the hashes and the generators can speak for:
 *  `registryHash()` reads the registry this file is imported with. */
const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");

/** A generator's wall (`catalogue:pack`, `worktree:init`): seconds with
 *  the cache; a cold worktree pays its module graph once. The carry compile
 *  has its own, `CARRY_WALL_MS`. */
const GENERATOR_WALL_MS = 5 * 60_000;

/** `oracle:compile --carry-bot`'s wall (issue #10865): 7.3 s at load 13.8
 *  (2026-11-27, `654a09d86`), but it ran past the 5-min generator wall in
 *  ten `housekeeping.log` runs, each on a machine whose refit pins step —
 *  ~11 s on a quiet one — took 137–682 s beside it: a 12–62× slowdown, and
 *  a compile holding ~1 GB resident slows worse under memory pressure.
 *  10 min is ~80× the measured compile, above the worst slowdown seen. Not
 *  more: the carry is the drift sweep's no-miss path AND the fallback of a
 *  play that failed or hit its wall (`runDriftSweep`), so every step before
 *  it keeps its wall in reserve out of the write path's budget
 *  (`WRITE_PATH_BUDGET_MS`, issue #11001). Each generator's elapsed seconds
 *  are logged (`generate`), so the next wall is read off the log, not
 *  guessed. */
const CARRY_WALL_MS = 10 * 60_000;

/** The compile that carries the committed Bot verdicts, never playing. */
function carryCompile(wallMs: number = CARRY_WALL_MS): boolean {
    return generate(
        "oracle:compile --carry-bot",
        ["scripts/oracle-compile.ts", "--carry-bot"],
        wallMs
    );
}

/** `maxBuffer` well over the ~20 MB lockfile: the 1 MB default made
 *  `git show <tip>:<lockfile>` ENOBUFS mid-blob, and the truncated text
 *  reached `parseLockfile` as "Unterminated string" after a 39-min sweep
 *  (issue #6642). A child-process error (ENOBUFS, spawn failure) is a
 *  failure: status null, its message on stderr, never a partial stdout. */
const GIT_MAX_BUFFER = 512 * 1024 * 1024;

function git(
    args: string[],
    opts: { env?: NodeJS.ProcessEnv; timeout?: number; cwd?: string } = {}
): {
    status: number | null;
    stdout: string;
    stderr: string;
    timedOut: boolean;
} {
    const r = spawnSync("git", args, {
        cwd: opts.cwd ?? ROOT,
        encoding: "utf8",
        env: opts.env,
        timeout: opts.timeout,
        killSignal: "SIGKILL",
        maxBuffer: GIT_MAX_BUFFER,
    });
    const code = (r.error as { code?: string } | undefined)?.code;
    if (r.error !== undefined && code !== "ETIMEDOUT")
        return {
            status: null,
            stdout: "",
            stderr: `git ${args[0]}: ${r.error.message}`,
            timedOut: false,
        };
    return {
        status: r.status,
        stdout: r.stdout ?? "",
        stderr: r.stderr ?? "",
        timedOut: code === "ETIMEDOUT",
    };
}

/** A file's whole text at `rev`, or why it could not be read — the
 *  replay's moved-tip path parses two such blobs (issue #6642). */
export function blobAt(
    rev: string,
    path: string,
    cwd: string = ROOT
): { ok: true; text: string } | { ok: false; why: string } {
    const r = git(["show", `${rev}:${path}`], { cwd });
    if (r.status !== 0)
        return {
            ok: false,
            why: `git show ${rev.slice(0, 10)}:${path} failed: ${r.stderr.trim() || `exit ${r.status ?? "?"}`}`,
        };
    return { ok: true, text: r.stdout };
}

/** The lockfile as committed at `rev`, or `null` once the failure is said. */
function lockfileAt(rev: string): Lockfile | null {
    const blob = blobAt(rev, LOCKFILE_PATH);
    if (!blob.ok) {
        complain(blob.why);
        return null;
    }
    return parseLockfile(blob.text);
}

const say = (line: string): void => console.log(`derive:sync: ${line}`);
const complain = (line: string): void => console.error(`derive:sync: ${line}`);

/** What `capabilities:derive` writes for this tree's catalogue. A child
 *  process, never an import: the registry reads `data/catalogue/` at load,
 *  and a stale catalogue must be reported, not throw here (issue #12851). */
function expectedCapabilities(): string {
    const dir = mkdtempSync(join(tmpdir(), "derive-capabilities-"));
    try {
        const out = join(dir, "derived-capabilities.json");
        const run = spawnSync(
            "bun",
            [join(ROOT, "scripts", "capabilities-derive.ts"), "--out", out],
            { cwd: ROOT, encoding: "utf8" }
        );
        return run.status === 0 ? readFileSync(out, "utf8") : "";
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

/** The four catalogue files: what this tree holds beside what it generates. */
function catalogueEntries(): CatalogueEntry[] {
    const build = buildCatalogue(ROOT);
    const onDisk = (path: string): string | null => {
        const full = join(ROOT, path);
        return existsSync(full) ? readFileSync(full, "utf8") : null;
    };
    return (
        [
            [CAPABILITIES_PATH, expectedCapabilities()],
            [join(CATALOGUE_DIR, SOURCE_HASH_FILE), build.sourceHashBytes],
            [PACKED_CORPUS_PATH, build.packedBytes],
            [DEFINITION_INDEX_PATH, build.definitionIndexBytes],
            [SEARCH_INDEX_PATH, build.searchIndexBytes],
            [CORPUS_COVERAGE_PATH, build.coverageBytes],
            [CORPUS_BOT_GAPS_PATH, build.botGapsBytes],
        ] as const
    ).map(([path, expected]) => ({ path, committed: onDisk(path), expected }));
}

/** Is this tree derived-fresh (ADR 0157 § Option 1b, "Deployment")? */
export function freshness(): Freshness {
    const lockPath = join(ROOT, LOCKFILE_PATH);
    if (!existsSync(lockPath))
        return { fresh: false, why: `${LOCKFILE_PATH} is missing` };
    const lock = parseLockfile(readFileSync(lockPath, "utf8"));
    // `botHash` is NOT a drift condition (`lib/oracle-bot-reach.ts`): the
    // write path carries the committed verdicts (`--carry-bot`), so a tip is
    // judged on the three hashes `headerHashDrift` compares.
    const hashDrift = headerHashDrift(lock.header, {
        compilerHash: compilerHash(ROOT),
        registryHash: registryHash(),
        poolHash: poolHash(poolOracleIds()),
    });
    return derivedFreshness({ hashDrift, catalogue: catalogueEntries() });
}

/** Health's second question (ADR 0158 § 2b, ADR 0159): are the tip's Bot
 *  verdicts current, or is a maintenance job late with them? Null when the
 *  corpus cannot be had — an unjudged tree, which the caller turns into no
 *  verdict, never into current. */
export function currency(): Currency | null {
    if (!ensureCorpus()) return null;
    const lock = readLockfile();
    const treeBotHash = botHash(ROOT);
    return verdictCurrency({
        stale: staleVerdicts(lock, readCorpus()).map((c) => c.name),
        headerBotHash: lock.header.botHash,
        treeBotHash,
        openRegression:
            lock.header.botHash === treeBotHash
                ? null
                : openIssueByTitle(
                      botRegressionTitle(treeBotHash),
                      BOT_REGRESSION_LABELS[1]!
                  ),
    });
}

/** HEAD's committer time, ms since the epoch. */
function headCommittedAtMs(): number {
    return (
        Number(git(["log", "-1", "--format=%ct", "HEAD"]).stdout.trim()) * 1000
    );
}

/** Since when the tip's Bot state has been late (ADR 0159) — never the
 *  tip's own commit, whose age resets at every landing: a late replay
 *  counts from the commit that moved the Bot hash off the header's; a late
 *  drift sweep from the first landing after the base's last derive commit
 *  (the sweep that would have played the misses). HEAD's time only when
 *  neither can be read. */
function lateSinceMs(kind: LateKind, headerBotHash: string): number {
    if (kind === "bot-hash") {
        const moved = botHashMove(headerBotHash).movedAtMs;
        if (moved !== null) return moved;
    }
    const lastDerive = git([
        "log",
        "-1",
        "--format=%H",
        `--grep=^${DERIVE_SYNC_COMMIT_SUBJECT.slice(0, 11)}`,
        "HEAD",
    ]).stdout.trim();
    const oldestSince =
        lastDerive === ""
            ? ""
            : (git(["log", "--reverse", "--format=%ct", `${lastDerive}..HEAD`])
                  .stdout.trim()
                  .split("\n")[0] ?? "");
    return /^\d+$/.test(oldestSince)
        ? Number(oldestSince) * 1000
        : headCommittedAtMs();
}

/** `lateSinceMs` for a `bot-hash` lag under the replay's cadence (issue
 *  #7925): from the first push that landed once the cadence came due, null
 *  while none has. */
function cadencedBotHashLateSinceMs(headerBotHash: string): number | null {
    const movedAtMs = lateSinceMs("bot-hash", headerBotHash);
    const last = lastWholeSweepAtMs();
    const dueAtMs =
        last === null
            ? null
            : last + botReplayConfig().minIntervalMinutes * 60_000;
    const first =
        dueAtMs === null
            ? ""
            : (git([
                  "log",
                  "--reverse",
                  "--format=%ct",
                  `--since=@${Math.ceil(dueAtMs / 1000)}`,
                  "HEAD",
              ])
                  .stdout.trim()
                  .split("\n")[0] ?? "");
    return botHashLateSinceMs({
        movedAtMs,
        dueAtMs,
        firstCommitAtOrAfterDueMs: /^\d+$/.test(first)
            ? Number(first) * 1000
            : null,
    });
}

/** The open late issues closed with a comment once the Bot state is
 *  current again (ADR 0159): listed by label and title prefix, never
 *  searched (the search index lags). A `gh` failure is said, not fatal. */
function closeLateIssues(): void {
    for (const issue of openLateIssues()) {
        try {
            gh([
                "issue",
                "close",
                String(issue.number),
                "--comment",
                `\`derive:sync --settled\` on ${git(["rev-parse", "HEAD"]).stdout.trim().slice(0, 10)}: the Bot state is current again — closed by the predicate (ADR 0159).`,
            ]);
            say(`closed the late issue #${issue.number}`);
        } catch (error) {
            complain(
                `could not close issue #${issue.number}: ${String(error)}`
            );
        }
    }
}

/** Every open issue under the late label whose title carries the late
 *  prefix. Empty on a `gh` failure. */
function openLateIssues(): { number: number; title: string }[] {
    try {
        const rows = JSON.parse(
            gh([
                "issue",
                "list",
                "--state",
                "open",
                "--label",
                DERIVED_LATE_LABELS[1]!,
                "--limit",
                "100",
                "--json",
                "number,title",
            ])
        ) as { number: number; title: string }[];
        return rows.filter((r) =>
            r.title.startsWith(DERIVED_LATE_TITLE_PREFIX)
        );
    } catch (error) {
        complain(`could not list the open late issues: ${String(error)}`);
        return [];
    }
}

/** A refit's wall: a median of ~50 s and a p90 of ~3 min over 402 runs of
 *  `housekeeping.log`, but 1,006 s and 1,157 s at load ~100 (issue #8693): the
 *  old 10 min killed the only two runs that outgrew it, both of them healthy. */
const REFIT_WALL_MS = 25 * 60_000;

/** One `bot:refit --check` step's wall inside `--settled`: health kills
 *  the whole predicate at 10 min (`judgeDerivedTip`) and reads the kill as
 *  BROKEN — a RED with no grace — so the two steps together stay well under
 *  it beside the compile (review of PR for issue #7653). */
const REFIT_CHECK_STEP_WALL_MS = 3 * 60_000;

/** `bot:refit --check`'s steps on this tree: the ids of the red ones (empty
 *  = the refit artefacts are what the tree fits and records). A step that
 *  crashed or ran out of wall counts as lag too — STALE, so health waits
 *  within the grace, never an instant RED — and its last lines are kept on
 *  stderr for the reason. Where the pack is readable `--check` also holds
 *  the weights against the lock's fit (issue #13849). */
function refitLag(): string[] {
    const failed: string[] = [];
    for (const step of refitPlan(["--check"], {
        hosted: fitUnreadableHere(),
    })) {
        const [cmd, ...rest] = step.argv;
        const r = runBounded(cmd!, rest, {
            cwd: ROOT,
            env: { ...process.env, ...step.env },
            timeoutMs: REFIT_CHECK_STEP_WALL_MS,
        });
        if (r.status === 0) continue;
        failed.push(r.status === null ? `${step.id} (no answer)` : step.id);
        const tail = `${r.stdout}${r.stderr}`
            .trimEnd()
            .split("\n")
            .slice(-15)
            .join("\n");
        complain(`bot:refit --check [${step.id}] red:\n${tail}`);
    }
    return failed;
}

/** Whether this machine's refit cannot read the Verdict Lock's pack: a
 *  hosted runner the read key did not reach (`fitUnreadable`). */
function fitUnreadableHere(): boolean {
    return fitUnreadable({
        hosted: onHostedRunner(),
        readKey: existsSync(verdictStoreReadKeyPath(process.env, homedir())),
    });
}

/** The packed catalogue on disk, one digest over `CATALOGUE_PATHS` — what
 *  `runRegeneration` compares to tell whether the sweep moved the pool the
 *  refit read. An absent file digests as empty. */
function catalogueFingerprint(): string {
    const hash = createHash("sha256");
    for (const path of CATALOGUE_PATHS) {
        const file = join(ROOT, path);
        hash.update(path).update("\0");
        if (existsSync(file)) hash.update(readFileSync(file));
        hash.update("\0");
    }
    return hash.digest("hex");
}

/** The write path's refit (issue #7653), on a catalogue packed from this
 *  tree (`runRegeneration`, issue #9915): re-fit the weights and re-record
 *  the pins on this tree. A refit that fails leaves no half-written file
 *  behind — the paths go back to HEAD — and the run goes on: the header and
 *  catalogue commit must still land, and `--settled` reports the lag. False
 *  on a failure, which the run's exit then says (after its push). */
function refit(wallMs: number = REFIT_WALL_MS): boolean {
    // `--derive` drops the fit itself on a hosted runner, where the Verdict
    // Lock's pack cannot be read (`refitPlan`).
    const unreadable = fitUnreadableHere();
    if (
        generate(
            "bot:refit --derive",
            ["scripts/bot-refit.ts", "--derive"],
            wallMs
        )
    ) {
        if (!unreadable) return true;
        // The pins are recorded over the committed weights and stay: they
        // are right for them. But nothing fitted, so the weights lag every
        // Verdict and Bot change since — and once went unseen for a week
        // (issue #13849). The run's exit says so.
        complain(
            "the refit fitted nothing: the Verdict pack's read key is not on this hosted runner, so the committed weights lag every Verdict and Bot change since — give the job the read key (`VERDICT_STORE_READER_KEY`)"
        );
        return false;
    }
    complain(
        `the refit failed — ${REFIT_ARTIFACT_PATHS.length} refit artefact(s) put back to HEAD; the next run refits`
    );
    git(["checkout", "-q", "HEAD", "--", ...REFIT_ARTIFACT_PATHS]);
    return false;
}

/** `--settled` (ADR 0159): fresh or stale as `--fresh` (exit 1 on stale),
 *  then the Bot state — current (exit 0), or LATE: the late line on stdout,
 *  exit 0, and past the grace the late issue filed once (`--no-file` keeps a
 *  by-hand run from filing). Exit 2 when no corpus can be had. */
function settled(noFile: boolean): number {
    const f = freshness();
    if (!f.fresh) {
        console.error(derivedStaleLine(f.why));
        return 1;
    }
    const lagging = refitLag();
    if (lagging.length > 0) {
        console.error(derivedStaleLine(refitStaleReason(lagging)));
        return 1;
    }
    const c = currency();
    if (c === null) {
        complain("--settled gave no verdict: no corpus cache for the pin");
        return 2;
    }
    if (c.current) {
        say("this tree is derived-fresh and its Bot verdicts are current");
        if (!noFile) closeLateIssues();
        return 0;
    }
    const lock = readLockfile();
    const since =
        c.kind === "bot-hash"
            ? cadencedBotHashLateSinceMs(lock.header.botHash)
            : lateSinceMs(c.kind, lock.header.botHash);
    if (since === null) {
        // The cadence holds the replay back and no push has asked since it
        // came due (issue #7925): owed by the next push or the nightly.
        console.log(
            derivedLateLine(
                c.why,
                new Date(lateSinceMs(c.kind, lock.header.botHash)).toISOString()
            )
        );
        say(
            "the replay is held by `botReplay.minIntervalMinutes` and no push landed past it — not late, not filed"
        );
        return 0;
    }
    const lateMs = Date.now() - since;
    const graceMs = DERIVED_GRACE_MS;
    console.log(derivedLateLine(c.why, new Date(since).toISOString()));
    if (lateMs < graceMs)
        say(
            `late by ${Math.round(lateMs / 60_000)} min, within the ${Math.round(graceMs / 60_000)}-minute grace — not filed`
        );
    else if (noFile) say("past the grace — --no-file, not filed");
    else
        fileDerivedLate({
            sha: git(["rev-parse", "HEAD"]).stdout.trim(),
            kind: c.kind,
            why: c.why,
            sinceMs: since,
            headerBotHash: lock.header.botHash,
            treeBotHash: botHash(ROOT),
        });
    return 0;
}

/** A corpus cache matching THIS tree's pin (gitignored; issue #6381): kept,
 *  copied from the primary checkout only when it matches, else the pinned
 *  bulk downloaded. false when none can be had — never a mismatched file,
 *  since the lockfile is a derived path and would be committed from it. */
function ensureCorpus(): boolean {
    const seed = seedPinnedCorpus(
        ROOT,
        primaryCheckout(ROOT),
        pinnedSha(ROOT),
        realCorpusSeedDeps
    );
    if (!seed.ok) {
        complain(seed.why);
        return false;
    }
    if (seed.how !== "kept") say(`corpus cache ${seed.how} for the pin`);
    return true;
}

/** `catalogue:pack` on this tree. A sweep plays every card through the
 *  registry, which reads the hand-written Definition Index from
 *  `data/catalogue/`; a tip whose derive commit has not landed yet (a
 *  migration that retired a hand-written card) commits an index naming an
 *  export the Set no longer has, and every play throws on it — recorded as
 *  that card's `harness-error` verdict and carried as current (issue #10080).
 *  So a sweep packs the tree it plays on first. */
function packCatalogue(wallMs: number = GENERATOR_WALL_MS): boolean {
    return generate(
        "catalogue:pack",
        ["scripts/catalogue-artifact.ts"],
        wallMs
    );
}

/** `capabilities:derive` into {@link CAPABILITIES_PATH}, on the catalogue
 *  the pack just wrote. */
function deriveCapabilities(wallMs: number = GENERATOR_WALL_MS): boolean {
    return generate(
        "capabilities:derive",
        ["scripts/capabilities-derive.ts", "--out", CAPABILITIES_PATH],
        wallMs
    );
}

/** One generator, inheriting stdio: its own lines are the log. `signal` is
 *  what the wall sends. SIGKILL takes the whole tree, seen gone before this
 *  returns (`runBounded`): killing the direct child alone left `bot:refit`'s
 *  vitest running, reparented to pid 1, recording pins into a tree this run
 *  had already put back to HEAD and was about to commit from (issue #8693).
 *  A generator that re-runs itself under the heavy gate (`oracle:compile`'s
 *  sweep, `lib/heavy-admission.ts`) takes SIGTERM, which it forwards to the
 *  gate and the gate reaps its group. A wall of 0 or less — the write
 *  path's budget spent (`allottedWall`, issue #11001) — starts nothing and
 *  fails: `spawnSync`'s timeout of 0 would be no wall at all. */
export function generate(
    label: string,
    argv: string[],
    wallMs: number = GENERATOR_WALL_MS,
    signal: NodeJS.Signals = "SIGKILL"
): boolean {
    const startedAt = Date.now();
    const elapsed = () => `${Math.round((Date.now() - startedAt) / 1000)}s`;
    const answered = (): true => {
        say(`${label} answered in ${elapsed()}`);
        return true;
    };
    const failure = (exit: number | string | null): boolean => {
        complain(
            exit === "wall"
                ? `${label} gave no answer within ${wallMs / 1000}s`
                : `${label} failed (exit ${exit ?? "?"}) after ${elapsed()}`
        );
        return false;
    };
    if (!(wallMs > 0)) {
        complain(
            `${label} not started: the write path's budget is spent (\`WRITE_PATH_BUDGET_MS\`, issue #11001)`
        );
        return false;
    }
    if (signal === "SIGKILL") {
        const r = runBounded("bun", argv, {
            cwd: ROOT,
            stdio: "inherit",
            timeoutMs: wallMs,
        });
        return r.status === 0
            ? answered()
            : failure(r.timedOut ? "wall" : r.status);
    }
    const r = spawnSync("bun", argv, {
        cwd: ROOT,
        stdio: "inherit",
        timeout: wallMs,
        killSignal: signal,
    });
    if (r.status === 0) return answered();
    return failure(
        (r.error as { code?: string } | undefined)?.code === "ETIMEDOUT"
            ? "wall"
            : (r.status ?? r.signal)
    );
}

/** Each derived path's blob on HEAD beside the blob of the regenerated file. */
function entries(
    paths: readonly string[] = DERIVED_PATHS
): DerivedEntry[] | null {
    const out: DerivedEntry[] = [];
    for (const path of paths) {
        const committed = git(["rev-parse", "--verify", "-q", `HEAD:${path}`]);
        const regenerated = git(["hash-object", join(ROOT, path)]);
        if (regenerated.status !== 0) {
            complain(
                `${path} was not regenerated: ${regenerated.stderr.trim()}`
            );
            return null;
        }
        out.push({
            path,
            committed: committed.status === 0 ? committed.stdout.trim() : null,
            regenerated: regenerated.stdout.trim(),
        });
    }
    return out;
}

/** Append to the job summary when there is one (`post-merge.yml`). */
function appendSummary(markdown: string): void {
    const path = process.env.GITHUB_STEP_SUMMARY;
    if (path === undefined || path === "") return;
    try {
        appendFileSync(path, `${markdown}\n`);
    } catch (error) {
        complain(`could not write the job summary: ${String(error)}`);
    }
}

/**
 * Step 1 (ADR 0158 § 2b, issue #6687): play the tip's misses, or carry when
 * there are none (`runDriftSweep`). Each step's wall is its own (the play's
 * is the replay's, `SWEEP_WALL_MS`: a re-pin's misses are the whole
 * catalogue) cut to what `budget` has left; the budget ends before
 * `housekeeping`'s `DERIVE_SYNC_TIMEOUT_MS` (`WRITE_PATH_BUDGET_MS`), so this
 * run's own SIGTERM reaches the compile first and the gate reaps the sweep.
 */
function driftSweep(
    head: string,
    budget: RegenerationBudget
): DriftSweepResult {
    const lockPath = join(ROOT, LOCKFILE_PATH);
    let found: string | null = null;
    return runDriftSweep({
        head,
        budget,
        readRows: () => readLockfile().cards,
        misses: () => {
            const ids = new Set(
                staleVerdicts(readLockfile(), readCorpus()).map(
                    (c) => c.oracleId
                )
            );
            if (ids.size > 0)
                say(
                    `${head.slice(0, 10)}: ${ids.size} \`ready\` row(s) carry no verdict for the definition the tip compiles — playing them`
                );
            return ids;
        },
        carry: carryCompile,
        // `--play-misses`: carries every current verdict, plays exactly the
        // misses — a bare run would carry the drift ones (issue #6688) —
        // keeps the header's Bot hash (the replay alone moves it).
        play: (wallMs) => {
            found = readFileSync(lockPath, "utf8");
            return generate(
                "oracle:compile --play-misses",
                ["scripts/oracle-compile.ts", "--play-misses"],
                wallMs,
                "SIGTERM"
            );
        },
        restore: () => {
            if (found !== null) writeFileSync(lockPath, found);
        },
        index: (wallMs) =>
            generate(
                "oracle:index",
                ["scripts/oracle-index-backfill.ts"],
                wallMs
            ),
        acknowledged: acknowledgedRegressions(),
        now: Date.now,
        report: ({ line, summary }) => {
            say(line);
            appendSummary(summary);
        },
        warn: complain,
    });
}

/** Regenerate on HEAD, commit what changed, push once. Exit code. `check`
 *  is a dry run whose exit is 1 on a stale tip. */
function write(dryRun: boolean, check = false): number {
    const head = git(["rev-parse", "HEAD"]).stdout.trim();
    // Issue #6765 — the write path is the BASE's: it commits on HEAD and
    // pushes to the base, so on any other HEAD it would land that HEAD's own
    // commits too. Refused before the generators run; the dry run stays open
    // to a branch (it pushes nothing). The pusher's compare-and-swap is the
    // backstop for a base that moves after this check.
    if (!dryRun) {
        const tip = fetchedBaseTip();
        if (tip === null) return 1;
        if (
            tip !== head &&
            git(["merge-base", "--is-ancestor", head, tip]).status === 0
        ) {
            // The base moved past this tree since it was checked out: the
            // newer tip's own run derives (ADR 0157 coalescing), as a refused
            // push would have concluded after the whole regeneration.
            say(
                `${head.slice(0, 10)} is behind ${BASE_BRANCH} ${tip.slice(0, 10)} — coalesced: the newer tip's run derives (ADR 0157)`
            );
            return 0;
        }
        if (tip !== head) {
            complain(
                `refusing to write: HEAD ${head.slice(0, 10)} (${currentBranch()}) is not the ${BASE_BRANCH} tip ${tip.slice(0, 10)}. derive:sync commits on HEAD and pushes it to ${BASE_BRANCH}, so on a branch it would land the branch outside the queue (issue #6765). The base's post-merge run derives it; \`derive:sync --dry-run\` shows what is stale here.`
            );
            return 1;
        }
    }
    if (!ensureCorpus()) return 1;
    // Pack, refit, sweep, pack (`runRegeneration`, issue #9915): the refit
    // reads the catalogue, so never the one HEAD commits. A failed refit
    // still lets the header and catalogue land; the run's exit says it, so
    // housekeeping files the writer's failure (review of PR for issue #7653)
    // rather than health finding it past the grace.
    const budget = writePathBudget();
    const regenerated = runRegeneration({
        budget,
        pack: packCatalogue,
        catalogue: catalogueFingerprint,
        refit,
        sweep: () => driftSweep(head, budget),
    });
    if (!regenerated.ok) return 1;
    // The derived Capabilities, from the catalogue just packed (issue #12851).
    // A failure leaves the file as HEAD holds it: the header, catalogue and
    // refit still land, and `--fresh` reports the file stale until a run
    // derives it.
    if (!deriveCapabilities()) {
        git(["checkout", "-q", "HEAD", "--", CAPABILITIES_PATH]);
        complain(
            "capabilities:derive failed — the file is put back to HEAD; the next run derives it"
        );
    }
    const refitExit = (code: number): number =>
        regenerated.refitted || code !== 0 ? code : 1;
    // The card index only when `oracle:index` ran — never a stray edit.
    const owned = regenerated.indexed ? DERIVE_SYNC_PATHS : DERIVED_PATHS;
    const found = entries(owned);
    if (found === null) return 1;
    const plan = derivePlan(found, owned);
    if (plan.kind === "no-op") {
        say(`${head.slice(0, 10)} is derived-fresh — nothing to commit`);
        return refitExit(0);
    }
    say(
        `${head.slice(0, 10)} is derived-stale: ${plan.paths.join(", ")}${dryRun ? " — dry run, nothing committed" : ""}`
    );
    if (dryRun) return refitExit(check ? 1 : 0);
    return refitExit(
        commitAndPush(head, plan.paths, DERIVE_SYNC_COMMIT_SUBJECT).code
    );
}

/** ONE commit with exactly `paths`, built on `head` on a scratch index and
 *  pushed — the mechanics ADR 0157 gave the derive commit, shared with the
 *  replay commit so there is one pusher; a transient refusal is retried
 *  with backoff (ADR 0159, issue #6990). The exit code, and the push's
 *  outcome (`error` when nothing was pushed) for a caller that retries a
 *  coalesced push, with its reason. */
function commitAndPush(
    head: string,
    paths: readonly string[],
    subject: string
): {
    code: number;
    outcome: "landed" | "coalesced" | "failed" | "off-base" | "error";
    why: string;
} {
    const files: { path: string; blob: string }[] = [];
    for (const path of paths) {
        const blob = git(["hash-object", "-w", join(ROOT, path)]);
        if (blob.status !== 0) {
            complain(`could not store ${path}: ${blob.stderr.trim()}`);
            return { code: 1, outcome: "error", why: blob.stderr.trim() };
        }
        files.push({ path, blob: blob.stdout.trim() });
    }
    const built = commitOnScratchIndex(
        (args, opts) => git(args, opts),
        head,
        files,
        subject
    );
    if ("error" in built) {
        complain(`could not build the commit on ${head}: ${built.error}`);
        return { code: 1, outcome: "error", why: built.error };
    }
    const pushed = pushDerivedCommit((args, opts) => git(args, opts), {
        sha: built.sha,
        head,
        baseBranch: BASE_BRANCH,
        originBase: ORIGIN_BASE,
        netTimeoutMs: GIT_NET_TIMEOUT_MS,
        retry: {
            backoffMs: PUSH_RETRY_BACKOFF_MS,
            sleep: (ms) => Bun.sleepSync(ms),
            note: say,
        },
    });
    const { outcome, why } = pushed;
    switch (outcome) {
        case "landed":
            say(
                `${built.sha.slice(0, 10)} pushed to ${BASE_BRANCH} (${paths.length} file(s)${pushed.attempts > 1 ? `, ${pushed.attempts} attempts` : ""})`
            );
            return { code: 0, outcome, why };
        case "coalesced":
            say(
                `push refused (${why}) and ${BASE_BRANCH} moved to ${pushed.remoteTip.slice(0, 10)} meanwhile — not retried here: the newer tip's own run regenerates (ADR 0157)`
            );
            return { code: 0, outcome, why };
        case "failed":
            complain(
                `push refused (${why}) with ${BASE_BRANCH} still at ${head.slice(0, 10)} — the next housekeeping run retries`
            );
            return { code: 1, outcome, why };
        case "off-base":
            complain(
                `push refused: ${head.slice(0, 10)} is AHEAD of ${BASE_BRANCH} (${pushed.remoteTip.slice(0, 10)}) — a branch's HEAD, not the base tip; pushing would land the branch outside the queue (issue #6765). Nothing pushed.`
            );
            return { code: 1, outcome, why };
    }
}

// ── --replay-bot (issue #6463) ────────────────────────────────────────────

/** The sweep's wall: 20–40 min measured for ~6,500 cards. It holds no wait
 *  for the heavy mutex: `replayBot` reads the mutex first and ends at once on
 *  a held one (issue #6524); only a holder arriving in the seconds between
 *  that read and the compile's own acquisition can still eat it. */
const SWEEP_WALL_MS = 120 * 60_000;

/** `oracle:index` resolves a newly `ready` card's printing at Scryfall —
 *  network, one call per new card, 503s retried by the script itself. */
const INDEX_WALL_MS = 30 * 60_000;

/** The write path's walls (`runRegeneration`): each step's own, before the
 *  budget cuts it. */
export const WRITE_PATH_WALLS: RegenerationWalls = {
    pack: GENERATOR_WALL_MS,
    refit: REFIT_WALL_MS,
    carry: CARRY_WALL_MS,
    play: SWEEP_WALL_MS,
    index: INDEX_WALL_MS,
};

/** The write path's one deadline (issue #11001), counted from the process's
 *  start: the fetch, the corpus and every generator spend it; only the
 *  commit and the push (`pushWorstCaseMs`, 18.5 min at today's walls) and a
 *  few minutes of slack (`WRITE_PATH_SLACK_MS`) fall outside, and together
 *  they stay under `housekeeping`'s `DERIVE_SYNC_TIMEOUT_MS` (160) —
 *  `derive-sync-budget.test.ts` pins the sum. Fixed walls stacked to ~185
 *  min on a second refit and past 160 on an index that failed into the
 *  carry, so housekeeping's SIGKILL could beat this run's own SIGTERM to the
 *  heavy gate. The price: a play gets what is left, not always its 120 min
 *  — ~88 min when the pack and the refit before it ran to their walls,
 *  still twice the slowest whole-catalogue sweep measured (40 min). */
export const WRITE_PATH_BUDGET_MS = 135 * 60_000;

/** Outside the budget and the push: the local git work after the
 *  generators (hash-object over the ~20 MB lockfile, the scratch-index
 *  commit), the heavy gate's TERM → KILL reap of a play stopped at its wall
 *  (2 s, `gate.ts`), and housekeeping's own spawn. */
export const WRITE_PATH_SLACK_MS = 3 * 60_000;

/** The write path's budget, on the clock since this process started. */
function writePathBudget(): RegenerationBudget {
    const endsAt = performance.timeOrigin + WRITE_PATH_BUDGET_MS;
    return { walls: WRITE_PATH_WALLS, left: () => endsAt - Date.now() };
}

/** How many times the base may move under the sweep before the run gives
 *  its work up (review of this PR, finding 8): the derive commit of the push
 *  that triggered the run lands minutes into the sweep, so a moved tip is
 *  the COMMON case, and each re-apply is seconds — a bare compile over the
 *  overlaid verdicts, a pack, a push. */
const MAX_TIP_MOVES = 3;

function readLockfile(): Lockfile {
    return parseLockfile(readFileSync(join(ROOT, LOCKFILE_PATH), "utf8"));
}

/** `tolaria.config.json` `botReplay` (issue #7925); defaults when absent. */
function botReplayConfig(): BotReplayConfig {
    const path = join(ROOT, "tolaria.config.json");
    return parseBotReplayConfig(
        existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null
    );
}

/** When the last whole sweep landed on HEAD's history: its replay commit's
 *  committer time, ms; null when there is none. */
function lastWholeSweepAtMs(): number | null {
    const ct = git([
        "log",
        "-1",
        "--format=%ct",
        "--fixed-strings",
        `--grep=${BOT_REPLAY_COMMIT_SUBJECT}`,
        "HEAD",
    ]).stdout.trim();
    return /^\d+$/.test(ct) ? Number(ct) * 1000 : null;
}

/** The oracle ids `data/oracle-state-regressions.json` acknowledges: a
 *  freeze a human ruled correct is not a regression the replay files, and
 *  `check:oracle` accepts the commit for the same reason. */
function acknowledgedRegressions(): ReadonlySet<string> {
    const path = join(ROOT, REGRESSION_LEDGER_PATH);
    if (!existsSync(path)) return new Set();
    return new Set(
        parseRegressionLedger(readFileSync(path, "utf8")).acknowledged.map(
            (a) => a.oracleId
        )
    );
}

/** The open issue titled exactly `title` under `label` (the regression
 *  issue for THIS tree's Bot, the late issue), or null. Listed, never
 *  searched: the search index lags by minutes, and a filing from the
 *  replay beside one from a concurrent gate would file twice. A `gh`
 *  failure is a null too: filing twice is the smaller harm beside never
 *  sweeping again. */
function openIssueByTitle(title: string, label: string): number | null {
    try {
        const rows = JSON.parse(
            gh([
                "issue",
                "list",
                "--state",
                "open",
                "--label",
                label,
                "--limit",
                "100",
                "--json",
                "number,title",
            ])
        ) as { number: number; title: string }[];
        return rows.find((r) => r.title === title)?.number ?? null;
    } catch (error) {
        complain(`could not list the open issues: ${String(error)}`);
        return null;
    }
}

/** The commit range that moved the Bot hash off the header's — from the
 *  commit that wrote the header's hash to HEAD — the Bot-source commits in
 *  it, `%h %s` each, newest first, and the committer time of the OLDEST
 *  of them (when the state became late, ADR 0159; null without one). The
 *  hash is in HEAD's header, so the NEWEST commit changing its occurrence
 *  count is the one that wrote it (an older one is a revert-and-reland's
 *  first life). */
function botHashMove(headerBotHash: string): {
    range: string;
    commits: string[];
    movedAtMs: number | null;
} {
    const since = git([
        "log",
        "--format=%H",
        "-S",
        headerBotHash,
        "--",
        LOCKFILE_PATH,
    ])
        .stdout.trim()
        .split("\n")
        .filter((l) => l !== "")
        .at(0);
    const range = since === undefined ? "HEAD" : `${since.slice(0, 10)}..HEAD`;
    const rows =
        since === undefined
            ? []
            : git([
                  "log",
                  "--format=%h\t%ct\t%s",
                  `${since}..HEAD`,
                  "--",
                  ...botSourceFiles(ROOT),
              ])
                  .stdout.trim()
                  .split("\n")
                  .filter((l) => l !== "")
                  .map((l) => l.split("\t"));
    const commits = rows.map(([h, , subject]) => `${h} ${subject ?? ""}`);
    const oldest = rows.at(-1)?.[1];
    const movedAtMs =
        oldest === undefined || !/^\d+$/.test(oldest)
            ? null
            : Number(oldest) * 1000;
    return { range, commits, movedAtMs };
}

/** The latest `post-merge` runs, one line each (`gh run list`), for the
 *  late issue — the replay's and the drift sweep's jobs live there. Empty
 *  when `gh` cannot list them. */
function latestPostMergeRuns(): string[] {
    try {
        const rows = JSON.parse(
            gh([
                "run",
                "list",
                "--workflow",
                "post-merge.yml",
                "--limit",
                "5",
                "--json",
                "url,status,conclusion,createdAt,event",
            ])
        ) as {
            url: string;
            status: string;
            conclusion: string | null;
            createdAt: string;
            event: string;
        }[];
        return rows.map(
            (r) =>
                `${r.createdAt} ${r.event} ${r.conclusion ?? r.status}: ${r.url}`
        );
    } catch (error) {
        complain(`could not list the post-merge runs: ${String(error)}`);
        return [];
    }
}

/** File the late issue (ADR 0159, issue #6990) unless one stands open under
 *  its title; the number either way, null when `gh` refused. */
function fileDerivedLate(input: {
    sha: string;
    kind: LateKind;
    why: string;
    sinceMs: number;
    headerBotHash: string;
    treeBotHash: string;
    pushFailure?: string;
}): number | null {
    const title = derivedLateTitle(input.kind, input.treeBotHash);
    const open = openIssueByTitle(title, DERIVED_LATE_LABELS[1]!);
    if (open !== null) {
        say(`late past the grace — issue #${open} is open, not filed again`);
        return open;
    }
    const { range, commits } = botHashMove(input.headerBotHash);
    const body = renderDerivedLateIssue({
        sha: input.sha,
        kind: input.kind,
        why: input.why,
        sinceIso: new Date(input.sinceMs).toISOString(),
        lateMinutes: Math.round((Date.now() - input.sinceMs) / 60_000),
        headerBotHash: input.headerBotHash,
        treeBotHash: input.treeBotHash,
        range,
        commits,
        runs: latestPostMergeRuns(),
        ...(input.pushFailure === undefined
            ? {}
            : { pushFailure: input.pushFailure }),
    });
    const args = ["issue", "create", "--title", title, "--body", body];
    for (const label of DERIVED_LATE_LABELS) args.push("--label", label);
    try {
        const url = gh(args).trim();
        say(`late past the grace — filed ${url}`);
        const n = /\/(\d+)\s*$/.exec(url)?.[1];
        return n === undefined ? null : Number(n);
    } catch (error) {
        complain(`could not file the late issue: ${String(error)}`);
        return null;
    }
}

/** The swept lockfile a failed push would discard, kept under
 *  `$RUNNER_TEMP` for the job's artifact step (ADR 0159); the path, or null
 *  outside a job. */
function keepSweepArtifact(): string | null {
    const tmp = process.env.RUNNER_TEMP;
    if (!tmp) return null;
    const dir = join(tmp, "bot-replay");
    mkdirSync(dir, { recursive: true });
    const out = join(dir, "oracle-compiled.json");
    copyFileSync(join(ROOT, LOCKFILE_PATH), out);
    return out;
}

function fileRegression(input: {
    sha: string;
    headerBotHash: string;
    treeBotHash: string;
    lost: readonly LostCard[];
    dryRun: boolean;
}): void {
    const title = botRegressionTitle(input.treeBotHash);
    const body = renderBotRegressionIssue({
        ...input,
        ...botHashMove(input.headerBotHash),
    });
    say(
        `${input.lost.length} card(s) left \`ready\` under this Bot — nothing committed: ${input.lost.map((c) => c.name).join(", ")}`
    );
    if (input.dryRun) {
        say(`dry run — would file: ${title}`);
        return;
    }
    const args = ["issue", "create", "--title", title, "--body", body];
    for (const label of BOT_REGRESSION_LABELS) args.push("--label", label);
    const url = gh(args).trim();
    say(`filed ${url}`);
}

/** Detach this tree at `tip` and bootstrap it (`worktree:init`: the tip's
 *  `_generated`, dependencies, corpus pin). The tree must be clean — the
 *  caller restores its generated files first. */
function detachAt(tip: string): boolean {
    if (git(["checkout", "-q", "--detach", tip]).status !== 0) {
        complain(`could not move the tree to ${tip.slice(0, 10)}`);
        return false;
    }
    return (
        generate("worktree:init", ["scripts/bootstrap-worktree.ts"]) &&
        ensureCorpus()
    );
}

/** The checked-out branch name, or `detached`. */
function currentBranch(): string {
    const r = git(["symbolic-ref", "--short", "-q", "HEAD"]);
    return r.status === 0 ? r.stdout.trim() : "detached";
}

/** The base's tip, fetched — null when the fetch failed. */
function fetchedBaseTip(): string | null {
    const fetched = git(["fetch", "-q", "origin", BASE_BRANCH], {
        timeout: GIT_NET_TIMEOUT_MS,
    });
    if (fetched.status !== 0) {
        complain(`could not fetch ${BASE_BRANCH}: ${fetched.stderr.trim()}`);
        return null;
    }
    const tip = git(["rev-parse", ORIGIN_BASE]);
    if (tip.status !== 0 || tip.stdout.trim() === "") {
        complain(`could not read ${ORIGIN_BASE}: ${tip.stderr.trim()}`);
        return null;
    }
    return tip.stdout.trim();
}

/**
 * The base moved while the sweep ran: move this tree to the new tip and
 * carry the swept verdicts onto its lockfile through the overlay, so the bare
 * compile that follows plays only the definition misses the new tip brought
 * (issue #6463). `swept` is the lockfile the sweep wrote on `head`.
 *
 * The overlay and the intermediate serialization run in THIS process — the
 * old tip's code — over a file the new tip's compile then rewrites whole; a
 * lockfile schema change between the two tips would have to survive one
 * parse/serialize round trip of the old code, an accepted bound (the schema
 * moves in the same PRs as `serializeLockfile`, which is also the one that
 * restamps `compilerHash`, and the compile reads the file back through
 * `cachedVerdict`, which carries only rows it can read).
 */
function moveToTip(head: string, newTip: string, swept: Lockfile): boolean {
    say(
        `${BASE_BRANCH} moved to ${newTip.slice(0, 10)} during the sweep — re-applying the verdicts over it`
    );
    // Read before the tree moves: a failed read leaves the sweep's files.
    const base = lockfileAt(head);
    if (base === null) return false;
    // The sweep's and the pack's writes: the detach needs a clean tree.
    if (git(["checkout", "-q", "--", "."]).status !== 0) {
        complain("could not restore the generated files before moving");
        return false;
    }
    // The misses below are played on the new tip's catalogue, packed.
    if (!detachAt(newTip) || !packCatalogue()) return false;
    const ours = readLockfile();
    const { lock, carried } = overlayBranchVerdicts(base, ours, swept);
    // The header: the swept Bot hash — every carried verdict was played
    // under it; the misses the bare compile plays next are played under the
    // new tip's Bot, a mixed state the next run resolves when the two hashes
    // differ (the same honesty bound as `--carry-bot --replay-card`).
    writeFileSync(
        join(ROOT, LOCKFILE_PATH),
        serializeLockfile({
            ...lock,
            header: { ...lock.header, botHash: swept.header.botHash },
        })
    );
    say(
        `${carried} swept verdict(s) laid over ${newTip.slice(0, 10)}'s lockfile`
    );
    // `--play-misses`: carries every overlaid verdict on its definition,
    // plays every miss the new tip brought (drift included, issue #6688),
    // keeps the swept Bot hash.
    return generate(
        "oracle:compile --play-misses",
        ["scripts/oracle-compile.ts", "--play-misses"],
        SWEEP_WALL_MS,
        "SIGTERM"
    );
}

/** The Bot-play replay on the base (issue #6463). Exit code. */
function replayBot(dryRun: boolean): number {
    // A throwaway tree only: the run detaches and restores files below, and
    // would take a session's uncommitted work with it.
    const dirt = git(["status", "--porcelain"]).stdout.trim();
    if (dirt !== "") {
        complain(
            `--replay-bot moves and restores this tree — refusing on a tree with uncommitted changes:\n${dirt.split("\n").slice(0, 5).join("\n")}`
        );
        return 2;
    }
    // The BASE's tip, never the job's own sha: a scheduled or dispatched run
    // is handed the default branch's sha (the release branch), and the Bot
    // hash to compare is the base's.
    const tip = fetchedBaseTip();
    if (tip === null) return 1;
    let head = git(["rev-parse", "HEAD"]).stdout.trim();
    if (head !== tip) {
        say(
            `${head.slice(0, 10)} is not ${BASE_BRANCH}'s tip — moving to ${tip.slice(0, 10)}`
        );
        if (!detachAt(tip)) return 1;
        head = tip;
    }
    const committed = readLockfile();
    const headerBotHash = committed.header.botHash;
    const treeBotHash = botHash(ROOT);
    const title = botRegressionTitle(treeBotHash);
    const plan = botReplayPlan({
        headerBotHash,
        treeBotHash,
        openRegression:
            headerBotHash === treeBotHash
                ? null
                : openIssueByTitle(title, BOT_REGRESSION_LABELS[1]!),
    });
    if (plan.kind === "current") {
        say(
            `${head.slice(0, 10)}: the header's Bot hash is the tree's — nothing to replay`
        );
        return 0;
    }
    if (plan.kind === "filed") {
        say(
            `${head.slice(0, 10)}: this Bot (${treeBotHash.slice(0, 19)}) already took cards out of \`ready\` — issue #${plan.issue} is open, not swept again`
        );
        return 0;
    }
    const cadence = botReplayCadence({
        event: process.env.GITHUB_EVENT_NAME,
        lastSweepAtMs: lastWholeSweepAtMs(),
        nowMs: Date.now(),
        minIntervalMinutes: botReplayConfig().minIntervalMinutes,
        attempt: readReplayAttempt(treeBotHash),
    });
    if (cadence.kind === "throttled") {
        say(
            `${head.slice(0, 10)}: header Bot hash ${headerBotHash.slice(0, 19)} ≠ tree ${treeBotHash.slice(0, 19)}, but the last ${cadence.landed ? "whole sweep landed" : "attempt, not landed, started"} ${new Date(cadence.lastAtMs).toISOString()} — next due ${new Date(cadence.nextDueAtMs).toISOString()} (\`botReplay.minIntervalMinutes\`, issue #7925); a later push, the nightly or a dispatch sweeps`
        );
        return 0;
    }
    say(
        `${head.slice(0, 10)}: header Bot hash ${headerBotHash.slice(0, 19)} ≠ tree ${treeBotHash.slice(0, 19)} — replaying every \`ready\` card (${cadence.why})`
    );
    if (!ensureCorpus() || !packCatalogue()) return 1;
    // `before` is this tree's own compile with the verdicts carried, not the
    // committed rows: a tip whose derive commit has not landed yet may owe
    // state changes to the compiler or the registry, and those are not the
    // Bot's regression (review of this PR, finding 7).
    if (!carryCompile()) return 1;
    const before = readLockfile();
    if (!dryRun)
        writeReplayAttempt({ botHash: treeBotHash, startedAtMs: Date.now() });
    if (
        !generate(
            "oracle:compile --replay-bot",
            [
                "scripts/oracle-compile.ts",
                "--replay-bot",
                // A dry run leaves the machine's journal alone.
                ...(dryRun
                    ? []
                    : [`--replay-journal=${botReplayJournalPath()}`]),
            ],
            SWEEP_WALL_MS,
            "SIGTERM"
        )
    )
        return 1;
    let swept = readLockfile();
    // The sweep measured the machine, not the Bot (issue #8718): landing it
    // pins the header's hash on false verdicts, and nothing replays them until
    // the Bot next changes. Unpushed, the hash stays late: the next run sweeps.
    const poolLosses = sweepPoolLosses(swept.cards);
    if (poolLosses > SWEEP_POOL_LOSS_TOLERANCE) {
        complain(
            `${head.slice(0, 10)}: the sweep's worker pool lost ${poolLosses} card(s) (tolerance ${SWEEP_POOL_LOSS_TOLERANCE}) — not landing it, the header's Bot hash stays late`
        );
        return 1;
    }
    const acknowledged = acknowledgedRegressions();
    let outcome = botReplayOutcome(before.cards, swept.cards, acknowledged);
    if (outcome.lost.length > 0) {
        fileRegression({
            sha: head,
            headerBotHash,
            treeBotHash,
            lost: outcome.lost,
            dryRun,
        });
        return 0;
    }

    for (let moves = 0; moves <= MAX_TIP_MOVES; moves++) {
        const remoteTip = fetchedBaseTip();
        if (remoteTip === null) return 1;
        if (remoteTip !== head) {
            if (dryRun) {
                say(
                    `${BASE_BRANCH} moved to ${remoteTip.slice(0, 10)} — dry run, the verdicts would be re-applied over it; nothing moved, nothing committed`
                );
                return 0;
            }
            const tipBefore = lockfileAt(remoteTip);
            if (tipBefore === null) return 1;
            if (!moveToTip(head, remoteTip, swept)) return 1;
            head = remoteTip;
            swept = readLockfile();
            outcome = botReplayOutcome(
                tipBefore.cards,
                swept.cards,
                acknowledged
            );
            if (outcome.lost.length > 0) {
                fileRegression({
                    sha: head,
                    headerBotHash,
                    treeBotHash,
                    lost: outcome.lost,
                    dryRun,
                });
                return 0;
            }
        }
        if (outcome.gained.length > 0) {
            say(
                `${outcome.gained.length} card(s) newly \`ready\` under this Bot — indexing their printings`
            );
            if (
                !generate(
                    "oracle:index",
                    ["scripts/oracle-index-backfill.ts"],
                    INDEX_WALL_MS
                )
            )
                return 1;
        }
        const unpacked = catalogueFingerprint();
        if (!packCatalogue()) return 1;
        // A replay that moved the pool (a card in or out of `ready`) refits:
        // the committed weights stay the fit of the committed catalogue
        // (issue #9915). A failed refit is put back to HEAD; the commit
        // still lands and the exit says it, as on the write path.
        const refitted = catalogueFingerprint() === unpacked || refit();
        const refitExit = (code: number): number =>
            refitted || code !== 0 ? code : 1;
        const found = entries(BOT_REPLAY_PATHS);
        if (found === null) return 1;
        const plan2 = derivePlan(found, BOT_REPLAY_PATHS);
        if (plan2.kind === "no-op") {
            // Cannot happen with a moved header hash, but never push an empty commit.
            say(
                `${head.slice(0, 10)}: the sweep changed nothing — nothing to commit`
            );
            return 0;
        }
        say(
            `${head.slice(0, 10)}: replayed, header → ${swept.header.botHash.slice(0, 19)}: ${plan2.paths.join(", ")}${dryRun ? " — dry run, nothing committed" : ""}`
        );
        if (dryRun) return 0;
        const pushed = commitAndPush(
            head,
            plan2.paths,
            BOT_REPLAY_COMMIT_SUBJECT
        );
        if (pushed.outcome === "failed") {
            // The sweep is not lost with the push (ADR 0159): its lockfile
            // is the run's artifact, and the lateness is an issue now — the
            // next run sweeps again, as health never waits on it.
            const kept = keepSweepArtifact();
            say(
                kept === null
                    ? "the swept lockfile stays on disk — not in a job, no artifact"
                    : `the swept lockfile is kept for the run's artifact: ${kept}`
            );
            fileDerivedLate({
                sha: head,
                kind: "bot-hash",
                why: `the replay swept ${head.slice(0, 10)} and its push failed`,
                sinceMs: lateSinceMs("bot-hash", headerBotHash),
                headerBotHash,
                treeBotHash,
                pushFailure: pushed.why,
            });
            return pushed.code;
        }
        if (pushed.outcome !== "coalesced") return refitExit(pushed.code);
        say(
            `re-applying the sweep over the moved tip (${moves + 1}/${MAX_TIP_MOVES})`
        );
    }
    say(
        `${BASE_BRANCH} moved ${MAX_TIP_MOVES} times under the replay — giving the sweep up; the next run sweeps again`
    );
    return 0;
}

if (import.meta.main) {
    const argv = process.argv.slice(2);
    if (argv.includes("--fresh")) {
        const f = freshness();
        if (f.fresh) {
            say("this tree is derived-fresh");
            process.exit(0);
        }
        console.error(derivedStaleLine(f.why));
        process.exit(1);
    }
    if (argv.includes("--settled"))
        process.exit(settled(argv.includes("--no-file")));
    if (argv.includes("--replay-bot")) {
        process.exit(replayBot(argv.includes("--dry-run")));
    }
    if (argv.includes("--check")) process.exit(write(true, true));
    process.exit(write(argv.includes("--dry-run")));
}
