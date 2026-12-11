#!/usr/bin/env bun
/**
 * The full health gate for a branch tip (ADR 0110, re-homed by ADR 0116).
 *
 * `land` runs the LANE gate only; `bun run release` runs this script on the
 * base branch tip before fast-forwarding the release branch, `health.yml`
 * runs it on a schedule (ADR 0156 §4), and `bun run health` runs it by hand. It runs the FULL gate
 * (`HEALTH_SCRIPTS` in `lib/health-step.ts`: `check:all`, the derived Op census
 * `check:gaps`, the Coverage Invariant `check:targets`, the test-suite
 * hygiene census `check:test-hygiene`, all three test suites, and — under
 * `--release`, which `release` passes, and only then — the browser step
 * `check:game-download`: a batch run owes none (issue #5378)) against the
 * merged tip, in a throwaway worktree. No run walks `check:ui --all` (issue
 * #6143): the every-surface walk is a command the owner runs by hand. It
 * leaves a durable verdict in `.claude/telemetry/health/`:
 *
 *   - `last.json`  — { sha, status: running|green|red|infra, startedAt, finishedAt, log }
 *   - `RED`        — marker file, present iff the last completed run was red.
 *                    `land` warns when it exists; `bun run health:status`
 *                    prints the details. Fix-forward, then the next green run
 *                    removes it.
 *
 * A step that failed while the machine was asleep (`lib/health-verdict.ts`) is `infra`: recorded, exit 1, but no `RED` marker written and
 * none cleared — the tip is unproven, not red, and the next run re-gates it.
 * So is a browser step that found the Convex deployment down (its own exit
 * code, ) — and a run that owes one and whose PREFLIGHT finds it
 * down records `infra` at step `preflight:convex` before any gate runs, in
 * seconds rather than after ~40 minutes of gates. Health never STARTS the
 * backend: the AFK loop's `convex:ensure` does. So is a browser
 * step the environment cut short (a fatal exit, or every failing row
 * `INFRA`): `last.json` names the two halves, `offline` and `browser`. One the
 * tree failed is RED.
 *
 * THE BROWSER HALF (issue #6143). `splitHealthGates` cuts the offline
 * gates from the browser steps. Only `--release` runs the browser steps:
 * after the offline gates, off the heavy mutex (their environment scrubs any
 * hold), in their own worktree. A tip whose offline half already stands GREEN
 * — batch health's record, the store's, or a run whose browser step failed
 * — runs ONLY them (`browserStepsOwed`).
 *
 * Deduplicated by sha: a tip that is already green, or already being gated
 * (a `running` record younger than 90 minutes), is not re-gated — so N
 * quick successive lands cost ONE health run on the final tip. Under
 * `--under-lock` (the cadence's waiter) a RED or INFRA tip is not re-gated
 * either; by hand it is (`gateSkipReason`, ).
 *
 * The gate runs in its own worktree at the tip, never in the primary
 * checkout's working tree (which may hold anything), and with
 * TOLARIA_GATE_HELD scrubbed so it queues on the machine mutex like any
 * other heavy gate instead of inheriting `land`'s already-released hold.
 *
 * `--branch=<name>` picks the tip to gate (default: the base branch from
 * tolaria.config.json). `--status` prints the last verdict plus a
 * stale-worktree report (worktrees whose branch is merged into the base —
 * the corpses policy of ADR 0110). `--under-lock` says the CALLER already
 * holds the heavy mutex for the OFFLINE gates and they must pass through it
 * rather than each queue for it — what a caller passes under a single
 * `gate.ts yield` acquisition (ADR 0136 §6); `release` never does. It is
 * refused beside `--release`: a hold is never carried into a browser step.
 *
 * Each step reports to the terminal while it runs — start and
 * end lines, the gate's `[gate]` mutex-wait lines live, a liveness line while
 * a step is long — and the per-sha log still receives the full child output.
 * `lib/health-step.ts` owns that.
 *
 * The Bot Findings refresh (`bot:reach`, `seed:bot-findings`, `gaps:sync`)
 * and the blade robustness audit are NOT part of this run: they keep a view
 * of the Bot fresh and prove nothing about the tree, so
 * `bun run health:nightly` (`scripts/health-nightly.ts`, a cron entry point)
 * runs the refresh nightly and the audit weekly. Held-out pick agreement is
 * run by hand after `verdicts:promote`. Nor is
 * `check:convex-heap`, a capacity report run by hand (`bun run maintenance`).
 * The offline phase is `worktree:init`, `check:all`, the cheap guards, `test`.
 *
 * JOB RUNS (, `lib/health-verdict-job.ts`). `--scheduled` is
 * `health.yml`'s two-hourly run on a `lane` runner, from the job's worktree
 * of the primary checkout (the one linked worktree health accepts); it
 * re-gates an INFRA only with `--retry-infra` and never a tip the store holds
 * a RED for. `--early` is `health-early.yml`'s run on a GitHub-hosted runner
 * after a batch of merges: the same offline gate minus the committed-corpus
 * tests, so only its RED reaches the store — and its `test` step runs every
 * suite without bail (`healthStepCommand`), so that RED names
 * every failing file. A RED of either goes through the
 * ladder (`scripts/health-bisect.ts`): a fresh run, then the bisect.
 *
 * Zero imports beyond node builtins, `lib/branches.ts`, `lib/health-step.ts`,
 * `lib/health-verdict.ts`, `lib/convex-reachable.ts`,
 * `lib/deployment-skew.ts` (builtins),
 * `lib/health-robustness-audit.ts` (its record, for `--status`), `lib/test-headroom.ts` (builtins), and
 * through `lib/health-verdict.ts` the
 * `ui-gate/infra-verdict.ts` (builtins and `lib/convex-reachable.ts`),
 * `lib/health-verdict-job.ts` and `lib/corpus-exclusion.ts` (builtins) — same
 * constraint as bootstrap-worktree.
 */

/*
 * THE DERIVED STATE (ADR 0157 § Option 1b, "Health"). After the
 * worktree's bootstrap and before any gate, a batch run asks `derive:sync
 * --settled` whether the tip's lockfile header hashes and `data/catalogue/*`
 * are what the tree generates — a compile on the pinned corpus, seconds. A
 * stale tip younger than `DERIVED_GRACE_MS` (one housekeeping period) is
 * `pending`: nothing gated, `last.json` says so, no verdict stored, exit 0 —
 * `derive:sync`'s commit brings the tip health gates next. Stale past the
 * grace is RED at step `derive:sync` (`derivedTipVerdict`,
 * `lib/health-step.ts`). The tip's Bot-play verdicts (ADR 0158 § 2b: a
 * `ready` row without a verdict for the definition the tip compiles, the
 * header's Bot hash not the tree's) are NOT a freshness (ADR 0159, issue
 * #6990): a maintenance job late with them is a `derived: stale since …`
 * line on the GREEN record (`last.json`'s `derivedLate`) and, past the
 * grace, an issue `--settled` files — never `pending`, never RED. Health
 * judges the tree; the lockfile's Bot state says whether a job caught up.
 * `release` asks too (ADR 0157 Amendment I, issue #7144): a stale tip is
 * `pending` or RED at `derive:sync` there exactly as in a batch run, so a
 * derive commit still due is never a RED at `check:all`, and a `pending`
 * release promotes nothing — only a derived-fresh tip is released.
 *
 * `last.json`'s `status` gains `pending` for it.
 *
 * THE REPAIR PROOF (issue #7657, ADR 0156 Amendment V, ADR 0159 § 5). A tip
 * that merges a DECLARED REPAIR of the standing RED — a first-parent commit
 * since the RED whose PR closes one of the pivot's repair issues
 * (`tipMergesDeclaredRepair`, `lib/health-repair-proof.ts`) — is judged by
 * the RED's own evidence: after the bootstrap, instead of the full gate, the
 * run executes the RED's failing files, then every health step the RED's run
 * never reached (`repairProofPlan`: `test`'s later suites, the steps after
 * the failed one), and writes GREEN when all pass, with `repair: failing
 * files + N unreached steps green` as the verdict's step. The steps the
 * RED's run passed on the RED tip are not re-run; a RED a GitHub-hosted run
 * wrote adds the corpus tests it skipped. A failing step is RED with the
 * usual evidence. Fail closed: a RED naming no failing file (a step
 * failure), a tip not descending from the RED, an unreadable fact → the full
 * gate. Not under `--release` (ADR 0116: the release re-proves the exact tip
 * whole), not in an early run (it writes no GREEN), not under `--full`.
 * Such a GREEN is GREEN for the lineage and not the full gate: the next
 * batch gate re-gates the tip whole (`gateSkipReason`), as does `release`.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { BASE_BRANCH, ORIGIN_BASE, RELEASE_BRANCH } from "./lib/branches";
import {
    describeAuditRecord,
    readAuditRecord,
    sharedAuditStore,
    type AuditRecord,
} from "./lib/health-robustness-audit";
import {
    retryNote,
    runStepWithRetry,
    type RetryCause,
} from "./lib/health-retry";
import {
    healthGateEnv,
    healthStepArgs,
    healthStepCommand,
    runHealthStep,
    splitHealthGates,
    HEALTH_SCRIPTS,
    WORKTREE_BOOTSTRAP,
    type HealthStep,
    derivePredicateAnswer,
    DERIVED_GRACE_MS,
    brokenPredicateVerdict,
    derivedTipVerdict,
    queuedHousekeeping,
} from "./lib/health-step";
import {
    DERIVE_STEP,
    convexPreflight,
    INFRA_REMEDY,
    infraCause,
    PREFLIGHT_CONVEX_STEP,
    PREFLIGHT_SKEW_STEP,
    readLastSleepAt,
    recordInfra,
    type BrowserStepsState,
    type HealthStatus,
    type InfraCause,
} from "./lib/health-verdict";
import { reachable, readEnvLocal } from "./lib/convex-reachable";
import { readDeploymentSkew } from "./lib/deployment-skew";
import { buildEvidence, evidenceSummary } from "./lib/health-evidence";
import { inheritedClass } from "./lib/health-ladder";
import {
    corpusTestFiles,
    fileMovesBetween,
    repairProofCommands,
    repairProofNote,
    repairProofPlan,
    resolveMovedFiles,
    runRepairProof,
    tipMergesDeclaredRepair,
    type ProofPlan,
} from "./lib/health-repair-proof";
import {
    evidenceStore,
    lineageLabel,
    lineageRedStands,
    machineName,
    readVerdictLineage,
    verdictAgeMs,
    verdictStore,
    type Verdict,
} from "./lib/health-verdict-store";
import { publishRunMarker } from "./lib/health-pivot";
import {
    browserStepsOwed,
    gateSkipReason,
    infraRetryOwed,
    releaseInFlightSkip,
} from "./lib/health-gate-skip";
import {
    appendFileSync,
    existsSync,
    mkdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
    DURATIONS_ENV,
    headroomLine,
    readDurations,
    RUN_FILE,
} from "./lib/test-headroom";
import { corpusExcluded, refuseCorpusExclusion } from "./lib/corpus-exclusion";
import {
    clearDeferredRed,
    DEFERRED_RED_FILE,
    defersRed,
    earlyRunRefusal,
    healthRunMode,
    inJobWorktree,
    readDeferredRed,
    storesVerdict,
    unattendedSkip,
    writeDeferredRed,
    type HealthRunMode,
} from "./lib/health-verdict-job";

const HEALTH_DIR = ".claude/telemetry/health";
const STALE_RUNNING_MS = 90 * 60 * 1000;
/** Per-sha test durations under `HEALTH_DIR` (issue #5484). */
const DURATIONS_DIR = "durations";

interface LastRun {
    sha: string;
    status: HealthStatus;
    startedAt: string;
    finishedAt?: string;
    failedStep?: string;
    log?: string;
    /** `red` only: the failing test files (`failedTestFiles`) — what a
     *  repair's lane must run before the lineage turns AMBER (issue #5462). */
    tests?: string[];
    /** `red` only: the failure's kind (`FailureKind`, issue #5589). */
    failure?: string;
    /** `red` only: where the evidence was published — the pivot's URL, or
     *  the local file on the file backend (issue #5589). */
    evidence?: string;
    /** The vitest projects a failed `test` step re-ran once (issue #5461):
     *  on a `green` the flake the retry absorbed, on a `red` what failed
     *  twice. `health:status` prints it. */
    retried?: string[];
    /** Set with `retried` (issue #5484): what the first failure was — a
     *  `timeout` that passed on the retry is a near-miss on its budget. */
    retryCause?: RetryCause;
    /** `red` only, never with `retried`: why the failed step was not re-run
     *  (issue #5939) — the evidence names it. */
    retryRefused?: string;
    /** `red` only, with `retried`: the retry failed tests the first run never
     *  failed (issue #8916) — the RED stands on the first run's failures. */
    retryBroken?: string;
    /** `infra` only: why, and what to do (`INFRA_REMEDY`). */
    infraCause?: InfraCause;
    reason?: string;
    /** The two halves of the verdict, each named on its own (issue #4962):
     *  the offline gates, and the release-only browser steps (issue #6143). */
    offline?: "green" | "red" | "infra";
    browser?: BrowserStepsState;
    /** `running` only: when the browser steps began, after the offline gates
     *  (`healthRunInFlight` counts from it). */
    phaseStartedAt?: string;
    /** The branch the tip was read from. */
    branch?: string;
    /** `green` only (ADR 0159): a maintenance job is late with the tip's
     *  Bot state — `derive:sync --settled`'s late line, the reason and
     *  since when. Reported, never a verdict. */
    derivedLate?: string;
    /** `green` only (issue #7657): earned by a repair proof, not the full
     *  gate — `repairNote` says what ran. The next batch gate and `release`
     *  gate the tip whole (`gateSkipReason`, `releaseDecision`). */
    proof?: "repair";
    repairNote?: string;
    /** `running` only: a `--release` run's record, which `release` reads back
     *  after the gate — no other run replaces it while it is live
     *  (`releaseInFlightSkip`, issue #12398). */
    release?: boolean;
}

function git(args: string[], cwd: string): string {
    const r = spawnSync("git", args, { encoding: "utf8", cwd });
    if (r.status !== 0)
        throw new Error(`git ${args.join(" ")} failed: ${r.stderr.trim()}`);
    return r.stdout.trim();
}

/** Primary checkout dir, or null when cwd already is it (same test as
 *  bootstrap-worktree.ts: `--git-common-dir` is relative in the primary). */
function primaryCheckout(cwd: string): string | null {
    const common = git(["rev-parse", "--git-common-dir"], cwd);
    if (!common.startsWith("/")) return null;
    return dirname(resolve(common));
}

/** The verdict the shared store holds for `sha`; an unreadable store reads as
 *  none (the local record still decides), loudly. */
function readStoredVerdict(root: string, sha: string): Verdict | null {
    try {
        return verdictStore(root).read(sha);
    } catch (e) {
        console.error(
            `health-main: the verdict store could not be read — ${(e as Error).message}`
        );
        return null;
    }
}

function readLast(dir: string): LastRun | null {
    try {
        return JSON.parse(
            readFileSync(join(dir, "last.json"), "utf8")
        ) as LastRun;
    } catch {
        return null;
    }
}

function writeLast(dir: string, run: LastRun): void {
    writeFileSync(join(dir, "last.json"), JSON.stringify(run, null, 2));
}

/** Worktrees whose checked-out branch is already merged into origin/main —
 *  the corpses `land`'s teardown missed (killed passes, abandoned batches). */
function staleWorktrees(cwd: string): string[] {
    const out = git(["worktree", "list", "--porcelain"], cwd);
    const stale: string[] = [];
    let path = "";
    for (const line of out.split("\n")) {
        if (line.startsWith("worktree ")) path = line.slice(9);
        if (line.startsWith("branch refs/heads/")) {
            const branch = line.slice(18);
            if (branch === BASE_BRANCH || branch === RELEASE_BRANCH) continue;
            // A freshly-created branch still AT the main tip is trivially an
            // ancestor — that is "not yet worked", not a corpse.
            let atTip = false;
            try {
                atTip =
                    git(["rev-parse", branch], cwd) ===
                    git(["rev-parse", ORIGIN_BASE], cwd);
            } catch {
                // unreadable ref — fall through to the ancestor check
            }
            if (atTip) continue;
            const merged =
                spawnSync(
                    "git",
                    ["merge-base", "--is-ancestor", branch, ORIGIN_BASE],
                    { cwd }
                ).status === 0;
            if (merged) stale.push(`${path} [${branch}]`);
        }
    }
    return stale;
}

/**
 * `health:status --json` (issue #5462): the store's lineage as ONE line of
 * flat JSON, for a shell driver to read with `sed`. Exit 0 whenever the
 * store answered — the verdict is in `lineage`, not in the exit code — and 2
 * when it could not be read (`error`), which the loop reports and survives.
 */
function statusJson(root: string): never {
    const lineage = readVerdictLineage(() => verdictStore(root));
    const v = lineage.verdict;
    const line: Record<string, string | number | null> = {
        lineage: lineage.kind,
        sha: v?.sha ?? null,
        status: v?.status ?? null,
        step: v?.step ?? null,
        machine: v?.machine ?? null,
        log: v?.log ?? null,
        failure: v?.failure ?? null,
        tests: v?.tests?.join(",") ?? null,
        reason: v?.reason ?? null,
        ageMs: verdictAgeMs(v, Date.now()),
        error: lineage.error ?? null,
    };
    // One line, flat, quotes stripped from values: `sed` reads it.
    for (const [k, val] of Object.entries(line))
        if (typeof val === "string") line[k] = val.replace(/["\\\n]/g, " ");
    console.log(JSON.stringify(line));
    process.exit(lineage.error ? 2 : 0);
}

/**
 * The RED's evidence, read from the PIVOT (issue #5589) — never from a
 * `log` path, which names a file on the machine that ran the gate. `full`
 * prints the whole body (`health:status --evidence`, what `/health-fix`
 * § 0 reads); otherwise its summary.
 */
function printEvidence(root: string, sha: string, full: boolean): boolean {
    let body: string | null = null;
    try {
        body = evidenceStore(root).read(sha);
    } catch (err) {
        console.log(`  evidence: UNREADABLE — ${String(err)}`);
        return false;
    }
    if (body === null) {
        console.log(
            `  evidence: none published for ${sha.slice(0, 8)} (a RED written before issue #5589, or a publish that failed — health-main's output says)`
        );
        return false;
    }
    if (full) console.log(body);
    else
        console.log(
            `${evidenceSummary(body)
                .split("\n")
                .map((l) => `  ${l}`)
                .join(
                    "\n"
                )}\n  full evidence: bun run health:status --evidence ${sha.slice(0, 12)}`
        );
    return true;
}

/** `health:status --evidence [sha]`: the standing RED's evidence (or the
 *  named sha's), whole. Exit 0 when printed, 1 when there is none. */
function evidence(root: string): never {
    const i = process.argv.indexOf("--evidence");
    const arg = process.argv[i + 1];
    let sha = arg && !arg.startsWith("-") ? arg : undefined;
    if (sha === undefined) {
        const lineage = readVerdictLineage(() => verdictStore(root));
        if (lineage.error) {
            console.error(
                `health:status: the verdict store could not be read — ${lineage.error}`
            );
            process.exit(2);
        }
        if (!lineage.verdict || lineage.verdict.status !== "red") {
            console.error(
                `health:status: no RED stands (${lineage.kind}) — name a sha: --evidence <sha>`
            );
            process.exit(1);
        }
        sha = lineage.verdict.sha;
    } else if (sha.length < 40) {
        const r = spawnSync("git", ["rev-parse", sha], {
            cwd: root,
            encoding: "utf8",
        });
        if (r.status === 0) sha = r.stdout.trim();
    }
    process.exit(printEvidence(root, sha, true) ? 0 : 1);
}

function status(root: string): never {
    if (process.argv.includes("--json")) statusJson(root);
    if (process.argv.includes("--evidence")) evidence(root);
    const dir = join(root, HEALTH_DIR);
    const last = readLast(dir);
    const lineage = readVerdictLineage(() => verdictStore(root));
    const red = lineageRedStands(lineage.kind);
    console.log("health:status —", root);
    console.log(
        `  verdict store: ${lineage.error ? `UNREADABLE — ${lineage.error}` : `${lineageLabel(lineage.kind)}${lineage.verdict ? ` @ ${lineage.verdict.sha.slice(0, 8)}${lineage.verdict.machine ? ` (${lineage.verdict.machine})` : ""}` : ""}`}`
    );
    if (red && lineage.verdict) {
        const v = lineage.verdict;
        console.log(
            `  RED: ${v.step ?? "unknown step"}${v.failure ? ` — ${v.failure}` : ""}${v.tests?.length ? ` — ${v.tests.join(", ")}` : ""}`
        );
        printEvidence(root, v.sha, false);
    }
    if (!last) console.log("  no health run recorded yet");
    else
        console.log(
            `  last: ${last.status.toUpperCase()} @ ${last.sha.slice(0, 8)} (started ${last.startedAt}${last.finishedAt ? `, finished ${last.finishedAt}` : ""})${last.failedStep ? ` — failed at ${last.failedStep}` : ""}${last.repairNote ? ` — ${last.repairNote} (a repair proof, not the full gate; issue #7657)` : ""}${last.retried ? `\n  retry: ${retryNote("test", last.retried, last.retryCause)} — ${retryOutcome(last)}` : ""}${last.reason ? `\n  why:  ${last.reason}` : ""}${last.log ? `\n  log:  ${last.log}` : ""}`
        );
    // The two halves, each on its own (issue #4962): a browser step the
    // environment cut short says so instead of hiding inside the run's
    // single status.
    if (last)
        console.log(
            `  offline: ${last.offline ?? "unrecorded"} · browser: ${last.browser ?? "unrecorded"}`
        );
    printAuditRecord(root, dir);
    const stale = staleWorktrees(root);
    if (stale.length > 0) {
        console.log(
            `  stale worktrees (branch merged — remove with 'bun run wt:gc'):`
        );
        for (const s of stale) console.log(`    · ${s}`);
    }
    process.exit(red ? 1 : 0);
}

/** The blade audit's SHARED record (issue #9294): the newest audit on any
 *  machine. Its pid is checked only on the machine that ran it. */
function printAuditRecord(root: string, dir: string): void {
    let audit: AuditRecord | null;
    try {
        audit = readAuditRecord(sharedAuditStore(root), dir).record;
    } catch (err) {
        console.log(
            `  blade audit: shared record UNREADABLE — ${(err as Error).message.split("\n")[0]}`
        );
        return;
    }
    if (!audit) return;
    const local = audit.machine === undefined || audit.machine === hostname();
    console.log(
        `  blade audit: ${describeAuditRecord(audit, !local || pidAlive(audit.pid))}`
    );
}

function pidAlive(pid: number | undefined): boolean {
    if (pid === undefined) return true;
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

/** The flag `release` passes: this run owes the browser steps (issue
 *  #6143). */
const RELEASE_FLAG = "--release";
/** `release --sha=<sha>`: the sha a release gates instead of the tip (issue
 *  #12398). */
const SHA_FLAG = "--sha=";

/** By hand: the full gate on a declared repair's tip, never the repair
 *  proof (issue #7657). */
const FULL_FLAG = "--full";

/** Flags of the automated walk, retired by issue #6143: refused rather than
 *  silently read as a batch run that walks nothing. */
function retiredFlag(argv: readonly string[]): string | undefined {
    return argv.find((a) => a === "--ui-all" || a.startsWith("--phase="));
}

/** What a run's verdict record needs to know about the run. */
interface RunCtx {
    root: string;
    dir: string;
    branch: string;
    tip: string;
    startedAt: string;
    logPath: string;
    /** The record as it stood BEFORE this run's `running` record replaced
     *  it — what an infra verdict may have to keep (`infraRecordToKeep`). */
    previous: LastRun | null;
    /** The projects the offline `test` step re-ran once (issue #5461), and
     *  what their first failure was (issue #5484). */
    retry?: RetryFields;
    /** A job run (`lib/health-verdict-job.ts`, issue #5645): `early` writes
     *  only its RED to the store. Absent: `default`. */
    mode?: HealthRunMode;
    /** The tip's Bot state is a maintenance job's to catch up on (ADR
     *  0159): rides onto the GREEN record and its line. */
    derivedLate?: string;
}

/** The retry half of a record (issues #5461, #5484, #5939). */
type RetryFields = Pick<
    LastRun,
    "retried" | "retryCause" | "retryRefused" | "retryBroken"
>;

/** What `health:status` says of a retried step. */
function retryOutcome(last: LastRun): string {
    if (last.status !== "green")
        return last.retryBroken
            ? `retry broken — ${last.retryBroken}`
            : "failed twice";
    return last.retryCause === "timeout"
        ? "timed out once, passed on the re-run (a near-miss on its testTimeout — see the log's headroom: line)"
        : "failed once, passed on the re-run (a flake)";
}

/** This run's per-test durations directory, emptied: a re-gated sha must not
 *  mix two runs' measurements (issue #5484). */
function freshDurationsDir(dir: string, tip: string): string {
    const d = join(dir, DURATIONS_DIR, tip.slice(0, 12));
    rmSync(d, { recursive: true, force: true });
    mkdirSync(d, { recursive: true });
    return d;
}

/**
 * Test timeout headroom (issue #5484), ADVISORY: seals the run's durations
 * for `telemetry:ingest` (`RUN_FILE`) and, when a test ran above
 * `HEADROOM_THRESHOLD` of its `testTimeout`, ends the log with the
 * `headroom:` line. The verdict is decided from the steps' exits before and
 * after this, never from it — and this never throws.
 */
function reportHeadroom(durDir: string, logPath: string): void {
    try {
        writeFileSync(
            join(durDir, RUN_FILE),
            JSON.stringify({
                machine: machineName(),
                ts: Math.floor(Date.now() / 1000),
            })
        );
        const line = headroomLine(readDurations(durDir));
        if (line === null) return;
        appendFileSync(logPath, `${line}\n`);
        console.log(`health-main: ${line}`);
    } catch (err) {
        console.error(
            `health-main: headroom not reported (advisory) — ${String(err)}`
        );
    }
}

/**
 * The verdict, through the store `tolaria.config.json` selects (issue
 * #5462): the `RED` / `AMBER` markers on the file backend, a commit status on
 * the github one. `last.json` above stays this run's own record either way.
 * Never fatal: the local record is already written, and a store GitHub could
 * not take is reported, not allowed to turn a verdict into a crash.
 */
function publishVerdict(
    ctx: RunCtx,
    verdict: Omit<Verdict, "machine" | "at">
): void {
    if (!storesVerdict(ctx.mode ?? "default", verdict.status as HealthStatus)) {
        console.log(
            `health-main: early run — ${String(verdict.status).toUpperCase()} stays in this runner's record, never the store (it skipped the corpus tests)`
        );
        return;
    }
    const stamped = {
        ...verdict,
        machine: machineName(),
        at: new Date().toISOString(),
    };
    if (verdict.status === "red" && defersRed(ctx.mode ?? "default")) {
        // One store write per run (issue #6986): the ladder, next in the
        // job, writes GREEN when its fresh run does not reproduce this RED,
        // else this RED.
        writeDeferredRed(ctx.dir, { ...stamped, status: "red" });
        console.log(
            `health-main: scheduled run — the RED waits for the ladder's fresh run (${DEFERRED_RED_FILE}), the store takes one verdict`
        );
        return;
    }
    try {
        const out = verdictStore(ctx.root, { branch: ctx.branch }).write(
            stamped
        );
        if (!out.written)
            console.error(
                `health-main: verdict store kept its record — ${out.reason}`
            );
    } catch (err) {
        console.error(
            `health-main: the verdict store could not be written — ${String(err)}`
        );
    }
}

/**
 * A held RED its ladder never settled (the ladder step killed, a job
 * cancelled) goes to the store before this run replaces `last.json`, the
 * record the ladder finds it by (issue #6986): a RED is never lost to a
 * dead job, only delayed. Not over a verdict the store already holds for
 * that sha. Never fatal.
 */
function flushDeferredRed(root: string, dir: string, branch: string): void {
    const red = readDeferredRed(dir);
    if (red === null) return;
    try {
        const store = verdictStore(root, { branch });
        if (store.read(red.sha) === null) {
            store.write(red as unknown as Verdict);
            console.error(
                `health-main: the held RED @ ${red.sha.slice(0, 8)} was never settled by its ladder — written to the store now`
            );
        }
        clearDeferredRed(dir);
    } catch (err) {
        console.error(
            `health-main: the held RED could not be written — ${String(err)}`
        );
    }
}

function finishInfra(
    ctx: RunCtx,
    cause: InfraCause,
    failedStep: string,
    log: string | undefined,
    halves: Pick<LastRun, "offline" | "browser">
): never {
    recordInfra<LastRun>({
        dir: ctx.dir,
        infra: {
            sha: ctx.tip,
            status: "infra",
            startedAt: ctx.startedAt,
            finishedAt: new Date().toISOString(),
            failedStep,
            infraCause: cause,
            reason: INFRA_REMEDY[cause],
            ...halves,
            ...(log ? { log } : {}),
        },
        previous: ctx.previous,
        // A RED stands on the store (`readVerdictLineage` is total: an
        // unreadable store reads as none, and the infra record is written).
        redMarkerStanding: lineageRedStands(
            readVerdictLineage(() =>
                verdictStore(ctx.root, { branch: ctx.branch })
            ).kind
        ),
    });
    publishVerdict(ctx, {
        sha: ctx.tip,
        status: "infra",
        step: failedStep,
        reason: INFRA_REMEDY[cause],
        ...(log ? { log } : {}),
    });
    console.error(
        `health-main: INFRA @ ${ctx.tip.slice(0, 8)} at ${failedStep} — ${INFRA_REMEDY[cause]}${log ? ` — ${log}` : ""}`
    );
    process.exit(1);
}

/** What the failed step printed — the evidence's raw material. */
interface FailedOutput {
    output: string;
    status: number | null;
    signal: string | null;
}

/**
 * Publishes the RED's evidence on the pivot (issue #5589) and returns what
 * the verdict carries: the failing files, the failure's kind, and the
 * pointer the OTHER machine can read. Never fatal: evidence that could not
 * be published leaves the kind and the files in the verdict, and the local
 * log as its pointer, as before.
 */
function publishEvidence(
    ctx: RunCtx,
    step: string,
    failed: FailedOutput,
    retry?: RetryFields
): {
    tests: string[];
    failure: string;
    pointer: string;
    /** The body as published; null when the store did not take it. */
    published: string | null;
} {
    const ev = buildEvidence({
        sha: ctx.tip,
        step,
        machine: machineName(),
        logPath: ctx.logPath,
        ...failed,
        retried: retry?.retried,
        retryCause: retry?.retryCause,
        retryRefused: retry?.retryRefused,
        retryBroken: retry?.retryBroken,
        at: new Date().toISOString(),
    });
    let pointer = ctx.logPath;
    let published: string | null = null;
    try {
        pointer = evidenceStore(ctx.root).publish(ctx.tip, ev.body);
        published = ev.body;
    } catch (err) {
        console.error(
            `health-main: the RED evidence could not be published — ${String(err)}`
        );
    }
    console.error(evidenceSummary(ev.body));
    return { tests: ev.files, failure: ev.kind, pointer, published };
}

function finishRed(
    ctx: RunCtx,
    failedStep: string,
    halves: Pick<LastRun, "offline" | "browser">,
    failed: FailedOutput,
    retry?: RetryFields,
    /** A RED a repair proof run found (issue #7657): marked on the store, so
     *  the next repair's proof never trusts the steps this run skipped. */
    proof?: "repair"
): never {
    const ev = publishEvidence(ctx, failedStep, failed, retry);
    const tests = ev.tests;
    if (retry?.retried)
        failedStep = retryNote(failedStep, retry.retried, retry.retryCause);
    writeLast(ctx.dir, {
        sha: ctx.tip,
        status: "red",
        startedAt: ctx.startedAt,
        finishedAt: new Date().toISOString(),
        failedStep,
        log: ctx.logPath,
        ...(tests.length > 0 ? { tests } : {}),
        failure: ev.failure,
        evidence: ev.pointer,
        ...retry,
        ...halves,
        ...(proof ? { proof } : {}),
    });
    // The same names as a standing Contained RED: no new block (ADR 0163 §2).
    const redClass = inheritedClass({
        verdict: { step: failedStep, failure: ev.failure },
        evidence: ev.published,
        lineage: () =>
            readVerdictLineage(() =>
                verdictStore(ctx.root, { branch: ctx.branch })
            ),
        standingEvidence: (sha) => evidenceStore(ctx.root).read(sha),
    });
    publishVerdict(ctx, {
        sha: ctx.tip,
        status: "red",
        step: failedStep,
        // The pointer EITHER machine can read; the local path rides in the
        // evidence body (issue #5589).
        log: ev.pointer,
        failure: ev.failure,
        ...(tests.length > 0 ? { tests } : {}),
        ...(proof ? { proof } : {}),
        ...(redClass ? { redClass } : {}),
    });
    const lineage = readVerdictLineage(() =>
        verdictStore(ctx.root, { branch: ctx.branch })
    );
    if (lineage.kind === "second-red")
        console.error(
            "health-main: SECOND RED on this lineage — the repair did not hold (the loop stops and notifies)"
        );
    console.error(
        `health-main: RED @ ${ctx.tip.slice(0, 8)} (${failedStep}) — ${ctx.logPath}`
    );
    process.exit(1);
}

/**
 * The tip is derived-stale within `derive:sync`'s grace (ADR 0157, issue
 * #6248): nothing was gated, so nothing is proven — not green, not red, not
 * infra. Recorded here only (the store never learns of it, the `RED` marker
 * is neither written nor cleared); the next run re-judges the tip, and the
 * derive commit's push starts the run that gates its successor. Exit 0: a
 * job that waited is not a job that failed.
 */
function finishPending(ctx: RunCtx, reason: string): never {
    // Like an INFRA run it proves nothing, so while a RED stands the record
    // stays the red one the marker names (`infraRecordToKeep`): `health:fix`
    // reads `last.json` and refuses anything but RED.
    recordInfra<LastRun>({
        dir: ctx.dir,
        infra: {
            sha: ctx.tip,
            status: "pending",
            startedAt: ctx.startedAt,
            finishedAt: new Date().toISOString(),
            failedStep: DERIVE_STEP,
            reason,
            log: ctx.logPath,
            browser: "not run",
            branch: ctx.branch,
        },
        previous: ctx.previous,
        redMarkerStanding: lineageRedStands(
            readVerdictLineage(() =>
                verdictStore(ctx.root, { branch: ctx.branch })
            ).kind
        ),
    });
    console.log(
        `health-main: PENDING @ ${ctx.tip.slice(0, 8)} (${DERIVE_STEP}) — ${reason}`
    );
    process.exit(0);
}

/**
 * The queued `housekeeping` job, if any (issue #7855): read only for a tip
 * already stale, to name "never started" in the RED. A `gh` that fails reads
 * as none — the reason then falls back to the generic one.
 */
function readQueuedHousekeeping(root: string): string | null {
    try {
        // A run with `sync` or `seed` started reads `in_progress` while its
        // `housekeeping` still waits, so both statuses are listed.
        const list = ["queued", "in_progress"].flatMap(
            (status) =>
                JSON.parse(
                    execFileSync(
                        "gh",
                        [
                            "run",
                            "list",
                            "--workflow",
                            "post-merge.yml",
                            "--status",
                            status,
                            "--limit",
                            "10",
                            "--json",
                            "databaseId,createdAt",
                        ],
                        { cwd: root, encoding: "utf8", timeout: 60_000 }
                    )
                ) as { databaseId: number; createdAt: string }[]
        );
        const runs = list.map((r) => ({
            createdAt: r.createdAt,
            jobs: (
                JSON.parse(
                    execFileSync(
                        "gh",
                        ["run", "view", String(r.databaseId), "--json", "jobs"],
                        { cwd: root, encoding: "utf8", timeout: 60_000 }
                    )
                ) as { jobs: { name: string; status: string }[] }
            ).jobs,
        }));
        return queuedHousekeeping(runs, Date.now());
    } catch {
        return null;
    }
}

/**
 * `derive:sync --settled` on the bootstrapped worktree, judged against the
 * tip's committer time (`derivedTipVerdict`). Not `--fresh`, the
 * deployment's predicate: `--settled` also prints the late line when a
 * maintenance job owes the tip's Bot state (ADR 0159), which rides onto the
 * GREEN record. A run of the predicate that
 * fails for any reason reads as stale with that reason: an unjudged tip is
 * not a fresh one.
 */
function judgeDerivedTip(
    wt: string,
    tip: string,
    root: string,
    mode: HealthRunMode
): ReturnType<typeof derivedTipVerdict> {
    // A hosted `early` run holds no `issues:` permission (ADR 0159): it
    // reports the late line and never tries to file or close.
    const args = ["run", "derive:sync", "--settled"];
    if (mode === "early") args.push("--no-file");
    const startedAt = Date.now();
    const r = spawnSync("bun", args, {
        cwd: wt,
        encoding: "utf8",
        timeout: 10 * 60_000,
        killSignal: "SIGKILL",
    });
    const answer = derivePredicateAnswer({
        status: r.status,
        signal: r.signal,
        output: `${r.stdout ?? ""}${r.stderr ?? ""}`,
    });
    if (answer.kind === "broken")
        return brokenPredicateVerdict({
            why: answer.why,
            startedAt,
            lastSleepAt: readLastSleepAt(),
        });
    // The tip's committer time: every base commit is made at its landing —
    // the queue squashes, `derive:sync` / `gaps:sync` `commit-tree` — so it
    // is when the tip appeared, and the grace counts from there.
    const committedAtMs =
        Number(git(["log", "-1", "--format=%ct", tip], root)) * 1000;
    return derivedTipVerdict({
        stale: answer.kind === "stale" ? answer.why : null,
        // Only past the grace, where the RED names it: a young stale tip is
        // PENDING and uses no reason from `gh`.
        housekeepingQueued:
            answer.kind === "stale" &&
            Date.now() - committedAtMs >= DERIVED_GRACE_MS
                ? readQueuedHousekeeping(root)
                : null,
        late: answer.kind === "fresh" ? (answer.late ?? null) : null,
        committedAtMs,
        nowMs: Date.now(),
    });
}

function finishGreen(
    ctx: RunCtx,
    browser: BrowserStepsState,
    retry?: RetryFields,
    /** The repair proof's note (issue #7657): this GREEN ran the RED's
     *  failing files and the unreached steps, not the full gate. */
    proof?: string
): void {
    const note = retry?.retried
        ? retryNote("test", retry.retried, retry.retryCause)
        : undefined;
    writeLast(ctx.dir, {
        sha: ctx.tip,
        status: "green",
        startedAt: ctx.startedAt,
        finishedAt: new Date().toISOString(),
        log: ctx.logPath,
        offline: "green",
        browser,
        ...retry,
        ...(ctx.derivedLate ? { derivedLate: ctx.derivedLate } : {}),
        ...(proof ? { proof: "repair" as const, repairNote: proof } : {}),
    });
    publishVerdict(ctx, {
        sha: ctx.tip,
        status: "green",
        // The browser steps passed on this sha: `release` promotes on this
        // GREEN, never on one that ran none (issue #12398).
        ...(browser === "green" ? { browser: "green" as const } : {}),
        // The proof's note is the verdict's step (the flake path's shape):
        // `isRepairProofGreen` reads it on the store, and the `proof` field.
        ...(proof
            ? { step: proof, proof: "repair" as const }
            : note
              ? { step: note }
              : {}),
        log: ctx.logPath,
    });
    // The health gate IS the authoritative green record now (ADR 0110) —
    // an early run's GREEN is none (it skipped the corpus tests).
    if (ctx.mode !== "early")
        writeFileSync(
            join(ctx.root, ".claude/telemetry/green-sha"),
            `${ctx.tip}\n`
        );
    console.log(
        `health-main: GREEN @ ${ctx.tip.slice(0, 8)}${proof ? ` (${proof} — a repair proof, not the full gate: the next batch gate and release gate it whole; issue #7657)` : ""}${note ? ` (${note} — ${retry?.retryCause === "timeout" ? "a near-miss" : "a flake"}, see ${ctx.logPath})` : ""}`
    );
    // A late Bot state is reported, never judged (ADR 0159): the job that
    // owes it files its issue past the grace (`derive:sync --settled`).
    if (ctx.derivedLate)
        console.log(`health-main: derived: ${ctx.derivedLate}`);
}

/**
 * The release-only browser steps (`check:game-download`, issue #6143), in
 * their own worktree at the tip the offline gates proved, with no heavy-mutex
 * hold (issue #4962): each takes the browser lane itself. The verdict they
 * write is the run's ONE record — the offline half is already green when
 * this runs.
 */
async function runBrowserSteps(
    ctx: RunCtx,
    browser: readonly string[]
): Promise<void> {
    writeLast(ctx.dir, {
        sha: ctx.tip,
        status: "running",
        startedAt: ctx.startedAt,
        phaseStartedAt: new Date().toISOString(),
        branch: ctx.branch,
        offline: "green",
        browser: "running",
        // Only `--release` runs browser steps: this record is `release`'s.
        release: true,
        log: ctx.logPath,
    });
    // The deployment serves the PRIMARY checkout's convex/ tree (issue
    // #6132): one that is not the tip's would fail the browser steps on a
    // green tree. Seconds, before any worktree or browser.
    const skew = deploymentSkew(ctx);
    if (skew !== null) {
        console.error(`health-main: deployment skew — ${skew}`);
        finishInfra(ctx, "deployment-skew", PREFLIGHT_SKEW_STEP, ctx.logPath, {
            offline: "green",
            browser: "not run",
        });
    }
    // Never the caller's hold, whatever it passed: off the mutex.
    const env = healthGateEnv(process.env);
    const names = [WORKTREE_BOOTSTRAP, ...browser];
    const steps: HealthStep[] = names.map((name, i) => ({
        ordinal: i + 1,
        total: names.length,
        name,
        cmd: "bun",
        args: healthStepArgs(name),
    }));
    const wt = join(ctx.root, "..", `tolaria-health-browser-${process.pid}`);
    let failed:
        | { step: string; cause: InfraCause | null; out: FailedOutput }
        | undefined;
    let ran = false;
    let current = "worktree add";
    try {
        git(["worktree", "add", "--detach", wt, ctx.tip], ctx.root);
        for (const step of steps) {
            current = step.name;
            const stepStartedAt = Date.now();
            const r = await runHealthStep(step, {
                cwd: wt,
                env,
                logPath: ctx.logPath,
            });
            if (step.name !== WORKTREE_BOOTSTRAP) ran = true;
            if (r.ok) continue;
            failed = {
                step: step.name,
                cause: infraCause({
                    ok: false,
                    startedAt: stepStartedAt,
                    lastSleepAt: readLastSleepAt(),
                    step: step.name,
                    exitCode: r.status,
                    output: r.output,
                }),
                out: { output: r.output, status: r.status, signal: r.signal },
            };
            break;
        }
    } catch (err) {
        // A throw (spawn error, full disk, a worktree that would not add)
        // must still end in a verdict: a `running` record left behind would
        // hold every health run for `STALE_RUNNING_MS`.
        console.error(
            `health-main: the browser steps threw at ${current}: ${String(err)}`
        );
        failed = {
            step: current,
            cause: "browser-step",
            out: { output: String(err), status: null, signal: null },
        };
        ran = false;
    } finally {
        spawnSync("git", ["worktree", "remove", "--force", wt], {
            cwd: ctx.root,
        });
    }

    // The verdict is this run's only while the record is still its own: a
    // `bun run health` on another tip may have replaced it meanwhile, and
    // writing over that one would green or red a run this one never saw.
    const now = readLast(ctx.dir);
    if (
        now?.sha !== ctx.tip ||
        now.startedAt !== ctx.startedAt ||
        now.browser !== "running"
    ) {
        console.error(
            `health-main: the record was replaced during the browser steps (now ${now ? `${now.status} @ ${now.sha.slice(0, 8)}` : "none"}) — their verdict is not written`
        );
        process.exit(1);
    }

    // A bootstrap that passed in the offline gates on this very sha and
    // fails here is the environment's: no browser step ran.
    if (failed && !ran)
        finishInfra(
            ctx,
            failed.cause ?? "browser-step",
            failed.step,
            ctx.logPath,
            { offline: "green", browser: "not run" }
        );

    if (failed === undefined) {
        finishGreen(ctx, "green", ctx.retry);
        return;
    }
    if (failed.cause !== null)
        finishInfra(ctx, failed.cause, failed.step, ctx.logPath, {
            offline: "green",
            browser: "infra",
        });
    finishRed(
        ctx,
        failed.step,
        { offline: "green", browser: "red" },
        failed.out
    );
}

/**
 * Why the deployment does not serve the tip's Convex code, or null when it
 * does (`lib/deployment-skew.ts`, issue #6132). A git failure reads as no
 * skew, loudly: the browser steps still run, and their own verdict stands.
 */
function deploymentSkew(ctx: RunCtx): string | null {
    try {
        const d = readDeploymentSkew({
            primary: ctx.root,
            base: BASE_BRANCH,
            walked: { dir: ctx.root, rev: ctx.tip },
        });
        return d.kind === "skew" ? d.reason : null;
    } catch (err) {
        console.error(
            `health-main: the deployment-skew preflight could not read git — ${(err as Error).message}`
        );
        return null;
    }
}

/** A RED's published evidence body: null when none was published,
 *  `unreadable` when the pivot could not be read — the plan then falls to
 *  the full gate rather than trust a cut file list (`repairProofPlan`). */
function readEvidence(
    root: string,
    sha: string
): { body: string | null; unreadable: boolean } {
    try {
        return { body: evidenceStore(root).read(sha), unreadable: false };
    } catch (err) {
        console.error(
            `health-main: the RED evidence of ${sha.slice(0, 8)} could not be read — ${String(err)}`
        );
        return { body: null, unreadable: true };
    }
}

/**
 * The repair proof this run owes instead of the full gate (issue #7657), or
 * null: no RED stands, the tip merges no declared repair of it, the RED's
 * evidence cannot stand in (`repairProofPlan`'s `full`), a failing file is
 * missing from the tip for no reason its diff explains, or a fact could not
 * be read — every one of them the full gate, said on the terminal. A failing
 * file the repair renamed runs at its new path; one it deleted (a revert of
 * the culprit that added it) is dropped, as the ladder's fresh run drops it.
 */
function repairProofFor(ctx: RunCtx, wt: string): ProofPlan | null {
    // The pivot's repair issues are read on the configured base's lineage
    // (`readRunRepairIssues`): a run on another branch would pair that
    // branch's RED with the base's repairs.
    if (ctx.branch !== BASE_BRANCH) return null;
    const lineage = readVerdictLineage(() =>
        verdictStore(ctx.root, { branch: ctx.branch })
    );
    if (lineage.error) {
        console.error(
            `health-main: no repair proof — the verdict store could not be read (${lineage.error}); the full gate runs`
        );
        return null;
    }
    if (!lineageRedStands(lineage.kind) || !lineage.verdict) return null;
    const red = lineage.verdict;
    const repair = tipMergesDeclaredRepair(ctx.root, red.sha, ctx.tip, {
        warn: (line) =>
            console.error(
                `health-main: no repair proof — ${line}; the full gate runs`
            ),
    });
    if (repair === null) return null;
    const who =
        repair.pr !== null
            ? `PR #${repair.pr}`
            : `\`${repair.sha.slice(0, 12)}\``;
    const head = `health-main: ${ctx.tip.slice(0, 8)} merges ${who}, a declared repair of the RED @ ${red.sha.slice(0, 8)}`;
    const plan = repairProofPlan({
        reds: (lineage.reds ?? [red]).map((v) => {
            const evidence = readEvidence(ctx.root, v.sha);
            return {
                sha: v.sha,
                step: v.step,
                tests: v.tests,
                testsMore: v.testsMore,
                machine: v.machine,
                proof: v.proof,
                evidence: evidence.body,
                evidenceUnreadable: evidence.unreadable,
            };
        }),
        offline: splitHealthGates(HEALTH_SCRIPTS).offline,
        corpusTests: () =>
            corpusTestFiles(wt, (line) =>
                console.error(`health-main: ${line}`)
            ),
    });
    if (plan.kind === "full") {
        console.log(`${head} — but ${plan.reason}`);
        return null;
    }
    let resolved: ReturnType<typeof resolveMovedFiles>;
    try {
        resolved = resolveMovedFiles(
            plan.files,
            (f) => existsSync(join(wt, f)),
            fileMovesBetween(ctx.root, red.sha, ctx.tip)
        );
    } catch (err) {
        console.log(
            `${head} — but the files' moves could not be read (${String(err)}); the full gate runs`
        );
        return null;
    }
    if (resolved.unknown.length > 0) {
        console.log(
            `${head} — but ${resolved.unknown.join(", ")} ${resolved.unknown.length === 1 ? "is" : "are"} not in this tree and neither renamed nor deleted since the RED; the full gate runs`
        );
        return null;
    }
    const renamed = resolved.files.filter((f) => !plan.files.includes(f));
    console.log(
        `${head} — proving it by the RED's evidence (issue #7657): ${resolved.files.length} failing file(s)${plan.corpus ? " incl. the corpus tests a hosted run skipped" : ""}${renamed.length > 0 ? ` (${renamed.length} renamed since the RED)` : ""}${resolved.deleted.length > 0 ? ` (${resolved.deleted.length} deleted since the RED, not run)` : ""}${plan.projects.length > 0 ? `, then ${plan.projects.join(", ")} whole` : ""}, then ${plan.unreached.length} unreached step(s)${plan.unreached.length > 0 ? `: ${plan.unreached.join(", ")}` : ""}`
    );
    return {
        ...plan,
        files: resolved.files,
        // A whole-project re-run puts the failing tests last by file: a
        // deleted file is dropped there too, a renamed one found by its new
        // path.
        tests: plan.tests.flatMap((t) => {
            const at = resolved.mapped.get(t.file);
            return at === undefined ? [] : [{ ...t, file: at }];
        }),
    };
}

/** What the repair proof's failed step left, as the main loop reads it. */
interface ProofFailure {
    failedStep: string;
    failedOutput: FailedOutput;
    failedCause: InfraCause | null;
}

/**
 * Runs the repair proof in the bootstrapped worktree through the same step
 * runner as the gate (terminal lines, the per-sha log, INFRA classification
 * per step). Null when every part passed, else the failure the main loop
 * ends on — RED with the usual evidence, or INFRA.
 */
async function runProofSteps(
    wt: string,
    env: NodeJS.ProcessEnv,
    logPath: string,
    plan: ProofPlan
): Promise<ProofFailure | null> {
    const total =
        1 +
        (plan.files.length > 0 ? repairProofCommands(plan).length : 0) +
        plan.unreached.length;
    let ordinal = 1;
    let failure: ProofFailure | null = null;
    const exec = async (
        name: string,
        cmd: string,
        args: string[],
        extra?: Record<string, string>
    ): Promise<boolean> => {
        ordinal += 1;
        const startedAt = Date.now();
        const r = await runHealthStep(
            {
                ordinal,
                total,
                name,
                cmd,
                args,
                ...(extra ? { env: extra } : {}),
            },
            { cwd: wt, env, logPath }
        );
        if (r.ok) return true;
        failure = {
            failedStep: name,
            failedOutput: {
                output: r.output,
                status: r.status,
                signal: r.signal,
            },
            failedCause: infraCause({
                ok: false,
                startedAt,
                lastSleepAt: readLastSleepAt(),
                step: name,
                exitCode: r.status,
                output: r.output,
            }),
        };
        return false;
    };
    const outcome = await runRepairProof(plan, {
        note: (line) => console.log(`health-main: ${line}`),
        runFiles: async (cmds) => {
            for (const c of cmds)
                if (!(await exec(plan.step, "bunx", c.args, c.env)))
                    return false;
            return true;
        },
        runStep: (step) => {
            const { cmd, args } = healthStepCommand(step);
            return exec(step, cmd, args);
        },
    });
    if (outcome.outcome === "green" || failure === null) return null;
    // The verdict's step is the `HEALTH_SCRIPTS` entry (`test` for a chain
    // tier): the ladder's fresh run reads it; the log line names the tier.
    if (outcome.step !== outcome.ran)
        console.log(
            `health-main: ${outcome.ran} failed — recorded at step ${outcome.step}`
        );
    return { ...(failure as ProofFailure), failedStep: outcome.step };
}

async function main(): Promise<void> {
    // A gating run never skips the committed-corpus tests (issue #5675) —
    // refused before the lease; `--status` only reads. The one exception is
    // the hosted early run (issue #5645), which writes no GREEN.
    const mode = healthRunMode(process.argv);
    if (mode === "early") {
        const refusal = earlyRunRefusal(process.env, corpusExcluded());
        if (refusal !== null) {
            console.error(`health-main: ${refusal}`);
            process.exit(2);
        }
    } else if (!process.argv.includes("--status"))
        refuseCorpusExclusion("health");
    const cwd = process.cwd();
    // A status read outside a checkout reads `cwd` (the loop driver's tests
    // run it in a bare directory); everything else needs the repository.
    if (process.argv.includes("--status")) {
        let statusRoot = cwd;
        try {
            statusRoot = primaryCheckout(cwd) ?? cwd;
        } catch {
            // not a git checkout — `cwd` is the root
        }
        status(statusRoot);
    }
    const primary = primaryCheckout(cwd);
    const root = primary ?? cwd;

    // A self-hosted job's worktree of the primary is the job itself (issue
    // #5645): the records still go to the primary (`root`).
    if (primary !== null && !inJobWorktree(cwd, process.env)) {
        console.error(
            "health-main: run from the primary checkout (release runs it there)"
        );
        process.exit(2);
    }

    const dir = join(root, HEALTH_DIR);
    mkdirSync(dir, { recursive: true });

    const underLock = process.argv.includes("--under-lock");
    const retired = retiredFlag(process.argv);
    if (retired !== undefined) {
        console.error(
            `health-main: ${retired} is retired (issue #6143) — no automated run walks every surface; \`bun run check:ui --all\` by hand, and \`release\` passes ${RELEASE_FLAG}`
        );
        process.exit(2);
    }
    // `release` owes the browser steps; nothing else runs them (issues
    // #5378, #6143). An early run never does: a hosted runner has no
    // deployment.
    const release = process.argv.includes(RELEASE_FLAG) && mode !== "early";
    if (release && underLock) {
        console.error(
            `health-main: ${RELEASE_FLAG} never runs under a caller's hold — the browser steps run off the heavy mutex`
        );
        process.exit(2);
    }

    const branchArg = process.argv.find((a) => a.startsWith("--branch="));
    const branch = branchArg
        ? branchArg.slice("--branch=".length)
        : BASE_BRANCH;
    git(["fetch", "origin", branch, "-q"], root);
    // `release --sha=<sha>` gates and records an already-proven sha instead
    // of the base tip (issue #12398); `release` checked its ancestry.
    const shaArg = process.argv.find((a) => a.startsWith(SHA_FLAG));
    if (shaArg !== undefined && !release) {
        console.error(
            `health-main: ${SHA_FLAG}<sha> is \`release\`'s, beside ${RELEASE_FLAG}`
        );
        process.exit(2);
    }
    const tip = shaArg
        ? git(
              [
                  "rev-parse",
                  "--verify",
                  `${shaArg.slice(SHA_FLAG.length)}^{commit}`,
              ],
              root
          )
        : git(["rev-parse", `origin/${branch}`], root);

    // Before any skip: a run that gates nothing must still not sit on a
    // previous job's unsettled RED (issue #6986).
    flushDeferredRed(root, dir, branch);
    const last = readLast(dir);
    const stored = readStoredVerdict(root, tip);
    const { offline, browser } = splitHealthGates(HEALTH_SCRIPTS);
    // A tip whose offline half already stands GREEN without its browser
    // steps — batch health's, here or on the store, or a run whose browser
    // step failed (issue #8752) — owes only them. No Convex preflight nor
    // machine wait here: both guard ~40 minutes of gates, and a down backend
    // still ends `infra` on the step's own exit.
    if (
        release &&
        browserStepsOwed({ last, tip, stored, staleMs: STALE_RUNNING_MS })
    ) {
        console.log(
            `health-main: tip ${tip.slice(0, 8)}'s offline half stands GREEN — running only ${browser.join(", ")}`
        );
        await runBrowserSteps(
            {
                root,
                dir,
                branch,
                tip,
                startedAt: new Date().toISOString(),
                logPath: join(dir, `${tip.slice(0, 12)}.log`),
                previous: last,
                mode,
            },
            browser
        );
        return;
    }
    // Only the cadence's waiter runs `--under-lock`; by hand, a RED or INFRA
    // tip is re-gated on purpose (issue #4960). The health runner's waiter
    // passes `--retry-infra` (issue #5467): it re-fires only past its own
    // dedup, and an INFRA tip proves nothing — skipping it would leave the
    // tip unproven until the next landing — unless the INFRA came after the
    // offline gates passed (`infraRetryOwed`).
    const retryInfra =
        process.argv.includes("--retry-infra") && infraRetryOwed(last);
    // A job run is unattended (issue #5645): like the cadence's waiter it
    // re-gates an INFRA only on `--retry-infra`, and never a stored RED.
    const skip =
        unattendedSkip(mode, tip, stored) ??
        gateSkipReason({
            last,
            tip,
            stored,
            now: Date.now(),
            retryTerminal:
                mode === "default" ? !underLock || retryInfra : retryInfra,
            staleMs: STALE_RUNNING_MS,
        });
    if (skip !== null) {
        console.log(`health-main: ${skip}`);
        return;
    }
    // A live release gate on another sha owns `last.json`: it reads that
    // record back when its browser step ends (issue #12398).
    const heldByRelease = releaseInFlightSkip({
        last,
        tip,
        now: Date.now(),
        release,
        staleMs: STALE_RUNNING_MS,
    });
    if (heldByRelease !== null) {
        console.log(`health-main: ${heldByRelease}`);
        return;
    }

    const startedAt = new Date().toISOString();
    const ctx: RunCtx = {
        root,
        dir,
        branch,
        tip,
        startedAt,
        logPath: join(dir, `${tip.slice(0, 12)}.log`),
        // Read before this run's `running` record overwrote it.
        previous: last,
        mode,
    };

    writeLast(dir, {
        sha: tip,
        status: "running",
        startedAt,
        branch,
        ...(release ? { release: true } : {}),
    });
    // The other machine's cadence reads this, not `last.json` (issue #5593)
    // — never for an early run, which proves no GREEN the cadence could wait on.
    if (mode !== "early") publishRunMarker(root, tip);

    const wt = join(root, "..", `tolaria-health-${process.pid}`);
    const logPath = ctx.logPath;
    // Queues on the machine mutex, and bypasses the guard cache (issue #3646)
    // — unless the caller already took the mutex FOR the offline gates, which
    // is what the per-batch gate does (`--under-lock`, ADR 0136 §6): there the
    // offline steps pass through that one hold instead of queuing each, so
    // the block a queued `land` waits for is one block, not several. A
    // browser step is never inside it (issue #4962).
    const env = healthGateEnv(process.env, { keepHold: underLock });
    // Every vitest invocation of the run writes its per-test durations here
    // (`lib/vitest-duration-reporter.ts`, issue #5484) — measured, never
    // asserted.
    // Advisory: a directory that cannot be made costs the measurement, never
    // the run.
    let durDir: string | null = null;
    try {
        durDir = freshDurationsDir(dir, tip);
        env[DURATIONS_ENV] = durDir;
    } catch (err) {
        console.error(
            `health-main: no test durations this run (advisory) — ${String(err)}`
        );
    }

    // The deployment a browser step needs, asked BEFORE ~40 minutes of gates
    // (issue #4943) — the same probe the step makes, on the URL it reads. A
    // run that owes no browser step does not ask: the backend is not its
    // business.
    const preflight = await convexPreflight({
        gates: release ? HEALTH_SCRIPTS : offline,
        url: process.env.VITE_CONVEX_URL ?? readEnvLocal(root).VITE_CONVEX_URL,
        probe: (url) => reachable(url, 5000),
    });
    if (preflight !== null)
        finishInfra(ctx, preflight, PREFLIGHT_CONVEX_STEP, undefined, {
            browser: "not run",
        });

    // The hosted early run's `test` step runs every suite without bail
    // (issue #7656): its RED names every failing file, not the first
    // suite's. Self-hosted runs keep `bun run test`'s `&&` chain.
    const steps: HealthStep[] = offline.map((name, i) => ({
        ordinal: i + 1,
        total: offline.length,
        name,
        ...healthStepCommand(name, { noBail: mode === "early" }),
    }));

    let failedStep: string | undefined;
    let failedOutput: FailedOutput = { output: "", status: null, signal: null };
    let failedCause: InfraCause | null = null;
    let retry: RetryFields | undefined;
    let pending: string | null = null;
    // The repair proof's note once it passed (issue #7657); a RED it found
    // is marked as its own, so no later proof trusts that run.
    let proof: string | undefined;
    let proofRed = false;
    // Never under `--release` (ADR 0116), never in an early run (no GREEN
    // of its reaches the store), never under `--full`.
    const mayProve =
        !release && mode !== "early" && !process.argv.includes(FULL_FLAG);
    try {
        git(["worktree", "add", "--detach", wt, tip], root);
        for (const step of steps) {
            const stepStartedAt = Date.now();
            const run = await runStepWithRetry(
                step,
                (s) => runHealthStep(s, { cwd: wt, env, logPath }),
                (line) => process.stdout.write(line)
            );
            const r = run.result;
            if (run.retried)
                retry = {
                    retried: run.retried,
                    retryCause: run.cause,
                    ...(run.retryBroken
                        ? { retryBroken: run.retryBroken }
                        : {}),
                };
            else if (run.refused) retry = { retryRefused: run.refused };
            if (!r.ok) {
                // Read at once: a later sleep must not reach back to this step.
                failedCause = infraCause({
                    ok: false,
                    startedAt: stepStartedAt,
                    lastSleepAt: readLastSleepAt(),
                    step: step.name,
                    exitCode: r.status,
                    output: r.output,
                });
                failedStep = step.name;
                failedOutput = {
                    output: r.output,
                    status: r.status,
                    signal: r.signal,
                };
                break;
            }
            // The derived state, judged once the worktree can run the
            // predicate and before any gate (ADR 0157, issue #6248) — in
            // every mode, `release` included (issue #7144): gating a tip whose
            // derive commit is still due turns a wait into a RED at
            // `check:all` that reads as a tree defect and blocks every landing.
            // A `pending` release promotes nothing (only GREEN does).
            if (step.name === WORKTREE_BOOTSTRAP) {
                const judged = judgeDerivedTip(
                    wt,
                    tip,
                    root,
                    ctx.mode ?? "default"
                );
                if (judged.kind === "fresh" && judged.late)
                    ctx.derivedLate = judged.late;
                if (judged.kind === "pending") {
                    pending = judged.reason;
                    break;
                }
                if (judged.kind === "red" || judged.kind === "infra") {
                    failedStep = DERIVE_STEP;
                    if (judged.kind === "infra") failedCause = judged.cause;
                    failedOutput = {
                        output: `${DERIVE_STEP}: ${judged.reason}\n`,
                        status: 1,
                        signal: null,
                    };
                    break;
                }
                // A declared repair's tip is proven by the RED's evidence
                // (issue #7657): the failing files, then the steps the
                // RED's run never reached — in place of the full gate.
                const plan = mayProve ? repairProofFor(ctx, wt) : null;
                if (plan !== null) {
                    const failed = await runProofSteps(wt, env, logPath, plan);
                    if (failed === null) proof = repairProofNote(plan);
                    else {
                        ({ failedStep, failedOutput, failedCause } = failed);
                        proofRed = true;
                    }
                    break;
                }
            }
        }
    } finally {
        spawnSync("git", ["worktree", "remove", "--force", wt], { cwd: root });
    }
    if (durDir !== null) reportHeadroom(durDir, logPath);

    if (pending !== null) finishPending(ctx, pending);
    if (failedStep && failedCause !== null)
        finishInfra(ctx, failedCause, failedStep, logPath, {
            offline: "infra",
            browser: "not run",
        });
    if (failedStep)
        finishRed(
            ctx,
            failedStep,
            { offline: "red", browser: "not run" },
            failedOutput,
            retry,
            proofRed ? "repair" : undefined
        );

    if (!release) {
        // The offline half alone decides GREEN; `release` runs the browser
        // steps on this tip before it trusts it (`browserStepsOwed`).
        finishGreen(ctx, "skipped", retry, proof);
        return;
    }
    ctx.retry = retry;
    // The offline half is durable BEFORE the browser steps (issue #12398): a
    // record replaced, a crashed step or a killed terminal leaves this GREEN
    // on the store, and the next release on the sha runs only the browser
    // steps (`browserStepsOwed`). `browser: owed` keeps it from being read
    // as a release verdict; the browser steps' own verdict lands over it.
    publishVerdict(ctx, {
        sha: ctx.tip,
        status: "green",
        browser: "owed",
        log: ctx.logPath,
    });
    writeFileSync(
        join(ctx.root, ".claude/telemetry/green-sha"),
        `${ctx.tip}\n`
    );
    await runBrowserSteps(ctx, browser);
}

main().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
});
