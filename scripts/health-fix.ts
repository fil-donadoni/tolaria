#!/usr/bin/env bun
// `bun run health:fix` — hand a RED base tip to a fixer session (PRD issue
// #3197).
//
// `health-main.ts` leaves a durable RED verdict when the full offline gate
// fails on the base tip (ADR 0116): `last.json` plus the `RED` marker. That
// verdict is where the workflow used to end — a log path and five manual
// steps. This script is the entry point that turns it into a repair: it
// decides whether spawning a fixer is safe, spawns an INTERACTIVE Claude
// session on the `/health-fix` skill, and reads back the verdict that
// session was required to leave behind.
//
// Five refusals, each with its own one-line reason:
//
//   - no `RED` marker            — nothing to fix; this is the common case,
//                                  and it costs nothing: the marker is a
//                                  local file and no fetch is paid for a
//                                  tree with nothing wrong with it
//   - no health record at all    — a marker with no `last.json` behind it
//                                  says nothing about WHAT is red
//   - the health record is not   — the marker is about another tree state;
//     about the base tip           fixing this tip is not what it asked for
//   - the record about the tip   — a RUNNING record means another gate has
//     is not RED                   the sha and must not be raced; a GREEN
//                                  one means the marker is stale
//   - stdin is not a TTY         — no human to grill, so a spawned session
//                                  would block on its first question. This
//                                  closes an OBSERVED hole: the session that
//                                  found a RED ran `release` from
//                                  inside another Claude session. Waived by
//                                  `--headless` (issue #5589): the session
//                                  is `claude -p` on `/health-fix <sha>
//                                  --headless`, where ambiguity is `stuck`
//                                  instead of a question.
//
// Headless is the unattended repair (`health-fix.yml`): a driver
// asks `--plan <sha> --attempts N` first (`loopFixDecision`), and every
// attempt is recorded on the verdict's pivot (`lib/health-fix-attempts.ts`)
// — `attempting` before the spawn, the parsed verdict after — so the other
// machine sees what was tried and never tries it again.
//
// The return channel is a FILE, not an exit code: an interactive `claude`
// exits 0 whatever happened inside it, so `/health-fix` writes
// `fix-verdict.json` beside `last.json` as its last act. Everything that is
// not an unambiguous hand-off about the sha we asked about reads as `stuck`
// — no file, unparsable JSON, an unknown outcome, a verdict about another
// sha. Fail-closed, because the failure mode of the alternative is promoting
// a tip nobody fixed.
//
// Exit code: 0 when there is nothing to fix or the fixer handed off its repair;
// 1 on any refusal and on any `stuck` verdict.
//
// `release`'s loop around this and the skill itself import what is
// defined here.
//
// `ladder` (issue #5646) is the RED ladder's last rungs as a job
// (`health-fix.yml`): it reads the standing RED's facts off the pivot, asks
// `ladderRung` (`lib/health-ladder.ts`) for the next rung, and acts on it —
// a headless fixer attempt, the revert (`health-revert.ts`), or the stop's
// one `ready-for-human` issue. Exit 1 only when it stops (the one email).

import { spawnSync } from "node:child_process";
import {
    appendFileSync,
    closeSync,
    existsSync,
    mkdirSync,
    openSync,
    readFileSync,
    rmSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { BASE_BRANCH, ORIGIN_BASE } from "./lib/branches";
import { laddered, prOfSubject } from "./lib/health-bisect";
import type { HealthStatus } from "./lib/health-verdict";
import {
    fixAttemptStore,
    LOOP_FIX_ATTEMPTS,
    loopFixDecision,
    prsOf,
    type FixAttemptStore,
    type FixRung,
    type LoopFixDecision,
} from "./lib/health-fix-attempts";
import {
    ESCALATION_LABEL,
    escalationBody,
    escalationOf,
    escalationResolvedComment,
    escalationTitle,
    ESCALATION_TITLE_PREFIX,
    episodeFirstRed,
    FIX_ATTEMPT_TIMEOUT_MS,
    hostOfRunnerName,
    fixRecordsOf,
    inFlightForeignRepair,
    ladderRung,
    ownRepairPrs,
    MAX_HOPS,
    mayRedispatch,
    revertRecordsOf,
    resolvedEscalations,
    REVERT_UNRECORDED,
    spentHandOffs,
    verdictRunFails,
    walkEpisode,
    withoutClass,
    type Escalation,
    type ForeignRepair,
    type LadderFacts,
    type LineageCommit,
    type EpisodePr,
    type OpenEscalation,
} from "./lib/health-ladder";
import { landingsIn, subjectsBetween } from "./lib/health-batch-due";
import { closingIssueRefs } from "./lib/red-land-gate";
import {
    LADDER_ATTEMPT_ENV,
    pivotRepairOrigins,
    readPivotRepairOrigins,
    recordPivotRepairIssue,
} from "./lib/health-pivot";
import { FAILED_LABEL } from "./lib/land-labels";
import { primaryCheckout } from "./lib/primary-checkout";
import {
    evidenceStore,
    HISTORY_DEPTH,
    lineageRedStands,
    machineName,
    readVerdictLineage,
    verdictStore,
    type VerdictStore,
} from "./lib/health-verdict-store";
import { pushMergesDeclaredRepair } from "./lib/health-repair-merge";
import { onHostedRunner } from "./lib/hosted-runner";
import {
    fileReadsFittedWeights,
    repairAmberDecision,
    repairProofRun,
} from "./lib/repair-proof";

/** Health telemetry directory, relative to the primary checkout. */
export const HEALTH_DIR = join(".claude", "telemetry", "health");
/** The fixer's return channel, beside `last.json` and the `RED` marker. */
export const VERDICT_FILE = "fix-verdict.json";
/** How long a headless fixer may run before it is killed (issue #5589) —
 *  the RED ladder's bound on one attempt (issue #5646). */
export const HEADLESS_TIMEOUT_MS = FIX_ATTEMPT_TIMEOUT_MS;
/** What to type when there is no terminal to spawn into. */
export const MANUAL_COMMAND = "bun run health:fix";

/** The record `health-main.ts` writes to `last.json`. */
export interface HealthRecord {
    sha: string;
    status: HealthStatus;
    failedStep?: string;
    log?: string;
}

/** The record `/health-fix` writes to `fix-verdict.json` as its last act. */
export interface FixVerdict {
    /** The sha the session was asked about. */
    sha: string;
    /** `handed-off` (issue #7990): the repair PR is labelled `ready-to-land`;
     *  the queue merges it after the fixer exits, and the ladder watches it.
     *  `handed-off-partial` (issue #6552): the same for the instance fix, the
     *  class guard needs the owner and was filed as `classGuardIssue`. */
    outcome: "handed-off" | "handed-off-partial" | "stuck";
    /** The PR that carries the repair: required off `stuck`. */
    pr?: number;
    /** The `ready-for-human` class-guard issue; set with
     *  `handed-off-partial`. */
    classGuardIssue?: number;
    note?: string;
}

/** Is the repair in the queue? `handed-off-partial` is: only its class guard
 *  is the owner's. */
export const isHandedOff = (v: FixVerdict): boolean => v.outcome !== "stuck";

export type SpawnDecision =
    | { kind: "spawn"; sha: string; failedStep?: string }
    /** `nothingToFix` separates "the tree is fine" from "I declined": only
     *  the former is an exit 0, and a caller must not have to sniff the
     *  reason string to tell them apart. */
    | { kind: "refuse"; reason: string; nothingToFix: boolean };

export interface SpawnInputs {
    /** Is the durable `RED` marker present? */
    redMarker: boolean;
    /** The last health record, or null when none was ever written. */
    last: HealthRecord | null;
    /** The tip we are being asked to fix. */
    tip: string;
    /** Is stdin a terminal — i.e. is there a human to grill? */
    interactive: boolean;
    /** `--headless` (issue #5589): no human is expected — the fixer's
     *  ambiguity is `stuck`, so no terminal is needed. */
    headless?: boolean;
}

export function verdictPath(root: string): string {
    return join(root, HEALTH_DIR, VERDICT_FILE);
}

/**
 * The whole spawn decision, pure so every branch is enumerable in a test
 * rather than reachable only by running a real gate.
 *
 * Order is deliberate: a tree with nothing red gets "nothing to fix" even
 * with no terminal, because telling a cron job to open a terminal for a
 * green tree would be noise. The TTY check comes last, when there is
 * genuinely something a human would be asked about.
 */
export function spawnDecision(input: SpawnInputs): SpawnDecision {
    const { redMarker, last, tip, interactive, headless } = input;
    if (!redMarker) {
        return {
            kind: "refuse",
            reason: `no RED marker — nothing to fix at ${tip.slice(0, 8)}`,
            nothingToFix: true,
        };
    }
    if (last === null) {
        return {
            kind: "refuse",
            reason: "a RED marker exists but no health record was written — run 'bun run health' first",
            nothingToFix: false,
        };
    }
    if (last.sha !== tip) {
        return {
            kind: "refuse",
            reason: `health record is about ${last.sha.slice(0, 8)}, not the base tip ${tip.slice(0, 8)}`,
            nothingToFix: false,
        };
    }
    if (last.status !== "red") {
        return {
            kind: "refuse",
            reason: `health record for ${tip.slice(0, 8)} is ${last.status.toUpperCase()}, not RED — nothing to fix`,
            nothingToFix: false,
        };
    }
    if (!interactive && !headless) {
        return {
            kind: "refuse",
            reason: `stdin is not a terminal — a fixer would grill into a void. Run '${MANUAL_COMMAND}' from a terminal, or '${MANUAL_COMMAND} --headless' unattended`,
            nothingToFix: false,
        };
    }
    return { kind: "spawn", sha: tip, failedStep: last.failedStep };
}

/**
 * Parse the fixer's verdict, fail-closed. Anything that is not an
 * unambiguous hand-off about `expectedSha`, naming its PR, is `stuck` — the note says which
 * of the failure shapes it was, because "stuck" with no reason is what a
 * maintainer would have to reconstruct by hand.
 */
export function parseVerdict(
    raw: string | null,
    expectedSha: string
): FixVerdict {
    const stuck = (note: string): FixVerdict => ({
        sha: expectedSha,
        outcome: "stuck",
        note,
    });
    if (raw === null) return stuck("the fixer wrote no verdict file");

    let doc: unknown;
    try {
        doc = JSON.parse(raw);
    } catch {
        return stuck("the verdict file is not valid JSON");
    }
    if (typeof doc !== "object" || doc === null || Array.isArray(doc)) {
        return stuck("the verdict file is not a JSON object");
    }
    const record = doc as Record<string, unknown>;
    if (typeof record.sha !== "string" || record.sha.length === 0) {
        return stuck("the verdict names no sha");
    }
    if (record.sha !== expectedSha) {
        return stuck(
            `the verdict is about ${record.sha.slice(0, 8)}, not ${expectedSha.slice(0, 8)}`
        );
    }
    const note = typeof record.note === "string" ? record.note : undefined;
    const pr = typeof record.pr === "number" ? record.pr : undefined;
    if (record.outcome === "stuck") {
        return {
            sha: expectedSha,
            outcome: "stuck",
            pr,
            note: note ?? "the fixer declared itself stuck",
        };
    }
    if (
        record.outcome !== "handed-off" &&
        record.outcome !== "handed-off-partial"
    )
        return stuck(
            `the verdict outcome is ${JSON.stringify(record.outcome)}, which is not 'handed-off'`
        );
    // Fail-closed: the ladder watches a hand-off through its PR.
    if (pr === undefined || !Number.isInteger(pr) || pr <= 0)
        return stuck(`a '${record.outcome}' verdict names no PR number`);
    if (record.outcome === "handed-off-partial") {
        const guard = record.classGuardIssue;
        // Fail-closed: a partial hand-off owes the issue that carries the
        // class guard; without a real number it is not provably filed.
        if (typeof guard !== "number" || !Number.isInteger(guard) || guard <= 0)
            return stuck(
                "a 'handed-off-partial' verdict names no class-guard issue number"
            );
        return {
            sha: expectedSha,
            outcome: "handed-off-partial",
            pr,
            classGuardIssue: guard,
            note,
        };
    }
    return { sha: expectedSha, outcome: "handed-off", pr, note };
}

/** The argv that spawns the fixer session on the skill: interactive, or
 *  `claude -p` on the skill's headless mode with the caller's extra flags
 *  (the loop's `--claude-args`: permission mode, model). */
export function claudeArgs(
    sha: string,
    opts: { headless?: boolean; extra?: readonly string[] } = {}
): string[] {
    if (!opts.headless) return [`/health-fix ${sha}`];
    return ["-p", `/health-fix ${sha} --headless`, ...(opts.extra ?? [])];
}

/** `--claude-args="<flags>"`: passed to `claude` (headless only), split on
 *  whitespace — the same word-splitting a shell gives an unquoted
 *  `$CLAUDE_ARGS`. */
export function extraClaudeArgs(argv: readonly string[]): string[] {
    const a = argv.find((x) => x.startsWith("--claude-args="));
    return a
        ? a.slice("--claude-args=".length).split(/\s+/).filter(Boolean)
        : [];
}

/** `--plan <sha> --attempts N`: the loop's decision for a standing RED, one
 *  line — `attempt`, `wait: <why>` or `stop: <why>`. Exported for tests. */
export function planLine(
    store: () => FixAttemptStore,
    sha: string,
    attemptsThisRun: number,
    now = Date.now()
): string {
    let d: LoopFixDecision;
    try {
        d = loopFixDecision({
            record: store().read(sha),
            attemptsThisRun,
            max: LOOP_FIX_ATTEMPTS,
            now,
        });
    } catch (err) {
        d = loopFixDecision({
            record: null,
            error: (err as Error).message,
            attemptsThisRun,
            max: LOOP_FIX_ATTEMPTS,
            now,
        });
    }
    return d.kind === "attempt" ? "attempt" : `${d.kind}: ${d.why}`;
}

function flagValue(argv: readonly string[], flag: string): string | undefined {
    const i = argv.indexOf(flag);
    const v = i === -1 ? undefined : argv[i + 1];
    return v && !v.startsWith("-") ? v : undefined;
}

function git(args: string[], cwd: string): string {
    const r = spawnSync("git", args, { encoding: "utf8", cwd });
    if (r.status !== 0)
        throw new Error(`git ${args.join(" ")} failed: ${r.stderr.trim()}`);
    return r.stdout.trim();
}

/**
 * The RED this script would fix, read through the verdict store (issue
 * #5462): the `RED` marker and `last.json` on the file backend, the base
 * branch's `health` commit statuses on the github one — so a RED the other
 * machine found is fixed from here. An AMBER lineage (a proved repair landed)
 * is not RED: nothing to fix while health confirms. An unreadable store reads
 * as no RED, with the reason, like every other reader.
 *
 * Exported for direct testing; `store` is injectable for the same reason.
 */
export function readRedFromStore(store: () => VerdictStore): {
    redMarker: boolean;
    last: HealthRecord | null;
    error?: string;
} {
    const lineage = readVerdictLineage(store);
    const v = lineage.verdict;
    return {
        redMarker: lineageRedStands(lineage.kind),
        last: v
            ? {
                  sha: v.sha,
                  status: v.status === "amber" ? "green" : v.status,
                  failedStep: v.step,
                  log: v.log,
              }
            : null,
        ...(lineage.error ? { error: lineage.error } : {}),
    };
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

const FULL_SHA = /^[0-9a-f]{40}$/;

/** `repair-issue --issue=<N>` — `/health-fix` § 3: the issue it opened for the
 *  standing RED, so `land` recognises the PR that closes it as a repair
 *  (issue #4964). Recorded on the pivot, which both machines read. */
function repairIssueMain(args: readonly string[], cwd: string): number {
    const raw = args.find((a) => a.startsWith("--issue="))?.slice(8);
    const issue = Number(raw);
    if (!Number.isInteger(issue) || issue <= 0) {
        console.error(
            `health:fix: repair-issue needs --issue=<N>, got ${JSON.stringify(raw)}`
        );
        return 2;
    }
    // The ladder's headless fixer carries the env; a hand session does not.
    const note = recordPivotRepairIssue(cwd, issue, {
        ladder: Boolean(process.env[LADDER_ATTEMPT_ENV]),
    });
    console.log(
        note ??
            `health:fix: issue #${issue} not recorded — no RED stands on the pivot`
    );
    return 0;
}

/**
 * `amber --sha=<tip>` — `health-early`'s act on a push that merged a declared
 * repair (issue #7990): AMBER at the tip when `repairAmberDecision` says the
 * repair is proved, then `amber=true` on `$GITHUB_OUTPUT`, so the job re-gates
 * the queue (a status written with a job's token fires no event). The lineage
 * turns AMBER — picks and landings resume, the next health run confirms (GREEN
 * clears it) or refutes (the SECOND RED). Non-gating: the PR is merged
 * whatever happens here, so every outcome exits 0 but a bad argument.
 */
function amberMain(args: readonly string[], cwd: string): number {
    const sha = args.find((a) => a.startsWith("--sha="))?.slice(6);
    if (!sha || !FULL_SHA.test(sha)) {
        console.error("health:fix: amber needs --sha=<40-hex tip>");
        return 2;
    }
    try {
        const store = verdictStore(cwd);
        const decision = repairAmberDecision({
            tip: sha,
            lineage: readVerdictLineage(() => store),
            stored: () => store.read(sha),
            descendsFrom: (red) =>
                spawnSync("git", ["merge-base", "--is-ancestor", red, sha], {
                    cwd,
                }).status === 0,
            mergesRepair: () => pushMergesDeclaredRepair(cwd, sha),
            exists: (t) => existsSync(join(cwd, t)),
            unprovable: (tests) =>
                onHostedRunner()
                    ? tests.filter((t) => fileReadsFittedWeights(t, cwd))
                    : [],
            run: (tests) => repairProofRun(tests, cwd),
        });
        if (decision.kind === "none") {
            console.log(`health:fix: no AMBER — ${decision.why}`);
            return 0;
        }
        // The proof takes minutes: health may have judged the tip since.
        if (store.read(sha) !== null) {
            console.log(
                `health:fix: no AMBER — ${sha.slice(0, 8)} received a verdict during the proof`
            );
            return 0;
        }
        const out = store.write({
            sha,
            status: "amber",
            repairOf: decision.repairOf,
            machine: machineName(),
            at: new Date().toISOString(),
        });
        console.log(
            out.written
                ? `health:fix: lineage AMBER @ ${sha.slice(0, 8)} — repair of RED @ ${decision.repairOf.slice(0, 8)} proved (${decision.tests.join(", ")}); picks and landings resume, health confirms`
                : `health:fix: AMBER not written — ${out.reason}`
        );
        if (out.written && process.env.GITHUB_OUTPUT)
            appendFileSync(process.env.GITHUB_OUTPUT, "amber=true\n");
    } catch (err) {
        console.error(
            `health:fix: AMBER not written — ${(err as Error).message}`
        );
    }
    return 0;
}

function main(): void {
    const cwd = process.cwd();
    const argv = process.argv.slice(2);
    const own = argv;
    if (own[0] === "ladder") process.exit(ladderMain(own.slice(1)));
    if (own[0] === "repair-issue")
        process.exit(repairIssueMain(own.slice(1), cwd));
    if (own[0] === "amber") process.exit(amberMain(own.slice(1), cwd));
    if (own[0] === "verdict")
        process.exit(verdictMain(own.slice(1), primaryCheckout(cwd)));
    // `host`: this runner's machine, for a dispatch that must come back to
    // it (`health.yml` → `health-fix.yml`); empty off a runner.
    if (own[0] === "host") {
        console.log(hostOfRunnerName(process.env.RUNNER_NAME) ?? "");
        return;
    }
    if (own.includes("--plan")) {
        const sha = flagValue(own, "--plan");
        const attempts = Number(flagValue(own, "--attempts") ?? "0");
        if (!sha || !Number.isInteger(attempts) || attempts < 0) {
            console.error("health:fix: usage: --plan <sha> [--attempts <n>]");
            process.exit(2);
        }
        console.log(planLine(() => fixAttemptStore(cwd), sha, attempts));
        return;
    }
    const headless = own.includes("--headless");
    // Same test `release.ts` uses: `--git-common-dir` is relative only in the
    // primary checkout, and the health telemetry lives there.
    if (git(["rev-parse", "--git-common-dir"], cwd) !== ".git") {
        console.error(
            "health:fix: run from the primary checkout (the health verdict lives there)"
        );
        process.exit(2);
    }

    // On the file backend the marker is a local file, so the common case —
    // nothing red — is decided without a network round-trip. A green tree
    // must not pay for machinery it does not need.
    const red = readRedFromStore(() => verdictStore(cwd));
    if (red.error)
        console.error(
            `health:fix: the health verdict store could not be read — ${red.error}`
        );
    if (red.redMarker) git(["fetch", "origin", BASE_BRANCH, "-q"], cwd);
    const tip = git(["rev-parse", ORIGIN_BASE], cwd);

    const decision = spawnDecision({
        redMarker: red.redMarker,
        last: red.last,
        tip,
        interactive: process.stdin.isTTY === true,
        headless,
    });

    if (decision.kind === "refuse") {
        console.log(`health:fix: ${decision.reason}`);
        // Nothing red is the ordinary state, not a failure.
        process.exit(decision.nothingToFix ? 0 : 1);
    }

    const verdict = runFixer({
        cwd,
        sha: decision.sha,
        failedStep: decision.failedStep,
        headless,
        extra: extraClaudeArgs(argv),
    });
    if (verdict === null || !isHandedOff(verdict)) process.exit(1);
}

/** Where a job's quiet fixer writes its transcript: `run-quiet.sh`'s
 *  directory, so the public log never carries it (ADR 0156 Amendment I §
 *  Public logs). Exported for tests. */
export function quietLogPath(
    env: NodeJS.ProcessEnv,
    name: string,
    home = homedir()
): string {
    const dir =
        env.TOLARIA_JOB_LOG_DIR ?? join(home, ".cache", "tolaria", "jobs");
    return join(
        dir,
        `${env.GITHUB_RUN_ID ?? "local"}-${env.GITHUB_RUN_ATTEMPT ?? "0"}`,
        `${name}.log`
    );
}

/**
 * One fixer session on `sha`, recorded on the pivot before and after: the
 * spawn, the verdict file read back fail-closed, the outcome printed. Null
 * when the attempt could not be recorded unattended (a second fixer
 * elsewhere is the failure that prevents) — nothing was spawned.
 */
function runFixer(input: {
    cwd: string;
    sha: string;
    failedStep?: string;
    headless: boolean;
    extra: readonly string[];
    /** The ladder's rung and attempt; a hand or loop run names none. */
    rung?: { rung: FixRung; attempt: number };
    /** A job's fixer: its transcript goes to `quietLogPath`, not stdout. */
    quiet?: boolean;
}): FixVerdict | null {
    const { cwd, sha, headless } = input;
    console.log(
        `health:fix: spawning a fixer session for ${sha.slice(0, 8)}${input.failedStep ? ` (red at ${input.failedStep})` : ""}${input.rung ? ` — ladder attempt ${input.rung.attempt}` : ""}`
    );
    // A verdict left by an EARLIER round about this same sha would otherwise
    // be read as this round's answer.
    rmSync(verdictPath(cwd), { force: true });

    // The attempt, on the pivot BEFORE the spawn (issue #5589): the other
    // machine must see it is being tried. Unattended, a record that cannot
    // be written is a refusal — a second fixer elsewhere is the failure it
    // prevents; a human at a terminal is warned and goes on.
    const attempts = fixAttemptStore(cwd);
    const record = (
        outcome: "attempting" | "handed-off" | "stuck",
        extra: { pr?: number; classGuard?: number; note?: string } = {}
    ): string | null => {
        try {
            attempts.write({
                sha,
                outcome,
                ...(input.rung ?? {}),
                machine: machineName(),
                at: new Date().toISOString(),
                ...extra,
            });
            return null;
        } catch (err) {
            return (err as Error).message;
        }
    };
    const unrecorded = record("attempting", {
        note: headless ? "headless" : "interactive",
    });
    if (unrecorded !== null) {
        console.error(
            `health:fix: the fix attempt could not be recorded on the pivot — ${unrecorded}`
        );
        if (headless) return null;
    }

    const quietLog = input.quiet
        ? quietLogPath(process.env, `health-fix-${input.rung?.attempt ?? 1}`)
        : null;
    let fd: number | null = null;
    if (quietLog !== null) {
        mkdirSync(join(quietLog, ".."), { recursive: true });
        fd = openSync(quietLog, "a");
    }
    // stdio inherited: the session is genuinely interactive, which is the
    // whole point of the TTY refusal above.
    // The fixer is admitted past the session cap (issue #4966): a RED tip is
    // repaired FIRST, and a repair refused because three sessions are stacking
    // work on that tip is the cap defeating its own purpose. The hook
    // announces and logs the override like any other.
    const spawned = spawnSync(
        "claude",
        claudeArgs(sha, { headless, extra: input.extra }),
        {
            stdio:
                fd !== null
                    ? ["ignore", fd, fd]
                    : headless
                      ? ["ignore", "inherit", "inherit"]
                      : "inherit",
            // Unattended, a hung session must not hold the loop forever: past
            // the bound it is killed, writes no verdict, and reads `stuck`.
            ...(headless ? { timeout: HEADLESS_TIMEOUT_MS } : {}),
            cwd,
            env: {
                ...process.env,
                // `repair-issue` run by this fixer records the ladder's own.
                ...(input.rung
                    ? { [LADDER_ATTEMPT_ENV]: String(input.rung.attempt) }
                    : {}),
                // `claude -p` must not end its turn waiting on background
                // work, as an `afk-pass` job's own pass.
                ...(headless
                    ? { CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: "0" }
                    : {}),
            },
        }
    );
    if (fd !== null) {
        closeSync(fd);
        console.log(
            `health:fix: the fixer exited ${spawned.status ?? spawned.signal} — its output is kept at ${quietLog}, not in this log`
        );
    }

    let verdict = parseVerdict(readVerdictFile(cwd), sha);
    if (verdict.outcome === "stuck" && spawned.error)
        verdict = {
            ...verdict,
            note: `${verdict.note} (the session was ended: ${spawned.error.message})`,
        };
    const unrecordedOutcome = record(
        // The pivot knows `handed-off`; the partial one is that + its guard.
        verdict.outcome === "stuck" ? "stuck" : "handed-off",
        {
            pr: verdict.pr,
            classGuard: verdict.classGuardIssue,
            note: verdict.note,
        }
    );
    if (unrecordedOutcome !== null)
        console.error(
            `health:fix: the fix outcome could not be recorded on the pivot — ${unrecordedOutcome}`
        );
    if (isHandedOff(verdict)) {
        console.log(
            `health:fix: HANDED OFF${verdict.classGuardIssue ? ` (class guard left to the owner: issue #${verdict.classGuardIssue})` : ""} @ ${verdict.sha.slice(0, 8)}${verdict.pr ? ` (PR #${verdict.pr})` : ""}${verdict.note ? ` — ${verdict.note}` : ""}`
        );
        return verdict;
    }
    console.error(
        `health:fix: STUCK @ ${verdict.sha.slice(0, 8)}${verdict.pr ? ` (PR #${verdict.pr})` : ""} — ${verdict.note}`
    );
    return verdict;
}

function gh(args: string[], cwd: string): { ok: boolean; out: string } {
    const r = spawnSync("gh", args, { cwd, encoding: "utf8" });
    return {
        ok: r.status === 0,
        out: r.status === 0 ? (r.stdout ?? "") : (r.stderr ?? "").trim(),
    };
}

/** The open escalation issue for `red`, by exact title, or null. */
function escalationIssue(cwd: string, red: string): number | null {
    const title = escalationTitle(red);
    const r = gh(
        [
            "issue",
            "list",
            "--state",
            "open",
            "--label",
            ESCALATION_LABEL,
            "--search",
            `"${title}" in:title`,
            "--json",
            "number,title",
            "--limit",
            "20",
        ],
        cwd
    );
    if (!r.ok) throw new Error(`gh issue list failed: ${r.out}`);
    const list = JSON.parse(r.out || "[]") as {
        number: number;
        title: string;
    }[];
    return list.find((i) => i.title === title)?.number ?? null;
}

/**
 * Close every open escalation a GREEN lineage resolves (issue #11375).
 * Housekeeping, not a rung: it runs under `--dry-run` too (`health.yml`'s
 * only call), and every failure is logged and swallowed — the ladder's exit
 * code and `rung=` output never depend on it.
 */
function closeResolvedEscalations(cwd: string): void {
    try {
        const lineage = readVerdictLineage(() => verdictStore(cwd));
        if (lineage.error || lineage.kind !== "green") return;
        const r = gh(
            [
                "issue",
                "list",
                "--state",
                "open",
                "--label",
                ESCALATION_LABEL,
                "--search",
                `"${ESCALATION_TITLE_PREFIX}" in:title`,
                "--json",
                "number,title",
                "--limit",
                "50",
            ],
            cwd
        );
        if (!r.ok) throw new Error(`gh issue list failed: ${r.out}`);
        const resolved = resolvedEscalations({
            open: JSON.parse(r.out || "[]") as OpenEscalation[],
            lineage,
            descends: (red, green) =>
                spawnSync("git", ["merge-base", "--is-ancestor", red, green], {
                    cwd,
                }).status === 0,
        });
        for (const e of resolved) {
            const closed = gh(
                [
                    "issue",
                    "close",
                    String(e.number),
                    "--reason",
                    "completed",
                    "--comment",
                    escalationResolvedComment(e),
                ],
                cwd
            );
            console.log(
                closed.ok
                    ? `health:fix ladder: closed issue #${e.number} — RED ${e.red} resolved by GREEN @ ${e.green.slice(0, 8)}`
                    : `health:fix ladder: issue #${e.number} could not be closed — ${closed.out}`
            );
        }
    } catch (e) {
        console.error(
            `health:fix ladder: resolved escalations not swept — ${(e as Error).message}`
        );
    }
}

export function episodePrState(cwd: string, pr: number): EpisodePr {
    const r = gh(["pr", "view", String(pr), "--json", "state,labels"], cwd);
    if (!r.ok) throw new Error(`gh pr view ${pr} failed: ${r.out}`);
    const doc = JSON.parse(r.out) as {
        state: string;
        labels: { name: string }[];
    };
    const state = doc.state.toLowerCase();
    return {
        number: pr,
        state: state === "merged" || state === "closed" ? state : "open",
        landFailed: doc.labels.some((l) => l.name === FAILED_LABEL),
    };
}

/** The open and closed PRs of the base branch, with the issues each closes. */
function listPrs(cwd: string, state: "open" | "all"): PrRow[] {
    const r = gh(
        [
            "pr",
            "list",
            "--state",
            state,
            "--base",
            BASE_BRANCH,
            "--json",
            "number,body,state,labels,createdAt",
            "--limit",
            "300",
        ],
        cwd
    );
    if (!r.ok) throw new Error(`gh pr list failed: ${r.out}`);
    const rows = JSON.parse(r.out || "[]") as {
        number: number;
        body: string | null;
        state: string;
        labels: { name: string }[];
        createdAt: string | null;
    }[];
    return rows.map((p) => {
        const state = p.state.toLowerCase();
        const created = p.createdAt ? Date.parse(p.createdAt) : NaN;
        return {
            number: p.number,
            closes: closingIssueRefs(p.body ?? ""),
            pr: {
                number: p.number,
                state:
                    state === "merged" || state === "closed" ? state : "open",
                landFailed: p.labels.some((l) => l.name === FAILED_LABEL),
                createdAt: Number.isFinite(created) ? created : null,
            },
        };
    });
}

interface PrRow {
    number: number;
    closes: number[];
    pr: NonNullable<ForeignRepair["pr"]>;
}

/** The repairs declared on the pivot by someone other than the ladder, each
 *  with its newest PR (issue #6554). Throws when GitHub cannot answer. */
function readForeignRepairs(cwd: string): ForeignRepair[] {
    const { foreign } = pivotRepairOrigins(cwd);
    if (foreign.length === 0) return [];
    const prs = listPrs(cwd, "all");
    return foreign.map((issue) => ({
        issue,
        pr:
            prs
                .filter((p) => p.closes.includes(issue))
                // An open PR beats a newer closed or land-failed one.
                .sort(
                    (a, b) =>
                        Number(b.pr.state === "open") -
                            Number(a.pr.state === "open") || b.number - a.number
                )[0]?.pr ?? null,
    }));
}

/** The first-parent commits after `red` up to `tip`, newest first, or null
 *  when `tip` does not descend from `red` (issue #6766). */
function commitsSince(
    cwd: string,
    red: string,
    tip: string
): LineageCommit[] | null {
    const ancestor = spawnSync(
        "git",
        ["merge-base", "--is-ancestor", red, tip],
        { cwd }
    );
    if (ancestor.status === 1) return null;
    if (ancestor.status !== 0)
        throw new Error(`git merge-base --is-ancestor ${red} ${tip} failed`);
    // NUL-separated records: a message may hold any other character.
    const out = git(
        ["log", "--first-parent", "-z", "--format=%H%n%B", `${red}..${tip}`],
        cwd
    );
    return out
        .split("\0")
        .filter((r) => r.trim() !== "")
        .map((r) => {
            const [sha, ...body] = r.replace(/^\n+/, "").split("\n");
            return {
                sha,
                pr: prOfSubject(body[0] ?? ""),
                message: body.join("\n"),
            };
        });
}

/** The PRs that are declared repairs of the RED (issue #6766): every PR
 *  closing a repair issue on the pivot, and every PR a ladder record names. */
function declaredRepairPrs(
    cwd: string,
    episode: readonly { attempt: { pr?: number; prs?: number[] } | null }[]
): number[] {
    // Throws on an unreadable pivot: the facts then wait, never read "no
    // repair declared" and revert beside one.
    const { ladder, foreign } = readPivotRepairOrigins(cwd);
    const issues = [...ladder, ...foreign];
    const prs = new Set(
        episode.flatMap((r) => (r.attempt ? prsOf(r.attempt) : []))
    );
    if (issues.length > 0)
        for (const p of listPrs(cwd, "all"))
            if (p.closes.some((n) => issues.includes(n))) prs.add(p.number);
    return [...prs];
}

/**
 * The facts `ladderRung` decides on, read off the pivot. Every read that
 * fails lands in `error`, which waits: an outage never files an escalation.
 * The walk is `walkEpisode`'s (pure, tested); this is its I/O.
 */
export function readLadderFacts(cwd: string, tip: string): LadderFacts {
    const now = Date.now();
    const empty: LadderFacts = {
        red: null,
        secondRed: false,
        tip,
        laddered: false,
        sinceRed: null,
        repairPrs: [],
        episode: [],
        revertPrs: [],
        fixPrs: [],
        foreignRepairs: [],
        escalated: null,
        now,
    };
    const lineage = readVerdictLineage(() => verdictStore(cwd));
    if (lineage.error) return { ...empty, error: lineage.error };
    if (!lineageRedStands(lineage.kind) || !lineage.verdict) return empty;
    const red = lineage.verdict.sha;
    try {
        const verdicts = verdictStore(cwd);
        const evidence = evidenceStore(cwd);
        const attempts = fixAttemptStore(cwd);
        const ancestors = git(
            ["rev-list", "--first-parent", `--max-count=${HISTORY_DEPTH}`, red],
            cwd
        )
            .split("\n")
            .filter(Boolean);
        const { episode, standingEvidence } = walkEpisode(ancestors, {
            status: (sha) =>
                sha === red ? "red" : (verdicts.read(sha)?.status ?? null),
            attempt: (sha) => attempts.read(sha),
            evidence: (sha) => evidence.read(sha),
        });
        // One PR per culprit (issue #7656): every PR any revert record of
        // the episode names, each read once.
        const revertPrs = [
            ...new Set(revertRecordsOf(episode).flatMap(prsOf)),
        ].map((pr) => episodePrState(cwd, pr));
        // A fixer's hand-off (issue #7990): the queue decides what it became.
        const fixPrs = [...new Set(fixRecordsOf(episode).flatMap(prsOf))].map(
            (pr) => episodePrState(cwd, pr)
        );
        // Only a moved tip asks whether the RED still stands on it (issue
        // #6766): the commits since, and the PRs that are declared repairs.
        const moved = red !== tip;
        return {
            ...empty,
            red,
            secondRed: lineage.kind === "second-red",
            laddered: laddered(standingEvidence),
            sinceRed: moved ? commitsSince(cwd, red, tip) : null,
            repairPrs: moved ? declaredRepairPrs(cwd, episode) : [],
            episode,
            revertPrs,
            fixPrs,
            foreignRepairs: readForeignRepairs(cwd),
            escalated: escalationIssue(cwd, red),
            contained: lineage.kind === "contained",
            landingsSinceFirstRed:
                lineage.kind === "contained"
                    ? landingsSinceFirstRed(cwd, episode, tip)
                    : null,
        };
    } catch (e) {
        return { ...empty, red, error: (e as Error).message };
    }
}

/** Landings since the episode's FIRST RED (ADR 0163 § 5), or null when they
 *  cannot be read: an unreadable count escalates nothing — the other triggers
 *  stand, and the next run counts again. */
function landingsSinceFirstRed(
    cwd: string,
    episode: LadderFacts["episode"],
    tip: string
): number | null {
    const first = episodeFirstRed(episode);
    if (first === null) return null;
    try {
        return landingsIn(subjectsBetween(cwd, first.sha, tip));
    } catch (e) {
        console.error(
            `health:fix ladder: landings since the first RED could not be counted — ${(e as Error).message}`
        );
        return null;
    }
}

/**
 * The transition (ADR 0163 § 5): the standing verdict is rewritten without
 * its class, which blocks the queue (`lineageOf` answers `red`). False when
 * the write was declined or failed — the next run decides again; the email is
 * owed only once it stands.
 */
function makeBlocking(cwd: string, red: string, esc: Escalation): boolean {
    try {
        const store = verdictStore(cwd);
        const stored = store.read(red);
        if (stored === null || stored.status !== "red") return false;
        const out = store.write(withoutClass(stored, new Date().toISOString()));
        if (!out.written) {
            console.error(
                `health:fix ladder: the RED could not be made blocking — ${out.reason ?? "declined"}`
            );
            return false;
        }
        console.log(
            `health:fix ladder: ESCALATED (${esc.trigger}) — ${esc.why}; ${red.slice(0, 8)} now blocks the queue`
        );
        return true;
    } catch (e) {
        console.error(
            `health:fix ladder: the RED could not be made blocking — ${(e as Error).message}`
        );
        return false;
    }
}

/**
 * `health:fix verdict [--why=<text>]` — the `Verdict` step of `health.yml`
 * (ADR 0163 § 5): exit 1, GitHub's failed-run email, unless the RED standing
 * is contained. Only called when the ladder step did not succeed.
 */
function verdictMain(argv: readonly string[], cwd: string): number {
    const lineage = readVerdictLineage(() => verdictStore(cwd));
    const fails = verdictRunFails({
        ladderSucceeded: false,
        kind: lineage.kind,
        readError: lineage.error,
    });
    if (!fails) {
        console.log(
            "health:fix verdict: the RED is contained — it stops the release, not the queue, and sends no email"
        );
        return 0;
    }
    const why =
        argv.find((a) => a.startsWith("--why="))?.slice("--why=".length) ??
        "health is RED or INFRA";
    console.log(`::error::${why}`);
    return 1;
}

function runUrl(): string | undefined {
    const {
        GITHUB_SERVER_URL: s,
        GITHUB_REPOSITORY: r,
        GITHUB_RUN_ID: id,
    } = process.env;
    return s && r && id ? `${s}/${r}/actions/runs/${id}` : undefined;
}

/** Tells the job to dispatch the ladder again — the rung just tried is over
 *  and recorded, the next is the next run's — within `MAX_HOPS`. */
function redispatch(hop: number): void {
    if (!mayRedispatch(hop)) {
        console.error(
            `health:fix ladder: hop ${hop} is the chain's last (${MAX_HOPS}) — no further dispatch; health's next run asks again`
        );
        return;
    }
    const out = process.env.GITHUB_OUTPUT;
    if (out) appendFileSync(out, `redispatch=true\nhop=${hop + 1}\n`);
    console.log("health:fix ladder: the next rung is the next run's");
}

/**
 * A stuck attempt's repair PRs leave the queue: an open PR closing one of
 * the RED's declared repair issues is admitted under RED, and the next
 * rung (attempt 2, the revert) must not land beside it. Never fatal.
 */
function withdrawRepairPrs(cwd: string, attempt: number): void {
    // Only what THIS attempt recorded: an interactive session's declared
    // repair is its own, and may be the one that lands (issue #6554).
    const { ladder } = pivotRepairOrigins(cwd);
    if (ladder.length === 0) return;
    let prs: PrRow[];
    try {
        prs = listPrs(cwd, "open");
    } catch (e) {
        console.error(
            `health:fix ladder: the repair PRs could not be listed — ${(e as Error).message}`
        );
        return;
    }
    withdrawPrs(
        cwd,
        ownRepairPrs(prs, ladder),
        `fixer attempt ${attempt} ended stuck`
    );
}

function withdrawPrs(cwd: string, prs: readonly number[], why: string): void {
    for (const number of prs) {
        const closed = gh(
            [
                "pr",
                "close",
                String(number),
                "--comment",
                `Closed by the RED ladder: ${why}, and the next rung must not land beside this repair.`,
            ],
            cwd
        );
        console.log(
            closed.ok
                ? `health:fix ladder: withdrew PR #${number} from the queue`
                : `health:fix ladder: PR #${number} could not be closed — ${closed.out}`
        );
    }
}

/**
 * `health:fix ladder [--dry-run] [--claude-args="…"]` — one rung of the RED
 * ladder (issue #5646). Exit 1 ONLY for the stop (the one email); every
 * other rung, and any unexpected error (read as `wait`), exits 0.
 * `LADDER_HOP` is the run's place in a `Next rung` chain.
 */
function ladderMain(argv: readonly string[]): number {
    try {
        return ladderRun(argv);
    } catch (e) {
        console.error(
            `health:fix ladder: wait — the run failed before a rung (${(e as Error).message}); health's next run asks again`
        );
        return 0;
    }
}

function ladderRun(argv: readonly string[]): number {
    const cwd = primaryCheckout(process.cwd());
    const dryRun = argv.includes("--dry-run");
    const hop = Number(process.env.LADDER_HOP || "0");
    git(["fetch", "--no-tags", "--quiet", "origin", BASE_BRANCH], cwd);
    const tip = git(["rev-parse", ORIGIN_BASE], cwd);
    const facts = readLadderFacts(cwd, tip);
    const rung = ladderRung(facts);
    const escalation = escalationOf(facts, rung);
    const label =
        rung.kind === "fix" || rung.kind === "revert"
            ? `${rung.kind} (attempt ${rung.attempt})`
            : rung.kind;
    console.log(`health:fix ladder: ${label} — ${rung.why}`);
    // `health.yml` asks with `--dry-run` whether a ladder run is owed.
    const idle =
        rung.kind === "none" || rung.kind === "wait" || rung.kind === "hold";
    if (escalation !== null)
        console.log(
            `health:fix ladder: a Contained RED becomes blocking (${escalation.trigger}) — ${escalation.why}`
        );
    // An escalation owed on an idle rung is a run of its own: `escalate`.
    if (process.env.GITHUB_OUTPUT)
        appendFileSync(
            process.env.GITHUB_OUTPUT,
            `rung=${idle && escalation !== null ? "escalate" : rung.kind}\n`
        );
    // No RED stands: an escalation left open on a RED health has since
    // read GREEN past is closed here (issue #11375), dry run or not.
    if (facts.red === null && !facts.error) closeResolvedEscalations(cwd);
    if (idle && escalation === null) return 0;
    if (dryRun) {
        console.log("health:fix ladder: (dry run) nothing acted on");
        return 0;
    }
    const red = facts.red as string;
    if (escalation !== null) {
        if (!makeBlocking(cwd, red, escalation)) return 0;
        // The stop below is the email; any other rung is the next run's, now
        // that the RED blocks — and this run is the one that fails.
        if (rung.kind !== "stop") {
            if (rung.kind === "fix" || rung.kind === "revert") redispatch(hop);
            return 1;
        }
    }
    // A hand-off the queue refused or sat on: spent, and the rung below must
    // not land beside it (issue #7990).
    withdrawPrs(cwd, spentHandOffs(facts), "a spent hand-off");
    if (rung.kind === "fix") {
        // Belt and braces: a repair declared since the facts were read
        // (issue #6554) — read again, fresh, before a fixer is spawned.
        const declared = inFlightForeignRepair(
            readForeignRepairs(cwd),
            Date.now()
        );
        if (declared !== null) {
            console.log(
                `health:fix ladder: attempt ${rung.attempt} refuses to start — PR #${declared.pr} (issue #${declared.issue}) is a declared repair in flight`
            );
            return 0;
        }
        const verdict = runFixer({
            cwd,
            sha: red,
            headless: true,
            extra: extraClaudeArgs(argv),
            rung: { rung: "fix", attempt: rung.attempt },
            quiet: process.env.GITHUB_ACTIONS === "true",
        });
        // Not recorded: nothing changed on the pivot, so a re-dispatch
        // would take the same rung — health's next run asks again.
        if (verdict === null) return 0;
        if (!isHandedOff(verdict)) {
            withdrawRepairPrs(cwd, rung.attempt);
            redispatch(hop);
        }
        return 0;
    }
    if (rung.kind === "revert") {
        const r = spawnSync(
            "bun",
            [
                join(import.meta.dir, "health-revert.ts"),
                "--sha",
                red,
                // Every culprit the bisect named: one PR reverts them all
                // (issue #7446).
                ...rung.culprits.flatMap((c) => ["--culprit", c.sha]),
                // The tip the facts were read on: a commit landed since was
                // never checked for a declared repair (issue #6766).
                "--base",
                tip,
                "--attempt",
                String(rung.attempt),
                "--why",
                rung.why,
            ],
            { cwd, stdio: "inherit", env: process.env }
        );
        // 0: queued — the queue and health decide next. 4: nothing recorded.
        // Otherwise (3 conflict, 1 a failed try) the record says what
        // happened and the next run decides on it.
        if (r.status !== 0 && r.status !== REVERT_UNRECORDED) redispatch(hop);
        return 0;
    }
    // stop — the marker first (a failed filing still emails once), then one
    // `ready-for-human` issue, one failed run.
    try {
        fixAttemptStore(cwd).write({
            sha: red,
            outcome: "stuck",
            rung: "stop",
            attempt: 1,
            machine: machineName(),
            at: new Date().toISOString(),
            note: rung.why.slice(0, 80),
        });
    } catch (e) {
        console.error(
            `health:fix ladder: the stop marker could not be recorded — ${(e as Error).message}`
        );
    }
    const title = escalationTitle(red);
    let evidence: string | null = null;
    try {
        evidence = evidenceStore(cwd).read(red);
    } catch {
        evidence = null;
    }
    const filed = gh(
        [
            "issue",
            "create",
            "--title",
            title,
            "--body",
            escalationBody({ red, why: rung.why, evidence, runUrl: runUrl() }),
            "--label",
            ESCALATION_LABEL,
            "--label",
            "bug",
            "--label",
            "area:workflow",
        ],
        cwd
    );
    console.error(
        filed.ok
            ? `health:fix ladder: STOPPED — filed ${filed.out.trim()}`
            : `health:fix ladder: STOPPED — the escalation issue could not be filed: ${filed.out}`
    );
    return 1;
}

if (import.meta.main) {
    main();
}
