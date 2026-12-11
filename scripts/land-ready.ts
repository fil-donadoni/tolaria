#!/usr/bin/env bun
/**
 * `bun run land:ready <PR#>` — a session's LAST act: hand the
 * pushed PR to the merge queue. One verb, so the two halves never split:
 *
 *   1. the PR is labelled `ready-to-land` (and loses `land-failed`, so a
 *      repaired PR re-queues with the same command) and, when the Mergify
 *      queue refuses it, `merge:manual` — a marker `pr-refresh` reads; the
 *      queue lands every `ready-to-land` PR. The land-runner is retired: a
 *      PR the queue refuses (one touching `.github/` or `.mergify.yml`) is
 *      merged by the owner with `bun run merge:manual <PR#>`, which refuses
 *      until the PR's advisory lane is green on its up-to-date head;
 *   2. the issue gets the `pr-open` label beside `in-progress`, so the board
 *      shows the hand-off (every release path removes it).
 *
 * BEFORE it queues, it runs the lane's seconds-cost steps on the PR's own
 * worktree (issue #5554, `lib/pre-queue-steps.ts`): a red step means the
 * PR carries an error the runner would only report as `land-failed`, minutes
 * later, to a session that has already exited. Red → exit 1, no label, no
 * `pr-open` row; fix it here. The announced, logged escape for a red that is
 * base's, not the PR's: `TOLARIA_PREQUEUE_RED_OK=1`.
 *
 * The cheap tier (offline scripts, `isCheapStep`) runs first and
 * ALL of it, the body/diff refusals beside it, and one run names every red;
 * the tests behind a red cheap tier never start. The hand-off push retries a
 * transient rejection (3 attempts, never a non-fast-forward).
 *
 * It also runs the PR's body/diff refusals FIRST (`pr-checks.ts`, the same
 * functions `pr-check`'s jobs call, never a copy): a missing `check:ui`
 * receipt or preset scenario refuses here while the session can still edit the
 * PR body. No escape: a refusal is the PR's.
 *
 * BEFORE the pre-queue check it puts the derived whole-file state back
 * (ADR 0157 § Option 1b, issue #6248): the generators write the lockfile's
 * header hashes and `data/catalogue/*` locally — a worktree's tests need
 * fresh bytes — but the base writes them after each merge (`derive:sync`),
 * and a PR that still carries them collides with every other PR in the
 * queue. `restoreDerivedState` checks the catalogue files out at the
 * merge-base, rewrites the header hashes to the merge-base's (rows kept,
 * `lib/derived-in-pr.ts`), commits with `--no-verify` and pushes — the
 * hand-off push. Nothing carried = no commit. Either way the pre-queue
 * steps judge the tree as a DRAFT (`TOLARIA_TREE_ROLE=draft`, the queue's
 * own role, `handOff`) — a tree carrying nothing holds the
 * merge-base's derived state, never its own: `check:oracle` judges
 * rows per row — with the corpus cache, copied from the primary checkout
 * when the worktree lacks it — never the header the base owns.
 *
 * A code-lane PR (`engine`, `skin`, `full`) owes a `bun run proof` receipt
 * for its head in the body (`lib/proof-receipt.ts`); its refusal stands
 * beside the others, and the queue never reads it.
 *
 * Refuses a PR that is not open or does not target the base branch.
 * The decisions are `lib/queue-hand-off.ts` and `lib/claim-labels.ts`; this file
 * is the I/O.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
    addedPaths,
    changedPaths,
    classifyLane,
    contentClasses,
    runPlan,
    type LanePlan,
    type RunResult,
} from "./check-lane";
import { BASE_BRANCH, ORIGIN_BASE } from "./lib/branches";
import {
    laneStepFailedTests,
    liveContainedTolerance,
    type ContainedTolerance,
} from "./lib/contained-tolerance";
import { pureRevertOf } from "./lib/revert-restores";
import {
    buildReceipt,
    measureDrift,
    preflightLandReady,
    RECEIPT_FILE,
} from "./lib/base-drift";
import { readOpenPrs } from "./base-drift";
import { staleToolingRefusal } from "./lib/stale-tooling";
import {
    claimRefusal,
    issueLabelArgs,
    prOpenEditArgs,
    PR_OPEN_LABEL,
} from "./lib/claim-labels";
import { DERIVED_PATHS, LOCKFILE_PATH } from "./lib/derive-sync";
import { parsePorcelainPaths } from "./docs-lane";
import { TREE_ROLE_ENV, type TreeRole } from "./lib/derived-state";
import {
    pinnedSha,
    realCorpusSeedDeps,
    seedPinnedCorpus,
} from "./lib/corpus-cache";
import {
    carriesNothing,
    derivedCarried,
    handOff,
    derivedInDiffProblems,
    restoreHeaderHashes,
    RESTORE_COMMIT_SUBJECT,
    type DerivedCarried,
} from "./lib/derived-in-pr";
import { gh } from "./lib/gh";
import { advisoryRedRefusal, type CheckRunView } from "./lib/merge-manual";
import { issueOfBranch } from "./lib/issue-worktree";
import {
    lastDequeueAt,
    needsDequeueRequeue,
    readBackVerdict,
    type PrComment,
} from "./lib/land-requeue";
import {
    FAILED_LABEL,
    MANUAL_LABEL,
    READY_LABEL,
    UI_OWED_LABEL,
} from "./lib/land-labels";
import {
    healTwinBeforeLabel,
    parseTwinCheckRuns,
    rerunArgs,
    TWIN_FLIP_TIMEOUT_MS,
    twinChecksArgs,
} from "./lib/pr-check-twin";
import {
    bodyWithClosingRef,
    handsToQueue,
    labelArgs,
} from "./lib/queue-hand-off";
import {
    gatePrOf,
    parseTrustedAuthors,
    MERGIFY_QUEUED_LABEL,
    REQUEUE_COMMENT,
    PR_FILES_JQ,
    prFilesApiPath,
    trustedAuthorStatus,
    type GateStatus,
    type RestPr,
} from "./lib/pr-gate";
import {
    isCheapStep,
    isTimeoutOnlyRed,
    preQueueSteps,
} from "./lib/pre-queue-steps";
import { primaryCheckout } from "./lib/primary-checkout";
import { proofReceiptRefusal } from "./lib/proof-receipt";
import { safeReviewLineRefusal } from "./lib/review-line";
import {
    PR_CHECK_NAMES,
    runPrCheck,
    type PrCheckContext,
    type PrCheckName,
    type PrCheckResult,
} from "./pr-checks";

/** The announced escape for a red that is base's, not the PR's. */
export const PREQUEUE_ESCAPE_ENV = "TOLARIA_PREQUEUE_RED_OK";

export interface PreQueueDeps {
    /** Run one command in the worktree; its output goes to the terminal. */
    exec: (command: string) => { ok: boolean; ms: number; output?: string };
    log: (line: string) => void;
    /** The lane plan, the paths the diff adds, and those that still exist. */
    plan: LanePlan;
    added: string[];
    present: string[];
    /** Rebuild the derived whole-file state in the tested tree, as the
     *  queue's `check:lane --regenerate-derived` does (issue #6491); false =
     *  it could not be rebuilt. */
    regenerate: () => boolean;
    /** Put the derived paths back to `HEAD`, so the worktree stays clean. */
    restore: () => void;
    /** A body/diff refusal already stands (no escape): the tests cannot change
     *  the outcome, so the costly tier is not run (issue #6620). */
    skipCostly?: boolean;
    /** What a Contained RED forgives (ADR 0163 §4): the lane's own function,
     *  since this runs the lane's plan. Absent, a failure is a failure. */
    tolerate?: ContainedTolerance;
}

/** The step id reported when the derived state could not be rebuilt. */
export const REGENERATE_STEP = "derive:regenerate";

/** What a red `derive:regenerate` asks of the session (issue #6620). */
export const REGENERATE_FIX =
    "if its output names `ready` rows without a card-index entry: `bun run oracle:index`, then `bun run derive:regenerate`, commit, push";

/**
 * Run the pre-queue steps. `failed` is the first red step's id (null when
 * green); `failedAll` every red of the cheap tier, in order (issue #6620).
 *
 * The cheap tier (`isCheapStep`: offline scripts, seconds each) runs FIRST and
 * runs ALL of it — a session fixes every finding once. A red there skips the
 * expensive tier (the tests) outright; a green cheap tier runs the rest
 * fail-fast, like the lane (`runPlan`). A failed `derive:regenerate` is the
 * first red, and the cheap tier still runs behind it: its findings do not
 * depend on the rebuilt bytes, and one run must name every error.
 */
export function runPreQueue(deps: PreQueueDeps): {
    failed: string | null;
    failedAll: string[];
    /** Every red step failed only by `Test timed out` (issue #8063). */
    timeoutOnly: boolean;
    result: RunResult;
} {
    const { run, skip } = preQueueSteps(deps.plan, deps.added, deps.present);
    deps.log(
        `land:ready: pre-queue check — lane ${deps.plan.lane}, ${run.length} step(s): ${run.map((c) => c.id).join(", ")}`
    );
    for (const s of skip) deps.log(`  skip ${s.id}: ${s.reason}`);
    const cheap = run.filter(isCheapStep);
    const costly = run.filter((c) => !isCheapStep(c));
    const failedAll: string[] = [];
    const outcomes: RunResult["outcomes"] = [];
    // Ids whose output holds only timeouts; REGENERATE_STEP never is.
    const timedOut = new Set<string>();
    let totalMs = 0;
    // Issue #6491: the lane was classified on the PR's own diff; the steps
    // run on a tree whose derived state is rebuilt, like the queue's draft
    // (`check:lane --regenerate-derived`) — never the merge-base's bytes.
    try {
        if (!deps.regenerate()) {
            deps.log(
                `land:ready: derive:regenerate failed — the derived state could not be rebuilt (${REGENERATE_FIX})`
            );
            failedAll.push(REGENERATE_STEP);
            outcomes.push({ id: REGENERATE_STEP, status: "fail", ms: 0 });
        }
        for (const check of cheap) {
            const r = deps.exec(check.command);
            totalMs += r.ms;
            outcomes.push({
                id: check.id,
                status: r.ok ? "pass" : "fail",
                ms: r.ms,
            });
            if (!r.ok) {
                failedAll.push(check.id);
                if (isTimeoutOnlyRed(r.output ?? "")) timedOut.add(check.id);
            }
        }
        if (failedAll.length > 0 || deps.skipCostly === true) {
            for (const check of costly)
                outcomes.push({ id: check.id, status: "not-run", ms: 0 });
        } else {
            const outputs = new Map<string, string>();
            const rest = runPlan(
                { ...deps.plan, run: costly },
                (command) => {
                    const r = deps.exec(command);
                    const output = r.output ?? "";
                    outputs.set(command, output);
                    if (r.ok) return r;
                    const failedTests = laneStepFailedTests(command, output);
                    return failedTests ? { ...r, failedTests } : r;
                },
                () => undefined,
                deps.tolerate
            );
            for (const o of rest.outcomes) {
                for (const name of o.tolerated ?? [])
                    deps.log(`land:ready: tolerated: ${name}`);
                const c = costly.find((k) => k.id === o.id);
                if (
                    o.status === "fail" &&
                    c !== undefined &&
                    isTimeoutOnlyRed(outputs.get(c.command) ?? "")
                )
                    timedOut.add(o.id);
            }
            outcomes.push(...rest.outcomes);
            totalMs += rest.totalMs;
            for (const o of rest.outcomes)
                if (o.status === "fail") failedAll.push(o.id);
        }
        return {
            failed: failedAll[0] ?? null,
            failedAll,
            timeoutOnly:
                failedAll.length > 0 &&
                failedAll.every((id) => timedOut.has(id)),
            result: { ok: failedAll.length === 0, outcomes, totalMs },
        };
    } finally {
        // A restore that throws must not replace the step's verdict.
        try {
            deps.restore();
        } catch (err) {
            deps.log(
                `land:ready: restoring the derived paths failed (${(err as Error).message}) — \`git checkout HEAD -- ${DERIVED_PATHS.join(" ")}\` before re-running`
            );
        }
    }
}

/**
 * The refusals of the PR's body and diff (issue #5956): every `pr-checks`
 * check, through `runPrCheck`. Returns each refusal as
 * `land:ready: refusing — <reason>`; empty = none. A note (a
 * check that could not decide) is logged, never a refusal.
 */
export function landRefusals(
    ctx: PrCheckContext,
    log: (line: string) => void,
    check: (
        name: PrCheckName,
        ctx: PrCheckContext
    ) => PrCheckResult = runPrCheck
): string[] {
    const refusals: string[] = [];
    for (const name of PR_CHECK_NAMES) {
        const r = check(name, ctx);
        if (r.note) log(`land:ready: ${name} — NOTE: ${r.note}`);
        if (r.refusal) refusals.push(`land:ready: refusing — ${r.refusal}`);
    }
    return refusals;
}

/** `gate.ts` exit 77: INFRA, nothing ran — never a red step. */
const GATE_INFRA = 77;

/** One command at the light tier; 77 aborts (re-issue), never reads as red.
 *  `role` is how the tree is judged (ADR 0157): always `draft`
 *  (`handOff`, issue #6348) — after the restore the derived state is the
 *  merge-base's, the base's to write, whether or not this run made the
 *  commit, and `check:oracle` judges rows per row. */
function execLight(
    command: string,
    cwd: string,
    role: TreeRole
): { ok: boolean; ms: number; output: string } {
    const t0 = Date.now();
    const r = spawnSync(
        "bun",
        [resolve(import.meta.dirname, "gate.ts"), "light", command],
        {
            // Captured, then replayed: a red made only of `Test timed out`
            // is told apart from an assertion by its output (issue #8063).
            stdio: ["inherit", "pipe", "pipe"],
            encoding: "utf8",
            maxBuffer: 256 * 1024 * 1024,
            cwd,
            env: { ...process.env, [TREE_ROLE_ENV]: role },
        }
    );
    process.stdout.write(r.stdout ?? "");
    process.stderr.write(r.stderr ?? "");
    if (r.status === GATE_INFRA) {
        throw new Error(
            `\`${command}\` exited ${GATE_INFRA} (machine saturated, nothing ran) — not a red step; re-issue land:ready`
        );
    }
    return {
        ok: r.status === 0,
        ms: Date.now() - t0,
        output: `${r.stdout ?? ""}\n${r.stderr ?? ""}`,
    };
}

function git(args: string[]): string {
    const r = spawnSync("git", args, { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed`);
    return r.stdout;
}

/** The refusal for a worktree carrying uncommitted work of its own. */
export const DIRTY_TREE_REFUSAL =
    "working tree is dirty — commit and push first, so the check describes the tree the runner will land";

/**
 * Issue #11700 — what `land:ready` does with the worktree's uncommitted
 * paths. A run killed mid pre-queue check never reaches the `finally` that
 * restores the Derived Paths `derive:regenerate` rewrote, so the NEXT run
 * found them dirty and refused, pointing at the PR's own work. A dirty set
 * made ONLY of Derived Paths is that leftover: restoring it to `HEAD` changes
 * nothing, since every run regenerates and then restores those same bytes.
 * Any other dirty path is the session's work and still refuses. Pure.
 */
export function dirtyTreeVerdict(
    porcelain: string,
    derived: readonly string[] = DERIVED_PATHS
):
    | { kind: "clean" }
    | { kind: "derived-only"; paths: string[] }
    | { kind: "refuse"; foreign: string[] } {
    const dirty = parsePorcelainPaths(porcelain);
    if (dirty.length === 0) return { kind: "clean" };
    // An untracked path has no `HEAD` bytes to restore: never a leftover.
    const untracked = new Set(
        parsePorcelainPaths(
            porcelain
                .split("\n")
                .filter((l) => l.startsWith("??"))
                .join("\n")
        )
    );
    const own = new Set(derived);
    const foreign = dirty.filter((p) => !own.has(p) || untracked.has(p));
    if (foreign.length > 0) return { kind: "refuse", foreign };
    return { kind: "derived-only", paths: dirty };
}

/** Refuse unless this shell is the PR's pushed, clean worktree — after
 *  putting back the Derived Paths an interrupted run left (issue #11700). */
function assertPrWorktree(pr: number, headOid: string): void {
    const head = git(["rev-parse", "HEAD"]).trim();
    if (head !== headOid) {
        throw new Error(
            `HEAD ${head.slice(0, 9)} is not PR #${pr}'s pushed head ${headOid.slice(0, 9)} — run land:ready from the PR's worktree after \`git push\``
        );
    }
    const verdict = dirtyTreeVerdict(
        git(["status", "--porcelain", "--untracked-files=all"])
    );
    if (verdict.kind === "refuse") throw new Error(DIRTY_TREE_REFUSAL);
    if (verdict.kind === "derived-only") {
        git(["checkout", "-q", "HEAD", "--", ...verdict.paths]);
        // A staged rename onto a Derived Path parses as that path alone; the
        // restore leaves its source's deletion behind. Clean, or refuse.
        if (git(["status", "--porcelain"]).trim() !== "")
            throw new Error(DIRTY_TREE_REFUSAL);
        console.log(
            `land:ready: restored ${verdict.paths.length} Derived Path(s) an interrupted run left modified (${verdict.paths.join(", ")}) to HEAD`
        );
    }
}

/** A push stderr that is a transient server-side rejection, not a diverged
 *  branch: retrying cannot fix a non-fast-forward (issue #6620). */
export function isTransientPushFailure(stderr: string): boolean {
    if (
        /non-fast-forward|\(fetch first\)|stale info|\(already exists\)/i.test(
            stderr
        )
    )
        return false;
    return /remote rejected|failed to push some refs|unexpected disconnect|timed out|could not read from remote/i.test(
        stderr
    );
}

/** Backoff between the 3 hand-off push attempts, ms (~7 s in all). */
export const PUSH_BACKOFF_MS: readonly number[] = [2000, 5000];

/**
 * Push with retries on a transient rejection. A non-fast-forward (or any
 * non-transient failure) returns at once with its stderr, so the caller's
 * refusal message stays what it was.
 */
export function pushWithRetry(
    push: () => { status: number | null; stderr: string },
    sleep: (ms: number) => void,
    log: (line: string) => void,
    backoffMs: readonly number[] = PUSH_BACKOFF_MS
): { status: number | null; stderr: string } {
    let r = push();
    for (const wait of backoffMs) {
        if (r.status === 0 || !isTransientPushFailure(r.stderr)) return r;
        log(
            `land:ready: transient push rejection — retrying in ${wait / 1000}s`
        );
        sleep(wait);
        r = push();
    }
    return r;
}

/** The git this restore needs — a seam for the test. */
export interface RestoreGit {
    /** `git <args>` in the worktree; throws on failure. */
    run: (args: string[]) => string;
    /** A file's text at a ref, or null when absent there. */
    show: (ref: string, path: string) => string | null;
}

/**
 * Put the derived state the PR carries back to the merge-base (ADR 0157
 * § Option 1b, issue #6248) and commit it: the catalogue files and the Bot
 * refit artefacts checked out whole, the lockfile's header hashes rewritten
 * over the PR's rows. Returns what was carried (empty = no commit made). The
 * push is the caller's. `commit: false` stages the restore and leaves the
 * commit to the caller — `derive:restore`, the queue fixup's `derived` row
 * (issue #7653), which commits every regeneration as one.
 */
export function restoreDerivedState(
    cwd: string,
    base: string,
    git: RestoreGit,
    log: (line: string) => void,
    opts: { readonly commit?: boolean } = {}
): DerivedCarried {
    const mergeBase = git.run(["merge-base", base, "HEAD"]).trim();
    const changed = git
        // `--diff-filter=a`: a derived path the PR adds has no merge-base
        // bytes — its first ones are the PR's (issue #7653).
        .run([
            "diff",
            "--name-only",
            "--diff-filter=a",
            mergeBase,
            "HEAD",
            "--",
            ...DERIVED_PATHS,
        ])
        .split("\n")
        .filter((p) => p !== "");
    const carried = derivedCarried({
        changed,
        lockfile: () => ({
            head: git.show("HEAD", LOCKFILE_PATH),
            base: git.show(mergeBase, LOCKFILE_PATH),
        }),
        subjectsTouching: (path) =>
            git
                .run(["log", "--format=%s", `${mergeBase}..HEAD`, "--", path])
                .split("\n")
                .filter((s) => s !== ""),
    });
    if (carriesNothing(carried)) {
        log(
            `land:ready: the PR carries no derived state (${changed.length === 0 ? "no derived path changed" : "lockfile rows only"})`
        );
        return carried;
    }
    log(
        `land:ready: restoring derived state to the merge-base ${mergeBase.slice(0, 10)} (ADR 0157):\n` +
            derivedInDiffProblems(carried)
                .map((p) => `  ${p}`)
                .join("\n")
    );
    if (carried.catalogue.length > 0)
        git.run(["checkout", mergeBase, "--", ...carried.catalogue]);
    if (carried.headerKeys.length > 0) {
        const base = git.show(mergeBase, LOCKFILE_PATH);
        if (base === null)
            throw new Error(`${LOCKFILE_PATH} is absent at the merge-base`);
        const path = resolve(cwd, LOCKFILE_PATH);
        writeFileSync(
            path,
            restoreHeaderHashes(readFileSync(path, "utf8"), base)
        );
        git.run(["add", "--", LOCKFILE_PATH]);
    }
    if (opts.commit === false) return carried;
    // `--no-verify`: the bytes are the merge-base's, not a human's, and the
    // pre-commit hook would lint a 20 MB generated file.
    git.run(["commit", "-q", "--no-verify", "-m", RESTORE_COMMIT_SUBJECT]);
    return carried;
}

export const REAL_RESTORE_GIT: RestoreGit = {
    run: (args) => git(args),
    show: (ref, path) => {
        const r = spawnSync("git", ["show", `${ref}:${path}`], {
            encoding: "utf8",
            maxBuffer: 256 * 1024 * 1024,
        });
        return r.status === 0 ? r.stdout : null;
    },
};

/**
 * The hand-off push (ADR 0157): restore, commit, push to the PR's branch;
 * returns the head the queue will test — the new commit's, or the one the
 * session pushed when nothing was carried.
 */
function restoreAndPush(
    pr: number,
    headOid: string,
    branch: string
): { head: string; role: TreeRole } {
    assertPrWorktree(pr, headOid);
    git(["fetch", "-q", "origin", BASE_BRANCH]);
    // Issue #6341 — before any write: a worktree forked before the base moved
    // the land tooling would hand off with the OLD script and guard set.
    const forkPoint = git(["merge-base", "HEAD", ORIGIN_BASE]).trim();
    const stale = staleToolingRefusal(
        git(["diff", "--name-only", forkPoint, ORIGIN_BASE])
            .split("\n")
            .filter(Boolean),
        ORIGIN_BASE
    );
    if (stale !== null) throw new Error(stale);
    // Step 0 — the base-drift preflight (issue #6647): behind with nothing
    // shared → rebase and push now, so every step below judges the rebased
    // tree; behind with an overlap or a coupled artefact → refuse with the
    // list. Current → nothing. It runs AFTER the stale-tooling refusal above
    // on purpose: a base that moved the land tooling is rebased by hand and
    // re-run, so the NEW script judges the tree — this one never auto-rebases
    // there. The receipt goes under the worktree's git dir.
    const drift = preflightLandReady(pr, {
        measure: () => measureDrift({ run: git }, ORIGIN_BASE),
        openPrs: readOpenPrs,
        rebase: () => {
            const r = spawnSync("git", ["rebase", "-q", ORIGIN_BASE], {
                encoding: "utf8",
            });
            if (r.status === 0) return { ok: true };
            const why = r.stderr.trim().split("\n")[0] || "git rebase failed";
            const abort = spawnSync("git", ["rebase", "--abort"], {
                encoding: "utf8",
            });
            if (abort.status !== 0)
                throw new Error(
                    `the automatic rebase onto ${ORIGIN_BASE} failed (${why}) AND \`git rebase --abort\` failed (${abort.stderr.trim().split("\n")[0]}) — the worktree is mid-rebase; finish or abort it by hand, then re-run`
                );
            return { ok: false, why };
        },
        push: (expected) => {
            const r = spawnSync(
                "git",
                [
                    "push",
                    "-q",
                    `--force-with-lease=refs/heads/${branch}:${expected}`,
                    "origin",
                    `HEAD:refs/heads/${branch}`,
                ],
                { encoding: "utf8" }
            );
            if (r.status !== 0)
                throw new Error(
                    r.stderr
                        .trim()
                        .split("\n")
                        .find(
                            (l) => l.startsWith("!") || l.startsWith("error")
                        ) ?? "git printed no error"
                );
        },
        head: () => git(["rev-parse", "HEAD"]).trim(),
        log: console.log,
    });
    headOid = drift.head;
    // The receipt never decides the hand-off: a failed write is a NOTE.
    try {
        writeFileSync(
            resolve(
                git(["rev-parse", "--absolute-git-dir"]).trim(),
                RECEIPT_FILE
            ),
            JSON.stringify(
                buildReceipt(drift.report, drift.verdict, new Date()),
                null,
                2
            )
        );
    } catch (err) {
        console.log(
            `land:ready: NOTE — the base-drift receipt was not written (${(err as Error).message})`
        );
    }
    let carried: DerivedCarried;
    try {
        carried = restoreDerivedState(
            process.cwd(),
            ORIGIN_BASE,
            REAL_RESTORE_GIT,
            console.log
        );
    } catch (err) {
        // The tree was asserted clean at `headOid`: put it back there, so a
        // re-run does not die in `assertPrWorktree` on a half-made restore.
        spawnSync("git", ["reset", "-q", "--hard", headOid]);
        throw new Error(
            `derived-state restore failed (${(err as Error).message}) — worktree reset to ${headOid.slice(0, 10)}; fix and re-run`
        );
    }
    const decision = handOff(carried);
    if (!decision.commit) {
        ensureCorpusForDraft(process.cwd());
        return { head: headOid, role: decision.role };
    }
    const head = git(["rev-parse", "HEAD"]).trim();
    const pushed = pushWithRetry(
        () => {
            const r = spawnSync(
                "git",
                ["push", "-q", "origin", `HEAD:refs/heads/${branch}`],
                { encoding: "utf8" }
            );
            return { status: r.status, stderr: r.stderr ?? "" };
        },
        (ms) => void spawnSync("sleep", [String(ms / 1000)]),
        console.log
    );
    if (pushed.status !== 0)
        throw new Error(
            `the restore commit ${head.slice(0, 10)} could not be pushed to ${branch} (${
                pushed.stderr
                    .trim()
                    .split("\n")
                    .find((l) => l.startsWith("!") || l.startsWith("error")) ??
                "git printed no error"
            }) — it is on this branch locally: \`git push origin HEAD:${branch}\` (after a \`git pull --rebase\` if the remote moved), then re-run`
        );
    console.log(
        `land:ready: pushed ${head.slice(0, 10)} — \`${RESTORE_COMMIT_SUBJECT}\` (${carried.catalogue.length} catalogue file(s), header ${carried.headerKeys.join(", ") || "unchanged"})`
    );
    ensureCorpusForDraft(process.cwd());
    return { head, role: decision.role };
}

/**
 * A draft's `check:oracle` judges rows per row and REFUSES without the Card
 * Corpus cache (nothing would check the lockfile): one matching THIS tree's
 * pin is kept, copied from the primary checkout only when it matches, else
 * the pinned bulk is downloaded — the seeding `derive:sync` shares
 * (`lib/corpus-cache.ts`, issue #6381). None obtainable is said, and the
 * pre-queue step then names the fix (`bun run oracle:corpus`).
 */
function ensureCorpusForDraft(cwd: string): void {
    const seed = seedPinnedCorpus(
        cwd,
        primaryCheckout(cwd),
        pinnedSha(cwd),
        realCorpusSeedDeps
    );
    if (!seed.ok)
        console.log(
            `land:ready: ${seed.why} — the draft's check:oracle needs one (bun run oracle:corpus)`
        );
    else if (seed.how !== "kept")
        console.log(`land:ready: corpus cache ${seed.how} for the pin`);
}

function preQueueGate(
    pr: number,
    headOid: string,
    pushedHead: string,
    prBody: string,
    role: TreeRole
): void {
    assertPrWorktree(pr, headOid);
    const cwd = process.cwd();
    // Body/diff refusals are cheap: collected, not exited on, so one run names
    // them beside the pre-queue reds (issue #6620).
    const refusals = landRefusals({ cwd, prBody }, console.log);
    // The review line of a code PR (issue #12430, ADR 0191 §5).
    const reviewRefusal = safeReviewLineRefusal(cwd, prBody);
    if (reviewRefusal) refusals.push(`land:ready: refusing — ${reviewRefusal}`);
    const all = changedPaths(ORIGIN_BASE, cwd, true);
    const present = changedPaths(ORIGIN_BASE, cwd, false);
    // A pure revert (issue #7658) plans the `revert` lane here as in the
    // queue: no tests, and no proof receipt owed (it adds no test).
    const plan = classifyLane(
        all,
        present,
        undefined,
        contentClasses(all, ORIGIN_BASE, cwd),
        undefined,
        undefined,
        undefined,
        pureRevertOf(ORIGIN_BASE, cwd)
    );
    // Issue #7655 — land:ready's own refusal, not a `pr-checks` one: the
    // queue never reads the receipt. The head this run judges (its rebase or
    // restore, when it made one), or the one the session pushed.
    const proof = proofReceiptRefusal({
        lane: plan.lane,
        prBody,
        heads: [headOid, pushedHead],
    });
    if (proof !== null) refusals.push(`land:ready: refusing — ${proof}`);
    const t0 = Date.now();
    const { failed, failedAll, timeoutOnly, result } = runPreQueue({
        skipCostly: refusals.length > 0,
        plan,
        present,
        added: addedPaths(ORIGIN_BASE, cwd),
        exec: (command) => execLight(command, cwd, role),
        log: console.log,
        tolerate: liveContainedTolerance(cwd, console.error),
        regenerate: () =>
            execLight("bun run derive:regenerate", cwd, "draft").ok,
        restore: () => {
            git(["checkout", "-q", "HEAD", "--", ...DERIVED_PATHS]);
        },
    });
    const seconds = Math.round((Date.now() - t0) / 1000);
    if (refusals.length > 0) {
        for (const r of refusals) console.error(`✗ ${r}`);
        if (failedAll.length > 0)
            console.error(
                `✗ land:ready: red steps: ${failedAll.map((id) => `\`${id}\``).join(", ")} (${result.outcomes.map((o) => `${o.id}:${o.status}`).join(" ")}, ${seconds}s)`
            );
        console.error(
            `✗ land:ready: PR #${pr} NOT queued — its checks refuse it. Fix the PR body or diff, push, re-run.`
        );
        process.exit(1);
    }
    if (failed === null) {
        console.log(`land:ready: pre-queue check green in ${seconds}s`);
        return;
    }
    if (timeoutOnly) {
        // Issue #8063: a timeout under load says nothing the queue's own lane
        // will not re-judge; an assertion beside it would not reach here.
        const note = `land:ready: pre-queue check — ${failedAll.map((id) => `\`${id}\``).join(", ")} red only by \`Test timed out\` after ${seconds}s (load, not an assertion) — queued anyway; the queue's lane re-judges it`;
        console.log(note);
        gh(["pr", "comment", String(pr), "--body", note]);
        return;
    }
    if (process.env[PREQUEUE_ESCAPE_ENV] === "1") {
        const note = `land:ready: pre-queue check OVERRIDDEN (${PREQUEUE_ESCAPE_ENV}=1) — ${failedAll.map((id) => `\`${id}\``).join(", ")} red and queued anyway`;
        console.error(note);
        gh(["pr", "comment", String(pr), "--body", note]);
        return;
    }
    console.error(
        `✗ land:ready: ${failedAll.length} red step(s): ${failedAll.map((id) => `\`${id}\``).join(", ")} after ${seconds}s (${result.outcomes.map((o) => `${o.id}:${o.status}`).join(" ")}) — PR #${pr} NOT queued.\n` +
            (failedAll.includes(REGENERATE_STEP)
                ? `  ${REGENERATE_STEP}: ${REGENERATE_FIX}.\n`
                : "") +
            `  Fix them all in this session, commit, push, re-run. Only a red you KNOW is base's: ${PREQUEUE_ESCAPE_ENV}=1 bun run land:ready ${pr} (announced, commented on the PR).`
    );
    process.exit(1);
}

/**
 * Issue #8181 — refuse a head whose `check:lane (advisory)` is already red:
 * Mergify's repair rule would bounce the label within a minute. A head the
 * restore commit just pushed has no run yet, so nothing refuses. The same
 * announced escape as the pre-queue steps covers a red that is base's.
 */
function advisoryLaneGate(pr: number, head: string): void {
    const runs = gh([
        "api",
        "--paginate",
        `repos/{owner}/{repo}/commits/${head}/check-runs?per_page=100`,
        "--jq",
        ".check_runs[] | {id, name, headSha: .head_sha, status, conclusion} | tojson",
    ])
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as CheckRunView);
    const refusal = advisoryRedRefusal(runs, head);
    if (refusal === null) return;
    if (process.env[PREQUEUE_ESCAPE_ENV] === "1") {
        const note = `land:ready: advisory lane red OVERRIDDEN (${PREQUEUE_ESCAPE_ENV}=1) — ${refusal}; queued anyway`;
        console.error(note);
        gh(["pr", "comment", String(pr), "--body", note]);
        return;
    }
    console.error(
        `✗ land:ready: PR #${pr} NOT queued — ${refusal}. Only a red you KNOW is base's: ${PREQUEUE_ESCAPE_ENV}=1 bun run land:ready ${pr}.`
    );
    process.exit(1);
}

/**
 * Issue #8291 — a cancelled `pr-check` twin the queue reads as red: re-run it
 * BEFORE the label, or the repair-pick rule turns the label into `land-failed`
 * at once. The lane it may cancel is redone by the re-run.
 */
function cancelledTwinGate(pr: number, head: string): void {
    const repo = "{owner}/{repo}";
    const healed = healTwinBeforeLabel({
        read: () => parseTwinCheckRuns(gh(twinChecksArgs(repo, head))),
        rerun: (id) => gh(rerunArgs(repo, id)),
        sleep: (ms) => Bun.sleepSync(ms),
        now: () => Date.now(),
        say: (line) => console.error(`land:ready: ${line}`),
    });
    if (healed) return;
    console.error(
        `✗ land:ready: PR #${pr} NOT queued — the re-run of its cancelled \`pr-check\` twin did not show within ${TWIN_FLIP_TIMEOUT_MS / 1000}s; re-run \`bun run land:ready ${pr}\`.`
    );
    process.exit(1);
}

/**
 * The PR's `trusted-author` verdict, computed here exactly as `pr-gate` posts
 * it (issue #5952): the queue admits only a green one. An unreadable
 * `TRUSTED_AUTHORS` trusts nobody, which hands the PR to the runner.
 */
function queueAdmission(pr: number): GateStatus {
    const repo = "{owner}/{repo}";
    const raw = JSON.parse(gh(["api", `repos/${repo}/pulls/${pr}`])) as RestPr;
    const files = gh([
        "api",
        "--paginate",
        prFilesApiPath(repo, pr),
        "--jq",
        PR_FILES_JQ,
    ])
        .split("\n")
        .filter((l) => l.trim() !== "")
        .map((l) => JSON.parse(l) as string);
    let trusted: string[] = [];
    try {
        trusted = parseTrustedAuthors(
            gh(["variable", "get", "TRUSTED_AUTHORS"])
        );
    } catch {
        // Trusts nobody: the runner lands it.
    }
    return trustedAuthorStatus(gatePrOf(raw, files), trusted);
}

/** How long the read-back waits for Mergify's rules to act (they took ~40 s). */
const READ_BACK_WAIT_S = 75;
const READ_BACK_POLL_S = 15;

function prLabels(pr: number): string[] {
    const v = JSON.parse(
        gh(["pr", "view", String(pr), "--json", "labels"])
    ) as {
        labels: { name: string }[];
    };
    return v.labels.map((l) => l.name);
}

/**
 * After the label swap, a PR dequeued earlier on this very head is requeued
 * with Mergify's own command, then the labels are read back (issue #6163):
 * `land-failed` returning means the sticky dequeue rule fired again, and the
 * hand-off failed whatever the label swap reported.
 */
function requeueAndReadBack(
    pr: number,
    comments: PrComment[],
    headCommittedAt: string
): void {
    if (
        !needsDequeueRequeue({
            toQueue: true,
            lastDequeueAt: lastDequeueAt(comments),
            headCommittedAt,
        })
    )
        return;
    console.log(
        `land:ready: PR #${pr} was dequeued on this head — posting \`${REQUEUE_COMMENT}\` (Mergify's dequeue reason is sticky)`
    );
    gh(["pr", "comment", String(pr), "--body", REQUEUE_COMMENT]);
    for (let waited = 0; ; waited += READ_BACK_POLL_S) {
        const verdict = readBackVerdict(prLabels(pr));
        if (verdict === "relabelled-failed") {
            throw new Error(
                `PR #${pr} came back \`${FAILED_LABEL}\` — .mergify.yml's rule "a PR the queue rejects is a repair pick" fired on the sticky dequeue reason. Comment \`${REQUEUE_COMMENT}\` or push a new head, then re-run`
            );
        }
        if (verdict === "queued") return;
        if (waited >= READ_BACK_WAIT_S) {
            console.log(
                `land:ready: NOTE — PR #${pr} is not yet labelled \`${MERGIFY_QUEUED_LABEL}\` after ${waited}s; \`land-failed\` has not returned, confirm with \`gh pr view ${pr}\``
            );
            return;
        }
        spawnSync("sleep", [String(READ_BACK_POLL_S)]);
    }
}

function main(): void {
    const numbers = process.argv.slice(2).filter((a) => /^#?\d+$/.test(a));
    if (numbers.length !== 1) {
        console.error("usage: bun run land:ready <PR#>");
        process.exit(2);
    }
    const pr = Number(numbers[0].replace(/^#/, ""));
    const view = JSON.parse(
        gh([
            "pr",
            "view",
            String(pr),
            "--json",
            "state,headRefName,baseRefName,headRefOid,body,labels,closingIssuesReferences,comments,commits",
        ])
    ) as {
        state: string;
        headRefName: string;
        baseRefName: string;
        headRefOid: string;
        body: string;
        labels: { name: string }[];
        closingIssuesReferences: { number: number }[];
        comments: PrComment[];
        commits: { committedDate: string }[];
    };
    if (view.state !== "OPEN") {
        console.error(`✗ land:ready: PR #${pr} is ${view.state}, not OPEN`);
        process.exit(1);
    }
    if (view.baseRefName !== BASE_BRANCH) {
        console.error(
            `✗ land:ready: PR #${pr} targets \`${view.baseRefName}\`, not \`${BASE_BRANCH}\` — \`gh pr edit ${pr} --base ${BASE_BRANCH}\`, then re-run`
        );
        process.exit(1);
    }
    if (view.labels.some((l) => l.name === UI_OWED_LABEL)) {
        console.error(
            `✗ land:ready: PR #${pr} wears \`${UI_OWED_LABEL}\` — its check:ui walk is owed and not done; \`bun run check:ui:batch\` walks every such PR in one batch and lands the clean ones (issue #9122)`
        );
        process.exit(1);
    }
    const issue = issueOfBranch(view.headRefName);
    // The claim is checked before any label write (issue #5996).
    if (issue !== null) {
        const refusal = claimRefusal(
            issue,
            `land:ready ${pr}`,
            process.env,
            (n) => gh(issueLabelArgs(n)).split("\n").filter(Boolean)
        );
        if (refusal !== null) {
            console.error(`✗ land:ready: ${refusal}`);
            process.exit(1);
        }
    }
    const { head, role } = restoreAndPush(
        pr,
        view.headRefOid,
        view.headRefName
    );
    preQueueGate(pr, head, view.headRefOid, view.body, role);
    advisoryLaneGate(pr, head);
    if (issue !== null) {
        const body = bodyWithClosingRef(
            view.body,
            issue,
            view.closingIssuesReferences.map((r) => r.number)
        );
        if (body !== null) gh(["pr", "edit", String(pr), "--body", body]);
    }
    cancelledTwinGate(pr, head);
    const admission = queueAdmission(pr);
    const toQueue = handsToQueue({ trustedAuthor: admission.state });
    gh(labelArgs.ready(pr, { manual: !toQueue }));
    if (toQueue)
        requeueAndReadBack(
            pr,
            view.comments,
            // The restore commit's date when one was pushed: the head the
            // queue tests is that one, not the session's.
            head === view.headRefOid
                ? (view.commits.at(-1)?.committedDate ?? "")
                : git(["log", "-1", "--format=%cI", "HEAD"]).trim()
        );

    if (issue !== null) {
        gh(prOpenEditArgs(issue));
    }
    console.log(
        (toQueue
            ? `land:ready: PR #${pr} labelled \`${READY_LABEL}\` — the Mergify queue lands it`
            : `land:ready: PR #${pr} labelled \`${READY_LABEL}\` + \`${MANUAL_LABEL}\` — the owner merges it with \`bun run merge:manual ${pr}\` once its advisory lane is green (the queue refuses it: ${admission.description}); the \`owner-merge\` run emails them`) +
            (issue === null
                ? ""
                : `; issue #${issue} labelled \`${PR_OPEN_LABEL}\`, its claim is now pr-open`)
    );
}

if (import.meta.main) {
    try {
        main();
    } catch (err) {
        console.error(`✗ land:ready: ${(err as Error).message}`);
        process.exit(1);
    }
}
