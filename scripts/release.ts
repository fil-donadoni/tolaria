#!/usr/bin/env bun
// `bun run release` — promote the base branch's tip to the release branch
// (ADR 0116).
//
// The base branch (`branches.base` in tolaria.config.json) collects landings
// under the LANE gate only. This is the one place the FULL offline gate runs:
// `health-main.ts` gates the `origin/<base>` tip under the heavy mutex, then
// runs the release-only browser step `check:game-download` off it (a tip
// batch health already proved runs only that), and only a GREEN verdict on
// EXACTLY that sha, or an INFRA at that browser step (`skippedBrowserProof`),
// lets the release branch move — by fast-forward, never by
// force. No `check:ui` walk runs here (issue #6143): the every-surface walk
// is a command the owner runs by hand.
//
// A RED verdict used to end the run: the marker `health-main.ts` wrote stayed
// standing and the maintainer was handed a log path. Since PRD issue #3197 it
// starts a REPAIR instead. Per round: gate, take `releaseDecision`, and when
// it refuses *specifically* because the verdict is RED — with a terminal, and
// rounds remaining — hand the tip to `bun run health:fix`, which spawns an
// interactive fixer session on the `/health-fix` skill and leaves a verdict
// file. A `handed-off` verdict means the queue holds the repair: this waits for
// its merge (`repairQueueStep`), the base branch moved, so the tip is re-read
// from the remote before the next round; the sha is new, so `health-main.ts`'s
// own sha-dedup does not short-circuit the next gate. Anything else ends the
// loop and reports what every round attempted.
//
// Three rounds rather than one because the health gate stops at its FIRST
// failing step and `bun run test` runs its three suites in series: a tip can
// be legitimately red at `test:app` and then at `test:bot` with no error by
// the fixer. Bounded, because a fixer oscillating between two repairs would
// otherwise burn gates all night.
//
// Usage:
//   bun run release                     # gate origin/<base>, fast-forward <release>
//   bun run release --dry-run           # print the tips and what would happen
//   bun run release --gate-only         # everything except the push (release.yml's dry run)
//   bun run release --no-fix            # today's behaviour: refuse on RED, spawn nothing
//   bun run release --max-fix-attempts=N  # move the bound (default 3, min 2)
//   bun run release --deploy-only       # no gate: settle the Vercel deploy of origin/<release>
//
// The release is complete when production serves the promoted sha (issue
// #11476): after the push the script waits for the `Vercel` commit status on
// it, and a failed or timed-out deploy is a red run. A retry repeats only the
// deploy: a release branch already at the base tip — or `--deploy-only`,
// whatever the base did since — skips the gate and settles the deploy of the
// release branch's tip, redeploying through the Deploy Hook when its last
// build failed (scripts/lib/vercel-deploy.ts).
//
// Runs from the primary checkout (health-main.ts insists on it: a linked
// worktree's `.env.local` is absent and the health worktree is created
// beside the primary) — or from the job worktree of `release.yml` (issue
// #5647), the one linked worktree health accepts. `git push` is a plain refspec `<sha>:refs/heads/<release>`,
// so a release branch that somehow moved off the base's history is refused
// by git itself as a non-fast-forward.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { BASE_BRANCH, ORIGIN_BASE, RELEASE_BRANCH } from "./lib/branches";
import { netEnv } from "./lib/gh";
import type { EpisodePr } from "./lib/health-ladder";
import { isBrowserStep, type HealthStatus } from "./lib/health-verdict";
import {
    isRepairProofGreen,
    machineName,
    verdictStore,
    type Verdict,
    type VerdictStore,
} from "./lib/health-verdict-store";
import {
    MANUAL_COMMAND,
    episodePrState,
    isHandedOff,
    parseVerdict,
    verdictPath,
    type FixVerdict,
} from "./health-fix";
import { refuseCorpusExclusion } from "./lib/corpus-exclusion";
import { inJobWorktree } from "./lib/health-verdict-job";
import { primaryCheckout } from "./lib/primary-checkout";
import {
    currentBranch,
    primaryBranchRefusal,
    skewRemedy,
} from "./lib/deployment-skew";
import {
    readCommitStatuses,
    settleDeploy,
    triggerDeployHook,
} from "./lib/vercel-deploy";

const HEALTH_MAIN = resolve(__dirname, "health-main.ts");
const HEALTH_FIX = resolve(__dirname, "health-fix.ts");
const LAST_JSON = join(".claude", "telemetry", "health", "last.json");

/** Rounds before the loop gives up. Three, so a tip red at `test:app` and
 *  then at `test:bot` still completes without a second `release` by hand. */
export const DEFAULT_FIX_ATTEMPTS = 3;

export interface HealthRecord {
    sha: string;
    status: HealthStatus;
    failedStep?: string;
    log?: string;
    /** The machine that wrote the verdict, when the store says (issue #5466). */
    machine?: string;
    /** `green` only (issue #7657): earned by a repair proof — the RED's
     *  failing files and the steps its run never reached on a declared
     *  repair's tip — not the full gate. Never promoted (ADR 0116). */
    proof?: "repair";
    /** The browser steps' state (`last.json`'s `browser`, or a stored
     *  verdict's `browser: owed|green`): a GREEN that says anything but
     *  `green` ran no browser step on this sha (issue #12398). */
    browser?: string;
}

export type ReleaseDecision =
    | { kind: "release"; sha: string }
    /** `red` is the structured discriminator the fix loop branches on: only a
     *  verdict that is RED *about this tip* is repairable, and a caller must
     *  never have to sniff `reason` to tell that from a stale or missing
     *  record. Same shape as `spawnDecision`'s `nothingToFix`. */
    | { kind: "refuse"; reason: string; red: boolean };

/**
 * The browser step the environment cut short on this record, or null. Only a
 * run past the offline gates reaches a browser step, and an INFRA there measured
 * nothing about the tree, so it does not block the release (issue #8760, ADR
 * 0116's amendment). An INFRA at any other step leaves the offline half or the
 * deployment unproven; a RED at a browser step is the tree's.
 */
export function skippedBrowserProof(
    record: HealthRecord | null
): string | null {
    if (record?.status !== "infra" || !isBrowserStep(record.failedStep))
        return null;
    return record.failedStep ?? null;
}

/**
 * The one decision this script makes, pure so the test can enumerate it:
 * release iff the last health record is about the sha we are about to promote
 * and is GREEN, or INFRA at a browser step (`skippedBrowserProof`). A green
 * record on an OLDER tip is not evidence about
 * this one; a `running` record means another health run has the sha and
 * this invocation must not race it. A GREEN a repair proof earned (issue
 * #7657) is GREEN for the lineage, not the full gate on the exact tip that
 * ADR 0116 requires: refused, not repairable — the gate runs it whole.
 */
export function releaseDecision(
    tip: string,
    last: HealthRecord | null
): ReleaseDecision {
    if (last === null) {
        return {
            kind: "refuse",
            reason: "no health record was written",
            red: false,
        };
    }
    if (last.sha !== tip) {
        return {
            kind: "refuse",
            reason: `health record is about ${last.sha.slice(0, 8)}, not the base tip ${tip.slice(0, 8)}`,
            red: false,
        };
    }
    if (skippedBrowserProof(last) !== null)
        return { kind: "release", sha: tip };
    if (last.status !== "green") {
        return {
            kind: "refuse",
            reason: `health is ${last.status.toUpperCase()} @ ${tip.slice(0, 8)}${last.failedStep ? ` (failed at ${last.failedStep})` : ""}${last.machine ? ` on ${last.machine}` : ""}${last.log ? ` — log: ${last.log}` : ""}`,
            // A RUNNING record is not repairable: another gate holds the sha
            // and must not be raced. Nor is INFRA (issue #4938): the tree was
            // never shown wrong, so there is nothing for a fixer to fix.
            red: last.status === "red",
        };
    }
    if (last.proof === "repair") {
        return {
            kind: "refuse",
            reason: `health GREEN @ ${tip.slice(0, 8)} is a repair proof (the RED's failing files and the steps its run never reached), not the full gate — release gates the tip whole (ADR 0116, issue #7657)`,
            red: false,
        };
    }
    // Batch health's GREEN, or a release's offline half published before its
    // browser steps (issue #12398): no browser step ran on this sha, so it
    // proves nothing `release` may promote on. Absent: a record that says
    // nothing about the browser steps keeps its old reading.
    if (last.browser !== undefined && last.browser !== "green") {
        return {
            kind: "refuse",
            reason: `health GREEN @ ${tip.slice(0, 8)} is the offline half only (browser steps: ${last.browser}) — release runs the browser step on the exact sha before it promotes`,
            red: false,
        };
    }
    return { kind: "release", sha: tip };
}

/**
 * The record `releaseDecision` judges (issue #5466): the verdict STORE is the
 * shared truth, `last.json` only this machine's own run. A RED the store holds
 * for the sha wins over a local `running` or stale record — a RED written by
 * the other machine must refuse a release here. Otherwise the local record
 * about the sha, then whatever settled verdict the store holds for it.
 */
export function reconcileRecord(
    sha: string,
    last: HealthRecord | null,
    stored: Verdict | null
): HealthRecord | null {
    const about = stored?.sha === sha ? stored : null;
    if (about?.status === "red") return recordOf(about);
    if (last?.sha === sha) return last;
    if (about?.status === "green" || about?.status === "infra")
        return recordOf(about);
    return last;
}

function recordOf(v: Verdict): HealthRecord {
    return {
        sha: v.sha,
        status: v.status as HealthStatus,
        failedStep: v.step,
        log: v.log,
        machine: v.machine,
        // A stored GREEN that does not say its browser steps passed ran none.
        ...(v.status === "green" ? { browser: v.browser ?? "not run" } : {}),
        ...(isRepairProofGreen(v) ? { proof: "repair" as const } : {}),
    };
}

/** The stored verdict for `sha`; an unreadable store reads as none (the local
 *  record still decides) and says so, never a throw. */
function readStored(store: () => VerdictStore, sha: string): Verdict | null {
    try {
        return store().read(sha);
    } catch (e) {
        console.error(
            `release: the verdict store could not be read — ${(e as Error).message}`
        );
        return null;
    }
}

/**
 * Write this release's own verdict through the store (issue #5466), so the
 * other machine sees it. Only a settled GREEN / RED the store does not
 * already hold; never fatal — the release decision is already made.
 */
export function publishVerdict(
    store: () => VerdictStore,
    record: HealthRecord | null,
    stored: Verdict | null
): void {
    if (record === null) return;
    if (record.status !== "green" && record.status !== "red") return;
    const browserGreen =
        record.status === "green" && record.browser === "green";
    // A stored GREEN that ran no browser step does not hold this one's place
    // (issue #12398).
    if (
        stored?.status === record.status &&
        (!browserGreen || stored.browser === "green")
    )
        return;
    try {
        const out = store().write({
            sha: record.sha,
            status: record.status,
            step: record.failedStep ?? "release",
            ...(browserGreen ? { browser: "green" as const } : {}),
            log: record.log,
            machine: machineName(),
            at: new Date().toISOString(),
        });
        if (!out.written)
            console.error(
                `release: verdict store kept its record — ${out.reason}`
            );
    } catch (e) {
        console.error(
            `release: the verdict store could not be written — ${(e as Error).message}`
        );
    }
}

/**
 * The last word before the push (issue #5647): the release branch moves only
 * to a sha whose settled record is GREEN and about THAT sha. `releaseDecision`
 * already said so once; this re-asks of the record the push is about to act
 * on, so a refactor of the loop cannot promote a tip health never proved.
 * Null: push.
 */
export function pushRefusal(
    sha: string,
    record: HealthRecord | null
): string | null {
    const d = releaseDecision(sha, record);
    return d.kind === "release" ? null : d.reason;
}

export type LoopDecision =
    | { kind: "release"; sha: string }
    /** `reason` is the health refusal that sent this round to the fixer — the
     *  handover names it when the loop later gives up. */
    | { kind: "fix"; sha: string; reason: string }
    /** The fixer handed off: wait for its merge, re-read the tip, gate again. */
    | { kind: "retry"; pr: number; note: string }
    | { kind: "stop"; reason: string };

export interface LoopInputs {
    /** The tip just gated — the sha a fix would be about. A refusal does not
     *  carry one, and the loop must not have to reach into the record for it. */
    tip: string;
    /** The health decision for the tip just gated. */
    decision: ReleaseDecision;
    /** The verdict of the fix attempted in THIS round, or null before one
     *  has been attempted. The two moments are the same decision: what does
     *  the loop do next, given everything known so far. */
    verdict: FixVerdict | null;
    /** 1-based round. A round is one gate, plus at most one fix. */
    attempt: number;
    maxAttempts: number;
    /** Is stdin a terminal — i.e. is there a human for the fixer to grill? */
    interactive: boolean;
    /** False under `--no-fix`. */
    fixEnabled: boolean;
}

/**
 * The whole loop branch — release, fix, retry or stop — pure so every path is
 * enumerable in a test rather than reachable only by running a real gate and
 * spawning a real agent.
 *
 * With `verdict === null` it answers the gate: promote, repair, or refuse.
 * With a verdict it answers the fixer: only an unambiguous hand-off buys
 * another round, because everything else already read as `stuck` in
 * `parseVerdict` — fail-closed, since the failure mode of the alternative is
 * promoting a tip nobody fixed.
 */
export function loopDecision(input: LoopInputs): LoopDecision {
    const {
        tip,
        decision,
        verdict,
        attempt,
        maxAttempts,
        interactive,
        fixEnabled,
    } = input;

    if (verdict !== null) {
        if (!isHandedOff(verdict)) {
            return {
                kind: "stop",
                reason: `the fixer is STUCK @ ${verdict.sha.slice(0, 8)}${verdict.pr ? ` (PR #${verdict.pr})` : ""} — ${verdict.note ?? "no note"}`,
            };
        }
        return {
            kind: "retry",
            pr: verdict.pr as number,
            note: `round ${attempt}: the fixer HANDED OFF${verdict.pr ? ` PR #${verdict.pr}` : ""}${verdict.classGuardIssue ? ` (class guard left to the owner: issue #${verdict.classGuardIssue})` : ""}${verdict.note ? ` — ${verdict.note}` : ""}`,
        };
    }

    if (decision.kind === "release") {
        return { kind: "release", sha: decision.sha };
    }
    // Everything below is a refusal. `--no-fix` and a non-RED refusal both
    // reproduce today's behaviour EXACTLY — the reason is passed through
    // untouched, so the printed line is byte-identical.
    if (!decision.red || !fixEnabled) {
        return { kind: "stop", reason: decision.reason };
    }
    if (!interactive) {
        return {
            kind: "stop",
            reason: `${decision.reason} — no terminal to spawn a fixer into; run '${MANUAL_COMMAND}' from a terminal`,
        };
    }
    if (attempt >= maxAttempts) {
        return {
            kind: "stop",
            reason: `${decision.reason} — out of fix rounds (${maxAttempts})`,
        };
    }
    return { kind: "fix", sha: tip, reason: decision.reason };
}

export type FixBound = { max: number } | { error: string };

/** `--max-fix-attempts=N`, defaulting to three. Pure: the flag is the whole
 *  input, and a garbage value is an error rather than a silent default. */
export function parseFixBound(argv: string[]): FixBound {
    const flag = argv.find((a) => a.startsWith("--max-fix-attempts="));
    if (flag === undefined) return { max: DEFAULT_FIX_ATTEMPTS };
    const raw = flag.slice("--max-fix-attempts=".length);
    const n = Number(raw);
    // A round is one gate plus at most one fix, and a fix is only worth
    // starting when a LATER round can re-gate what it landed. So a bound of
    // one is not "one fix" — it is no fix at all, which is `--no-fix` wearing
    // a name that promises the opposite.
    if (!Number.isInteger(n) || n < 2) {
        return {
            error: `--max-fix-attempts must be an integer >= 2 (a bound of 1 leaves no round to re-gate a fix — use --no-fix), got ${JSON.stringify(raw)}`,
        };
    }
    return { max: n };
}

/**
 * Where health-main keeps its records (issue #5647): the primary checkout.
 * `--git-common-dir` is relative in the primary itself and absolute in a
 * linked worktree — a release job's — whose own tree holds no `last.json`.
 */
export function recordRoot(common: string, cwd: string): string {
    return common.startsWith("/") ? dirname(resolve(common)) : cwd;
}

function git(args: string[], cwd: string): string {
    const r = spawnSync("git", args, { encoding: "utf8", cwd });
    if (r.status !== 0)
        throw new Error(`git ${args.join(" ")} failed: ${r.stderr.trim()}`);
    return r.stdout.trim();
}

function readLast(root: string): HealthRecord | null {
    const p = join(root, LAST_JSON);
    if (!existsSync(p)) return null;
    return JSON.parse(readFileSync(p, "utf8")) as HealthRecord;
}

function readVerdictFile(root: string): string | null {
    const p = verdictPath(root);
    if (!existsSync(p)) return null;
    try {
        return readFileSync(p, "utf8");
    } catch {
        return null;
    }
}

/**
 * `health-main`'s argv for a release: the base tip, and `--release` — the
 * offline gate plus the browser step `check:game-download`, never a
 * `check:ui` walk (issue #6143).
 */
export const HEALTH_GATE_ARGS: readonly string[] = [
    `--branch=${BASE_BRANCH}`,
    "--release",
];

/** The flag naming the sha a release promotes instead of the base tip. */
const SHA_FLAG = "--sha=";

/** `--sha=<sha>`'s value, or null (issue #12398). Empty is an error. */
export function parseShaArg(
    argv: readonly string[]
): { sha: string | null } | { error: string } {
    const arg = argv.find((a) => a.startsWith(SHA_FLAG));
    if (arg === undefined) return { sha: null };
    const sha = arg.slice(SHA_FLAG.length);
    return /^[0-9a-f]{7,40}$/i.test(sha)
        ? { sha }
        : { error: `${SHA_FLAG}<sha> needs a commit sha, got "${sha}"` };
}

/**
 * Why `sha` may not be promoted, or null (issue #12398): it must sit on the
 * base branch's history (the tip itself counts) and descend from the release
 * branch's tip, so the push stays a fast-forward. Both facts are git's, read
 * from the refs `main` just fetched.
 */
export function promotableShaRefusal(sha: string, cwd: string): string | null {
    const isAncestor = (a: string, b: string) =>
        spawnSync("git", ["merge-base", "--is-ancestor", a, b], { cwd })
            .status === 0;
    if (!isAncestor(sha, ORIGIN_BASE))
        return `${sha.slice(0, 8)} is not on the history of ${ORIGIN_BASE}`;
    if (!isAncestor(`origin/${RELEASE_BRANCH}`, sha))
        return `${sha.slice(0, 8)} does not descend from origin/${RELEASE_BRANCH}, so the push would not be a fast-forward`;
    return null;
}

/**
 * The full gate, under the heavy mutex. `health-main.ts` dedups by sha (an
 * already-green tip is not re-gated, but owes its browser step), writes the
 * durable verdict and exits 1 on RED — we read the RECORD rather than the
 * exit status, so a verdict about a DIFFERENT sha (a race with another run)
 * is refused too.
 */
function runHealthGate(cwd: string, sha: string | null): void {
    spawnSync(
        "bun",
        [
            HEALTH_MAIN,
            ...HEALTH_GATE_ARGS,
            ...(sha ? [`${SHA_FLAG}${sha}`] : []),
        ],
        {
            stdio: "inherit",
            cwd,
            env: netEnv(process.env),
        }
    );
}

/**
 * Hand the tip to the fixer and read back what it concluded. The child owns
 * the refusal conditions and the interactive spawn (issue #3199); the return
 * channel is the verdict FILE, because an interactive `claude` exits 0
 * whatever happened inside it.
 */
function runFixer(cwd: string, root: string, sha: string): FixVerdict {
    const r = spawnSync("bun", [HEALTH_FIX], {
        stdio: "inherit",
        cwd,
        env: netEnv(process.env),
    });
    const verdict = parseVerdict(readVerdictFile(root), sha);
    // The exit status is NOT the verdict — that is the whole point of the
    // file. But a child that refused to spawn at all (its own TTY check, or a
    // tip that moved under it) leaves no verdict, and reporting that as a
    // bare "the fixer wrote no verdict file" hides the reason it printed.
    if (verdict.outcome === "stuck" && r.status !== 0) {
        return {
            ...verdict,
            note: `${verdict.note} (health:fix exited ${r.status ?? "on a signal"} — its refusal is above)`,
        };
    }
    return verdict;
}

/** How long `release` waits on the queue for the fixer's repair. */
export const REPAIR_QUEUE_WAIT_MS = 2 * 60 * 60 * 1000;
const REPAIR_QUEUE_POLL_MS = 60 * 1000;

/**
 * What the queue made of the fixer's PR (issue #7990): merged → the next round
 * gates its tip; refused, closed or held past the bound → `release` stops, and
 * the RED stands with the ladder's rungs intact. Pure.
 */
export function repairQueueStep(input: {
    pr: Pick<EpisodePr, "number" | "state" | "landFailed">;
    waitedMs: number;
    maxMs: number;
}): { kind: "merged" | "wait" } | { kind: "stop"; reason: string } {
    const { pr } = input;
    if (pr.state === "merged") return { kind: "merged" };
    if (pr.state === "closed")
        return {
            kind: "stop",
            reason: `the repair PR #${pr.number} was closed unmerged`,
        };
    if (pr.landFailed)
        return {
            kind: "stop",
            reason: `the queue refused the repair PR #${pr.number} (land-failed)`,
        };
    if (input.waitedMs >= input.maxMs)
        return {
            kind: "stop",
            reason: `the repair PR #${pr.number} waited in the queue past ${input.maxMs / 3_600_000} h`,
        };
    return { kind: "wait" };
}

/** Blocks until the queue decides the PR; null = merged, else why not. */
function awaitRepairMerge(cwd: string, pr: number): string | null {
    const started = Date.now();
    for (;;) {
        const waitedMs = Date.now() - started;
        let state: EpisodePr;
        try {
            state = episodePrState(cwd, pr);
        } catch (err) {
            // One failed read in a 2 h wait is no verdict on the PR; the bound
            // still ends a GitHub outage, through the handover.
            if (waitedMs >= REPAIR_QUEUE_WAIT_MS)
                return `the repair PR #${pr} could not be read past the wait's bound — ${(err as Error).message}`;
            console.error(
                `release: PR #${pr} could not be read, retrying — ${(err as Error).message}`
            );
            Bun.sleepSync(REPAIR_QUEUE_POLL_MS);
            continue;
        }
        const step = repairQueueStep({
            pr: state,
            waitedMs,
            maxMs: REPAIR_QUEUE_WAIT_MS,
        });
        if (step.kind === "merged") return null;
        if (step.kind === "stop") return step.reason;
        Bun.sleepSync(REPAIR_QUEUE_POLL_MS);
    }
}

/** The handover: every round's attempt, then today's refusal line verbatim. */
function giveUp(attempts: string[], reason: string): never {
    for (const a of attempts) console.error(`release: ${a}`);
    console.error(`release: refusing — ${reason}`);
    process.exit(1);
}

/**
 * Waits until production serves `sha` (issue #11476); a failed or timed-out
 * deploy ends the run red. The gate and the push are already done and are
 * never repeated by a retry.
 */
async function awaitDeploy(sha: string): Promise<void> {
    const outcome = await settleDeploy(sha, {
        read: readCommitStatuses,
        redeploy: () => triggerDeployHook(process.env.VERCEL_DEPLOY_HOOK_URL),
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        now: () => Date.now(),
        log: (line) => console.log(line),
    });
    if (!outcome.ok) {
        console.error(
            `release: ${RELEASE_BRANCH} is at ${sha.slice(0, 8)} but production is not: ${outcome.reason}`
        );
        process.exit(1);
    }
    console.log(
        `release: complete — production serves ${sha.slice(0, 8)}${outcome.url ? ` (${outcome.url})` : ""}`
    );
}

async function main(): Promise<void> {
    // A gating lane never skips the committed-corpus tests (issue #5675).
    refuseCorpusExclusion("release");
    const cwd = process.cwd();
    const dryRun = process.argv.includes("--dry-run");
    // `release.yml`'s dry run: the gate, the verdict, the decision — no push.
    const gateOnly = process.argv.includes("--gate-only");
    // The fixer repairs the base tip, never a sha behind it (issue #12398).
    const fixEnabled =
        !process.argv.includes("--no-fix") &&
        !process.argv.some((a) => a.startsWith(SHA_FLAG));
    const bound = parseFixBound(process.argv);
    if ("error" in bound) {
        console.error(`release: ${bound.error}`);
        process.exit(2);
    }
    const maxAttempts = bound.max;
    const shaOption = parseShaArg(process.argv);
    if ("error" in shaOption) {
        console.error(`release: ${shaOption.error}`);
        process.exit(2);
    }
    if (process.argv.includes("--deploy-only")) {
        // A retry of the deploy alone: no gate, no checkout requirement.
        git(["fetch", "origin", RELEASE_BRANCH, "-q"], cwd);
        await awaitDeploy(git(["rev-parse", `origin/${RELEASE_BRANCH}`], cwd));
        return;
    }
    const common = git(["rev-parse", "--git-common-dir"], cwd);
    if (common !== ".git" && !inJobWorktree(cwd, process.env)) {
        console.error(
            "release: run from the primary checkout or a release job's worktree (the health gate creates its worktree beside the primary)"
        );
        process.exit(2);
    }
    // The browser step at the end of the gate (`check:game-download`) talks
    // to the deployment `convex dev` pushes from the PRIMARY checkout (issue
    // #6132): off the base branch, it serves other code and the step could
    // only end INFRA — ~40 minutes of gates later. Refused here, in seconds.
    const primary = primaryCheckout(cwd);
    const offBase = primaryBranchRefusal(currentBranch(primary), BASE_BRANCH);
    if (offBase !== null) {
        console.error(
            `release: refusing — ${offBase}; ${skewRemedy(primary, BASE_BRANCH)}`
        );
        process.exit(2);
    }

    git(["fetch", "origin", BASE_BRANCH, RELEASE_BRANCH, "-q"], cwd);
    // `--sha`: the proven sha behind the tip is the one gated and promoted;
    // the browser step still runs on it (issue #12398).
    let tip = git(["rev-parse", ORIGIN_BASE], cwd);
    if (shaOption.sha !== null) {
        const resolved = spawnSync(
            "git",
            ["rev-parse", "--verify", `${shaOption.sha}^{commit}`],
            { encoding: "utf8", cwd }
        );
        if (resolved.status !== 0) {
            console.error(
                `release: refusing — ${shaOption.sha} is no commit here`
            );
            process.exit(2);
        }
        tip = resolved.stdout.trim();
        const why = promotableShaRefusal(tip, cwd);
        if (why !== null) {
            console.error(`release: refusing — ${why}`);
            process.exit(2);
        }
    }
    const releaseTip = git(["rev-parse", `origin/${RELEASE_BRANCH}`], cwd);
    const ahead = git(
        ["rev-list", "--count", `origin/${RELEASE_BRANCH}..${ORIGIN_BASE}`],
        cwd
    );
    console.log(
        `release: ${ORIGIN_BASE} @ ${git(["rev-parse", ORIGIN_BASE], cwd).slice(0, 8)} is ${ahead} commit(s) ahead of origin/${RELEASE_BRANCH} @ ${releaseTip.slice(0, 8)}${shaOption.sha === null ? "" : `; --sha promotes ${tip.slice(0, 8)}`}`
    );
    if (tip === releaseTip) {
        console.log("release: nothing new to gate");
        // A re-run after a red deploy: the tip is gated and pushed, only
        // its deploy is owed (issue #11476).
        if (!dryRun && !gateOnly) await awaitDeploy(releaseTip);
        return;
    }
    if (dryRun) {
        console.log(
            `release: --dry-run — would gate ${tip.slice(0, 8)} with the full health gate and fast-forward ${RELEASE_BRANCH} on GREEN`
        );
        return;
    }

    // The bounded fix loop (PRD issue #3197). One round is one gate plus at
    // most one fix; `attempts` is what the handover names when we give up.
    const attempts: string[] = [];
    let sha = tip;
    let promote: string | null = null;
    let promoted: HealthRecord | null = null;

    const root = recordRoot(common, cwd);
    const store = () => verdictStore(root);
    for (let attempt = 1; promote === null; attempt++) {
        // A RED another machine wrote for this tip is the verdict: re-gating
        // it here would spend a heavy-mutex slot to learn nothing (issue
        // #5466). A RED from THIS machine is re-gated: whole, or only its
        // browser step when the offline gates had passed (issue #8752).
        const known = readStored(store, sha);
        const foreignRed =
            known?.status === "red" &&
            known.machine !== undefined &&
            known.machine !== machineName();
        if (!foreignRed)
            runHealthGate(cwd, shaOption.sha === null ? null : sha);
        const stored = foreignRed ? known : readStored(store, sha);
        const record = reconcileRecord(sha, readLast(root), stored);
        publishVerdict(store, record, stored);
        const decision = releaseDecision(sha, record);
        const step = loopDecision({
            tip: sha,
            decision,
            verdict: null,
            attempt,
            maxAttempts,
            interactive: process.stdin.isTTY === true,
            fixEnabled,
        });

        if (step.kind === "release") {
            promote = step.sha;
            promoted = record;
            break;
        }
        if (step.kind !== "fix") {
            // `retry` answers a VERDICT, and this call passed none — the
            // remaining branch is a refusal.
            giveUp(
                attempts,
                step.kind === "stop"
                    ? step.reason
                    : "unreachable: retry with no verdict"
            );
        }

        attempts.push(`round ${attempt}: ${step.reason} → handed to the fixer`);
        const after = loopDecision({
            tip: sha,
            decision,
            verdict: runFixer(cwd, root, step.sha),
            attempt,
            maxAttempts,
            interactive: true,
            fixEnabled,
        });
        if (after.kind !== "retry") {
            giveUp(
                attempts,
                after.kind === "stop" ? after.reason : "unreachable"
            );
        }
        console.log(`release: ${after.note}`);

        const queued = awaitRepairMerge(cwd, after.pr);
        if (queued !== null) giveUp(attempts, queued);
        // The repair merged, so the base branch moved: re-read the tip, or the
        // next round would gate the tree that was already red.
        git(["fetch", "origin", BASE_BRANCH, "-q"], cwd);
        sha = git(["rev-parse", ORIGIN_BASE], cwd);
    }

    const refusal = pushRefusal(promote, promoted);
    if (refusal !== null) giveUp(attempts, refusal);
    const skipped = skippedBrowserProof(promoted);
    if (skipped !== null) {
        console.error(
            `release: WARNING — the environment cut ${skipped} short on ${promote.slice(0, 8)}, so it measured nothing: promoting on the offline gates alone${promoted?.log ? ` — log: ${promoted.log}` : ""}`
        );
    }
    if (gateOnly) {
        console.log(
            `release: --gate-only — ${promote.slice(0, 8)} is ${skipped === null ? "GREEN" : `offline GREEN, ${skipped} INFRA`}; ${RELEASE_BRANCH} left where it is`
        );
        return;
    }

    // Plain refspec: git refuses a non-fast-forward on its own, and nothing
    // here ever passes `--force` (deny-guard §2 is about the same invariant).
    git(["push", "origin", `${promote}:refs/heads/${RELEASE_BRANCH}`], cwd);
    console.log(
        `release: ${RELEASE_BRANCH} → ${promote.slice(0, 8)} (fast-forward)`
    );

    // Keep the primary checkout's local release branch current when it is
    // the one checked out — same guard as land's fast-forward step, and
    // non-gating for the same reason.
    const head = spawnSync(
        "git",
        ["symbolic-ref", "--quiet", "--short", "HEAD"],
        {
            encoding: "utf8",
            cwd,
        }
    ).stdout.trim();
    if (head === RELEASE_BRANCH) {
        const r = spawnSync(
            "git",
            ["merge", "--ff-only", "-q", `origin/${RELEASE_BRANCH}`],
            { encoding: "utf8", cwd }
        );
        if (r.status !== 0)
            console.error(
                `release: could not fast-forward local ${RELEASE_BRANCH} — pull it by hand`
            );
    }

    await awaitDeploy(promote);
}

if (import.meta.main) {
    await main();
}
