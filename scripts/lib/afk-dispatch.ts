// The AFK dispatcher's decisions (issue #5649, PRD #5620, ADR 0156
// Amendment I § The pass is dispatched, not just triggered).
//
// ONE dispatcher run at a time (`.github/workflows/afk-dispatch.yml`'s
// concurrency group) reads the queue, the runners, the passes' runs and
// records, and the health verdict; this module turns those facts into:
//
//   * a HOLD — dispatch nothing this time, and say why: the base is RED, a
//     usage-limit reset time has not passed, the token budget is spent, or
//     three consecutive passes failed (the one hold that fails the run, once,
//     so GitHub sends one email rather than one per sweep);
//   * an AGED REPAIR notice — under a hold, a `land-failed` PR waiting past
//     `afkDispatch.repairAgeHours` fails the run once too (issue #5957);
//   * the CLAIM FACTS the picker (`lib/picker.ts`) judges claims by — which
//     claims a live `afk-pass` run, an open PR in the queue or a session
//     outside the pipeline still holds;
//   * the DISPATCHES — as many as there are free `pass` runner slots, dead
//     passes' pushed work first (pinned to the host that ran them while that
//     host is online), then the picker's plan.
//
// PURE — no clock, no network, no git: `scripts/afk-dispatch.ts` gathers the
// facts and performs the claims, releases and dispatches.

import {
    sumWindow,
    weightedTokens,
    pctOfBudget,
    DEFAULT_WEIGHTS,
    type Categories,
    type CategoryWeights,
    type UsageRecord,
    type WeightClass,
} from "./usage-window";
import { claimFate, type JudgedClaim, type PickResult } from "./picker";
import type { PassRunState } from "./claim-verdict";
import type { RepairItem } from "./queue-plan";
import type { HostLoadReport } from "./host-load";
import { CLAIM_LABEL, HAND_BACK_LABEL, releaseEditArgs } from "./claim-labels";
import { FAILED_LABEL, READY_LABEL } from "./land-labels";

// ─────────────────────────────────────────────────────────────────────────
// Conventions shared with `afk-pass.yml` (issue #5650)
// ─────────────────────────────────────────────────────────────────────────

/** The pass workflow the dispatcher dispatches. Absent on the default
 *  branch = the dispatcher has nothing to dispatch to and holds. */
export const PASS_WORKFLOW = "afk-pass.yml";

/** `afk-pass.yml`'s `run-name` starts with this, then the issue number:
 *  `afk-pass #5649`. It is how a run names its claim without a per-run API
 *  call. */
export const PASS_RUN_PREFIX = "afk-pass #";

/** The artifact each pass uploads: one `PassRecord` as `record.json`. */
export const PASS_RECORD_ARTIFACT = "afk-pass-record";

/** `afk-dispatch.yml`'s `run-name` carries this when the owner dispatched it
 *  with `ack_failures` — the end of a failure streak (see `failureStreak`). */
export const ACK_MARKER = "failures acknowledged";

/** Consecutive failed passes that pause the dispatcher (ADR 0156 Amendment
 *  I: "a pause after three consecutive failed passes"). */
export const FAILURE_STREAK_LIMIT = 3;

/** Run conclusions that count as a FAILED pass. `cancelled` (the kill
 *  switch, a paused runner) and `skipped` say nothing about the pass and are
 *  passed over; everything else ends a streak. */
const FAILED_CONCLUSIONS = new Set(["failure", "timed_out", "startup_failure"]);
const NEUTRAL_CONCLUSIONS = new Set(["cancelled", "skipped", ""]);

/** The issue a pass run is for, from its run name; `null` for any other
 *  title (a hand-dispatched run without the convention). */
export function passRunIssue(title: string): number | null {
    if (!title.startsWith(PASS_RUN_PREFIX)) return null;
    const m = /^(\d+)\b/.exec(title.slice(PASS_RUN_PREFIX.length));
    return m ? Number(m[1]) : null;
}

/** One `afk-pass` (or `afk-dispatch`) workflow run, as `gh run list` reads it. */
export interface WorkflowRun {
    id: number;
    title: string;
    /** `queued`, `in_progress`, `completed`, `waiting`, `pending`, `requested`. */
    status: string;
    /** Set once `completed`: `success`, `failure`, `cancelled`, … */
    conclusion: string | null;
    createdAt: string;
    updatedAt: string;
    /** The host a WAITING run is pinned to (its job's `host:<name>` label;
     *  issue #14058). Absent or `null` = unpinned: any host may take it. */
    pinnedHost?: string | null;
}

/** The `gh run list --json` fields a `WorkflowRun` is read from. */
export const WORKFLOW_RUN_FIELDS =
    "databaseId,displayTitle,status,conclusion,createdAt,updatedAt";

/** `gh run list --json WORKFLOW_RUN_FIELDS` → `WorkflowRun`s. Throws on a
 *  torn answer: the caller decides what unreadable means. */
export function parseWorkflowRuns(text: string): WorkflowRun[] {
    const rows = JSON.parse(text) as {
        databaseId: number;
        displayTitle: string;
        status: string;
        conclusion: string | null;
        createdAt: string;
        updatedAt: string;
    }[];
    return rows.map((r) => ({
        id: r.databaseId,
        title: r.displayTitle,
        status: r.status,
        conclusion: r.conclusion || null,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
    }));
}

const isActive = (r: WorkflowRun): boolean => r.status !== "completed";

/** Issues a not-yet-finished `afk-pass` run holds: a repair already under way
 *  is not dispatched again (issue #6795). */
export function livePassIssues(passRuns: readonly WorkflowRun[]): Set<number> {
    const live = new Set<number>();
    for (const r of passRuns) {
        const n = passRunIssue(r.title);
        if (n !== null && isActive(r)) live.add(n);
    }
    return live;
}
const isWaiting = (r: WorkflowRun): boolean =>
    isActive(r) && r.status !== "in_progress";
const ms = (iso: string): number => Date.parse(iso);

// ─────────────────────────────────────────────────────────────────────────
// The pass record
// ─────────────────────────────────────────────────────────────────────────

/**
 * What one pass leaves behind for the dispatcher and the weekly report — the
 * job summary's numbers as JSON, no Claude output (ADR 0156 Amendment I §
 * Public logs). Written by `afk-pass` (issue #5650).
 */
export interface PassRecord {
    version: 1;
    issue: number;
    pr: number | null;
    outcome: string;
    /** The machine the pass ran on (`host:<name>` label's name). */
    host: string;
    startedAt: string;
    endedAt: string;
    durationS: number;
    /** Tokens per model, `usage-window`'s categories — weighted here by the
     *  same table the local reading uses, so one machine's pass and the
     *  other's transcript are one currency. */
    models: Record<string, Categories>;
    costUsd: number | null;
    /** When the pass hit the subscription's usage limit: when it resets. */
    usageLimitResetAt: string | null;
    /** The dispatch was a resume (`AFK_RESUME`), not a fresh pick — the
     *  resume breaker's input (issue #12065). Absent on older records. */
    resume?: boolean;
    /** The issue's PR head SHA when the pass ended; `null` = no PR, absent =
     *  an older record (issue #12065). */
    prHead?: string | null;
    /** The issue's PR labels when the pass ended (issue #12065). */
    prLabels?: string[];
}

const num = (v: unknown): number =>
    typeof v === "number" && Number.isFinite(v) ? v : 0;

/** A record read off an artifact, or `null` for anything malformed — one
 *  torn artifact must not stop the dispatcher. */
export function parsePassRecord(text: string): PassRecord | null {
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch {
        return null;
    }
    if (typeof raw !== "object" || raw === null) return null;
    const r = raw as Record<string, unknown>;
    if (r.version !== 1) return null;
    if (typeof r.issue !== "number" || typeof r.host !== "string") return null;
    if (typeof r.endedAt !== "string" || !Number.isFinite(ms(r.endedAt)))
        return null;
    const models: Record<string, Categories> = {};
    if (typeof r.models === "object" && r.models !== null) {
        for (const [model, c] of Object.entries(
            r.models as Record<string, Record<string, unknown>>
        )) {
            if (typeof c !== "object" || c === null) continue;
            models[model] = {
                input: num(c.input),
                output: num(c.output),
                cacheCreation: num(c.cacheCreation),
                cacheRead: num(c.cacheRead),
            };
        }
    }
    const reset =
        typeof r.usageLimitResetAt === "string" &&
        Number.isFinite(ms(r.usageLimitResetAt))
            ? r.usageLimitResetAt
            : null;
    return {
        version: 1,
        issue: r.issue,
        pr: typeof r.pr === "number" ? r.pr : null,
        outcome: typeof r.outcome === "string" ? r.outcome : "unknown",
        host: r.host,
        startedAt: typeof r.startedAt === "string" ? r.startedAt : r.endedAt,
        endedAt: r.endedAt,
        durationS: num(r.durationS),
        models,
        costUsd: typeof r.costUsd === "number" ? r.costUsd : null,
        usageLimitResetAt: reset,
        ...(typeof r.resume === "boolean" ? { resume: r.resume } : {}),
        ...(typeof r.prHead === "string" || r.prHead === null
            ? { prHead: r.prHead }
            : {}),
        ...(Array.isArray(r.prLabels) &&
        r.prLabels.every((l) => typeof l === "string")
            ? { prLabels: r.prLabels as string[] }
            : {}),
    };
}

// ─────────────────────────────────────────────────────────────────────────
// Holds
// ─────────────────────────────────────────────────────────────────────────

export interface BudgetConfig {
    /** Weighted tokens per window (`usage:window`'s unit); `<= 0` = unset. */
    budget: number;
    /** Percentage of `budget` past which nothing new is dispatched. */
    maxPct: number;
    /** The trailing window, hours. */
    hours: number;
}

export interface BudgetReading {
    weighted: number;
    pct: number;
    /** Of `weighted`, what the other machines' pass records added. */
    remote: number;
}

/**
 * The budget reading: this machine's own transcripts (every session on it —
 * the owner's and the passes it ran) plus the pass records of OTHER machines
 * that ended inside the window. A record of this machine is skipped: its
 * tokens are already in the local transcripts. A record that started before
 * the window counts whole — the reading errs toward spent.
 */
export function budgetReading(
    local: Record<string, Categories>,
    records: readonly PassRecord[],
    thisHost: string,
    sinceMs: number,
    budget: number,
    weights: Record<WeightClass, CategoryWeights> = DEFAULT_WEIGHTS
): BudgetReading {
    const localWeighted = weightedTokens({ models: local }, weights);
    const remoteRows: UsageRecord[] = records
        .filter((r) => r.host !== thisHost && ms(r.endedAt) >= sinceMs)
        .flatMap((r) =>
            Object.entries(r.models).map(([model, c]) => ({
                tsMs: ms(r.endedAt),
                model,
                ...c,
            }))
        );
    const remote = weightedTokens(sumWindow(remoteRows, sinceMs), weights);
    const weighted = localWeighted + remote;
    return { weighted, pct: pctOfBudget(weighted, budget), remote };
}

/** The step of `afk-pass.yml` that uploads the pass record. It runs under
 *  `if: always()`: a run whose runner is alive concludes it, success or
 *  failure, whatever the pass did. */
export const PASS_RECORD_UPLOAD_STEP = "Upload the pass record";

/** The step of `afk-pass.yml` that runs the pass. The runner cancels it when
 *  GitHub fails the job renewal (issue #8400). */
export const PASS_STEP = "afk:pass";

/** One step of a pass job, as `gh run view --json jobs` reads it. */
export interface JobStep {
    name: string;
    conclusion: string | null;
}

/**
 * A pass run LOST with its runner (issue #8062): the job exists but never
 * concluded its always-run record-upload step, so no record was ever
 * written — there is no reading to lose. Distinct from a record that exists
 * and cannot be parsed or downloaded, which stays an unknown fact. No job
 * at all is not "lost" (nothing is known about it): the caller keeps it
 * unreadable.
 *
 * A second shape (issue #8400): GitHub fails the job renewal, the runner
 * cancels the job and kills the pass tree, and its healthy always-run steps
 * still conclude — the upload finds no file and reports `success`. That
 * concluded upload proves nothing, so a pass step concluded `cancelled` is
 * lost too. The caller consults this only when no record could be read: a
 * cancelled run that did upload one keeps it.
 *
 * A lost run is charged NOTHING to the budget: its tokens are unknowable
 * (the transcript died with the runner) and the host that lost it is
 * offline, so it cannot be spending either. The gap is named in the job
 * summary, never hidden.
 */
export function isLostRun(jobs: readonly (readonly JobStep[])[]): boolean {
    if (jobs.length === 0) return false;
    return jobs.every(
        (steps) =>
            steps.some(
                (s) => s.name === PASS_STEP && s.conclusion === "cancelled"
            ) ||
            !steps.some(
                (s) =>
                    s.name === PASS_RECORD_UPLOAD_STEP &&
                    (s.conclusion === "success" || s.conclusion === "failure")
            )
    );
}

/** The latest usage-limit reset still in the future, or `null`. */
export function usageLimitResetAt(
    records: readonly PassRecord[],
    nowMs: number
): string | null {
    let best: string | null = null;
    for (const r of records) {
        const at = r.usageLimitResetAt;
        if (at === null || ms(at) <= nowMs) continue;
        if (best === null || ms(at) > ms(best)) best = at;
    }
    return best;
}

export interface FailureStreak {
    /** Consecutive failed passes, newest first, since the last ack. */
    runs: WorkflowRun[];
    /** The streak reached the limit and no dispatcher run has failed since:
     *  THIS run fails, so GitHub sends the one email. */
    notify: boolean;
}

/**
 * The failure streak of ONE host's runs (`hostStreaks` is the dispatcher's
 * reading, per host): completed pass runs, newest first, after the owner's
 * last acknowledgement (a dispatcher run whose name carries `ACK_MARKER`),
 * counted until the first that did not fail; a neutral conclusion is passed
 * over. A run LOST with its runner (`isLost`, issue #8315) is passed over the
 * same way: it neither counts nor breaks the streak, since no pass did
 * anything wrong — a host outage would otherwise trip the hold with three
 * simultaneous losses. The reading is the caller's (it owns the job read) and
 * fails closed: a run whose jobs cannot be read is not lost, so it counts as
 * failed. `notify` holds until a dispatcher run has FAILED (completed) since
 * the moment the streak reached the limit — one email per streak, not one
 * per sweep.
 */
export function failureStreak(
    passRuns: readonly WorkflowRun[],
    dispatchRuns: readonly WorkflowRun[],
    isLost: (run: WorkflowRun) => boolean = () => false
): FailureStreak {
    // One host: the per-host walk (issue #10632) with every run on it.
    const one = "all";
    return (
        hostStreaks(passRuns, dispatchRuns, isLost, () => one, [one])[one] ?? {
            runs: [],
            notify: false,
        }
    );
}

/** A streak's `notify`, from its failed runs (newest first). */
function streakOf(
    runs: WorkflowRun[],
    dispatchRuns: readonly WorkflowRun[]
): FailureStreak {
    if (runs.length < FAILURE_STREAK_LIMIT) return { runs, notify: false };
    const reachedMs = ms(runs[runs.length - FAILURE_STREAK_LIMIT].updatedAt);
    // By COMPLETION time: the dispatcher run a failing pass sends at its end
    // is CREATED before that pass completes, yet it is the one that emails.
    const notified = dispatchRuns.some(
        (r) => r.conclusion === "failure" && ms(r.updatedAt) >= reachedMs
    );
    return { runs, notify: !notified };
}

/** The host a pass run is charged to when its runner cannot be read: fails
 *  closed — three such failures hold every host, as before issue #10632. */
export const UNKNOWN_HOST = "unknown";

/** The most host reads one `hostStreaks` walk makes: a host online but
 *  idle never closes, and without a bound its walk would read every run in
 *  the window. It is also the quarantine's PROBATION: a quarantined host
 *  runs no pass, so its failures sink under the healthy hosts' runs; once
 *  this many newer passes ran elsewhere the walk no longer reaches them and
 *  the host is tried again — still broken, it is quarantined after three
 *  more failures, with a new email. The ack lifts it at once. */
export const HOST_STREAK_MAX_READS = 60;

/** Each host's failure streak (issue #10632), keyed by host. */
export type HostStreaks = Record<string, FailureStreak>;

/**
 * The failure streak PER HOST (issue #10632): one machine logged out of
 * `claude` failed every pass it ran in 2 s, and the global streak paused the
 * two healthy machines with it for three days. The same rules as
 * `failureStreak` — after the last ack, a neutral conclusion and a lost run
 * passed over, counted until the first run that did not fail — applied to
 * each host's own runs. `hostOf` is the caller's (a jobs read), asked only
 * for the runs the walk counts or that close a host; the walk stops once
 * every host in `known` is closed, or after `HOST_STREAK_MAX_READS` reads.
 * An unreadable host charges `UNKNOWN_HOST`.
 */
export function hostStreaks(
    passRuns: readonly WorkflowRun[],
    dispatchRuns: readonly WorkflowRun[],
    isLost: (run: WorkflowRun) => boolean,
    hostOf: (run: WorkflowRun) => string | null,
    known: readonly string[]
): HostStreaks {
    const acks = dispatchRuns
        .filter((r) => r.title.includes(ACK_MARKER))
        .map((r) => ms(r.createdAt));
    const ackMs = acks.length ? Math.max(...acks) : -Infinity;
    const completed = passRuns
        .filter((r) => !isActive(r) && ms(r.updatedAt) > ackMs)
        .sort((a, b) => ms(b.updatedAt) - ms(a.updatedAt));
    const failed: Record<string, WorkflowRun[]> = {};
    const closed = new Set<string>();
    const allKnownClosed = () =>
        known.length > 0 && known.every((h) => closed.has(h));
    let reads = 0;
    for (const r of completed) {
        if (allKnownClosed() || reads >= HOST_STREAK_MAX_READS) break;
        const c = r.conclusion ?? "";
        const fails = FAILED_CONCLUSIONS.has(c);
        if (!fails && NEUTRAL_CONCLUSIONS.has(c)) continue;
        if (fails && c === "failure" && isLost(r)) continue;
        reads++;
        const host = hostOf(r) ?? UNKNOWN_HOST;
        if (closed.has(host)) continue;
        if (!fails) {
            closed.add(host);
            continue;
        }
        const runs = (failed[host] ??= []);
        runs.push(r);
        // Quarantined: a longer streak changes nothing, so the host closes
        // and the walk can stop once every known host is placed.
        if (runs.length >= FAILURE_STREAK_LIMIT) closed.add(host);
    }
    const out: HostStreaks = {};
    for (const [host, runs] of Object.entries(failed))
        out[host] = streakOf(runs, dispatchRuns);
    return out;
}

/** The hosts whose streak reached `FAILURE_STREAK_LIMIT`, sorted. */
export function quarantinedHosts(streaks: HostStreaks): string[] {
    return Object.entries(streaks)
        .filter(([, s]) => s.runs.length >= FAILURE_STREAK_LIMIT)
        .map(([h]) => h)
        .sort();
}

/** Quarantined hosts whose streak has sent no email yet: the run fails once
 *  for them even when the healthy hosts keep dispatching. */
export function quarantineToNotify(streaks: HostStreaks): string[] {
    return quarantinedHosts(streaks).filter((h) => streaks[h].notify);
}

export type Hold =
    | { kind: "disabled"; message: string }
    | { kind: "no-pass-workflow"; message: string }
    | { kind: "records-unknown"; message: string }
    | { kind: "failure-streak"; message: string; notify: boolean }
    | { kind: "usage-limit"; message: string; until: string }
    | { kind: "no-budget"; message: string }
    | { kind: "budget"; message: string; reading: BudgetReading };

export interface HoldInput {
    /** `afk-dispatch.yml` itself is enabled: a run queued before the kill
     *  switch still executes, and must start nothing. */
    dispatcherActive: boolean;
    /** Completed pass runs in the window whose record could not be read —
     *  their tokens and usage-limit reset would be missing from the reading. */
    missingRecords: number;
    /** `afk-pass.yml` exists and is enabled on the default branch. */
    passWorkflowActive: boolean;
    /** Each host's failure streak (`hostStreaks`, issue #10632). */
    streaks: HostStreaks;
    /** Hosts with an online `pass` runner: the hold stands only once every
     *  one of them is quarantined. */
    onlineHosts: readonly string[];
    usageLimitResetAt: string | null;
    budget: BudgetConfig;
    reading: BudgetReading;
}

/** The run ids a quarantine names: each host's newest three. */
function streakRunIds(streaks: HostStreaks, hosts: readonly string[]): string {
    return hosts
        .flatMap((h) =>
            streaks[h].runs.slice(0, FAILURE_STREAK_LIMIT).map((r) => r.id)
        )
        .join(", ");
}

/**
 * The `failure-streak` hold (issue #10632): only when no healthy host is
 * left — every online `pass` host quarantined — or when the streak sits on
 * `UNKNOWN_HOST` (fail closed: those failures may be any host's). One
 * quarantined host among healthy ones is no hold: `passSlots` drops its
 * runners and the healthy hosts keep dispatching. Host names stay off the
 * public log: counts and run ids only.
 */
function streakHold(
    streaks: HostStreaks,
    onlineHosts: readonly string[]
): Hold | null {
    const quarantined = quarantinedHosts(streaks);
    if (quarantined.length === 0) return null;
    const healthy = onlineHosts.filter((h) => !quarantined.includes(h));
    if (!quarantined.includes(UNKNOWN_HOST) && healthy.length > 0) return null;
    return {
        kind: "failure-streak",
        notify: quarantined.some((h) => streaks[h].notify),
        message:
            `${FAILURE_STREAK_LIMIT} consecutive failed passes on ${quarantined.includes(UNKNOWN_HOST) ? "runners that cannot be read" : `every pass host (${quarantined.length})`} (runs ${streakRunIds(streaks, quarantined)}) — paused. ` +
            `Read the runs, then \`gh workflow run afk-dispatch.yml -f ack_failures=true\` to resume`,
    };
}

/** The log line for hosts quarantined while others dispatch (issue #10632),
 *  or null. */
export function quarantineLine(streaks: HostStreaks): string | null {
    const q = quarantinedHosts(streaks);
    if (q.length === 0) return null;
    return (
        `quarantined: ${q.length} pass host(s), ${FAILURE_STREAK_LIMIT} consecutive failed passes each (runs ${streakRunIds(streaks, q)}) — no pass goes there; ` +
        `fix the machine, then \`gh workflow run afk-dispatch.yml -f ack_failures=true\``
    );
}

/**
 * The first hold that applies, or `null`. Order: the kill switch (a run
 * queued before it), a missing pass workflow (nothing to dispatch to), the
 * failure streak (the owner must look), unreadable pass records, the
 * usage-limit reset, then the
 * budget — which fails CLOSED when unset (ADR 0109: never unbudgeted).
 * Every unknown fact holds: the dispatcher runs unattended.
 */
export function holdFor(input: HoldInput): Hold | null {
    if (!input.dispatcherActive)
        return {
            kind: "disabled",
            message:
                "afk-dispatch.yml is disabled (the kill switch) — nothing starts",
        };
    if (!input.passWorkflowActive)
        return {
            kind: "no-pass-workflow",
            message: `${PASS_WORKFLOW} is absent or disabled on the default branch — nothing to dispatch to`,
        };
    const hold = streakHold(input.streaks, input.onlineHosts);
    if (hold) return hold;
    if (input.usageLimitResetAt)
        return {
            kind: "usage-limit",
            until: input.usageLimitResetAt,
            message: `a pass hit the usage limit — held until ${input.usageLimitResetAt}`,
        };
    if (input.missingRecords > 0)
        return {
            kind: "records-unknown",
            message: `${input.missingRecords} pass record(s) in the window could not be read — the budget and usage-limit facts are incomplete`,
        };
    const { budget, reading } = input;
    if (!(budget.budget > 0) || !(budget.hours > 0))
        return {
            kind: "no-budget",
            message:
                "no token budget configured (repository variable AFK_TOKEN_BUDGET) — the dispatcher never runs unbudgeted",
        };
    if (reading.pct >= budget.maxPct)
        return {
            kind: "budget",
            reading,
            message: `token budget spent: ${reading.pct.toFixed(1)}% of ${budget.budget} over ${budget.hours} h (ceiling ${budget.maxPct}%)`,
        };
    return null;
}

// ─────────────────────────────────────────────────────────────────────────
// Aged repair picks (issue #5957)
// ─────────────────────────────────────────────────────────────────────────

/** The dispatcher's own `tolaria.config.json` block, read by this module
 *  ONLY. */
export interface AfkDispatchConfig {
    /** Hours a repair pick (an open PR labelled `land-failed`) may wait under
     *  a hold before the run fails once, for the email. */
    repairAgeHours: number;
    /** Open `ready-to-land` PRs at or past which no NEW pick is dispatched
     *  (issue #6988, `queueAdmission`). */
    queueMax: number;
    /** Open `land-failed` PRs at or past which only repairs are dispatched
     *  (issue #6988, `queueAdmission`). */
    failedMax: number;
    /** Hours with no pass started, while a slot is free, nothing holds and
     *  candidates are deferred, before the run fails once for the email
     *  (issue #10716, `idleDispatchNotice`). */
    idleHours: number;
    /** Consecutive empty resumes of one issue past which the dispatcher stops
     *  resuming it and hands it back (issue #12065, `zombieTrips`). */
    zombieResumes: number;
    /** Red tests above which the dispatcher admits only health's issues
     *  (ADR 0191 §3, issue #12437, `redAdmission`). */
    redMaxCount: number;
    /** Hours the oldest red test may stand before the same (strictly older). */
    redMaxAgeHours: number;
    /** Health issues whose reds are known and left out of the pile. */
    knownRedIssues: number[];
    /** The host load budget (ADR 0156 Amendment X, issue #12060). */
    hostBudget: HostBudgetConfig;
    /** `device:<name>` label → the pass host that alone may run an issue
     *  carrying it (issue #13902, `deviceRoute`). */
    deviceHosts: Record<string, string>;
}

export const DEFAULT_REPAIR_AGE_HOURS = 4;
/** Three empty resumes: the `ui-owed` misread (issue #12064) resumed one
 *  issue every ~15 min, 93 times in a day; three is 45 min of it, and above
 *  a resume that legitimately finds nothing to do once or twice. */
export const DEFAULT_ZOMBIE_RESUMES = 3;
/** The 2026-11-24 → 11-25 stall lasted ~16 h with 3 free slots; 4 h is a
 *  fraction of it and above a queue retry's minutes. */
export const DEFAULT_IDLE_HOURS = 4;
/** Two hours of merges at the measured 2.9/h (2026-10-24 → 10-25, issue
 *  #6988). */
export const DEFAULT_QUEUE_MAX = 6;
export const DEFAULT_FAILED_MAX = 4;
/** ADR 0191 §3: more than 10 red tests, or one older than 48 hours. */
export const DEFAULT_RED_MAX_COUNT = 10;
export const DEFAULT_RED_MAX_AGE_HOURS = 48;

const positive = (v: unknown, fallback: number): number =>
    typeof v === "number" && Number.isFinite(v) && v > 0 ? v : fallback;

/** `afkDispatch.hostBudget` (ADR 0156 Amendment X, issue #12060): what one
 *  host may carry beside the owner's hand-run sessions. */
export interface HostBudgetConfig {
    /** Check-weight units per host; a host not named here carries its core
     *  count (`HostLoadReport.ncpu`). */
    units: Record<string, number>;
    /** Units one owner `claude` session reserves. */
    manualReserve: number;
    /** Units reserved while any hand-run gate / `check:ui` is in flight. */
    heavyReserve: number;
    /** Swap use (percent) at or past which the host admits no pass. */
    swapBrakePct: number;
}

/** Initial values, calibrated after a week of reports (issue #12060). */
export const DEFAULT_HOST_BUDGET: HostBudgetConfig = {
    units: { macbook: 4 },
    manualReserve: 2,
    heavyReserve: 2,
    swapBrakePct: 80,
};

/** Linux PSI `some avg60` (percent) at or past which a host brakes: the
 *  counterpart of macOS's warn level. */
export const PSI_BRAKE_PCT = 10;

export function parseHostBudget(raw: unknown): HostBudgetConfig {
    const b = raw as Record<string, unknown> | null | undefined;
    const units: Record<string, number> = {};
    const u = b?.units;
    if (u && typeof u === "object")
        for (const [h, n] of Object.entries(u as Record<string, unknown>))
            if (typeof n === "number" && Number.isFinite(n) && n > 0)
                units[h] = n;
    return {
        units: Object.keys(units).length ? units : DEFAULT_HOST_BUDGET.units,
        manualReserve: positive(
            b?.manualReserve,
            DEFAULT_HOST_BUDGET.manualReserve
        ),
        heavyReserve: positive(
            b?.heavyReserve,
            DEFAULT_HOST_BUDGET.heavyReserve
        ),
        swapBrakePct: positive(
            b?.swapBrakePct,
            DEFAULT_HOST_BUDGET.swapBrakePct
        ),
    };
}

export function parseAfkDispatchConfig(raw: unknown): AfkDispatchConfig {
    const block = (raw as { afkDispatch?: Record<string, unknown> } | null)
        ?.afkDispatch;
    return {
        repairAgeHours: positive(
            block?.repairAgeHours,
            DEFAULT_REPAIR_AGE_HOURS
        ),
        queueMax: positive(block?.queueMax, DEFAULT_QUEUE_MAX),
        failedMax: positive(block?.failedMax, DEFAULT_FAILED_MAX),
        idleHours: positive(block?.idleHours, DEFAULT_IDLE_HOURS),
        zombieResumes: positive(block?.zombieResumes, DEFAULT_ZOMBIE_RESUMES),
        redMaxCount: positive(block?.redMaxCount, DEFAULT_RED_MAX_COUNT),
        redMaxAgeHours: positive(
            block?.redMaxAgeHours,
            DEFAULT_RED_MAX_AGE_HOURS
        ),
        knownRedIssues: Array.isArray(block?.knownRedIssues)
            ? block.knownRedIssues.filter(
                  (n): n is number => Number.isInteger(n) && n > 0
              )
            : [],
        hostBudget: parseHostBudget(
            (block as { hostBudget?: unknown } | undefined)?.hostBudget
        ),
        deviceHosts: parseDeviceHosts(block?.deviceHosts),
    };
}

// ─────────────────────────────────────────────────────────────────────────
// Device labels (issue #13902)
// ─────────────────────────────────────────────────────────────────────────

/** Label prefix of a constraint that is the machine, not a human decision. */
export const DEVICE_LABEL_PREFIX = "device:";

/** `afkDispatch.deviceHosts`: only `device:*` keys naming a non-empty host. */
export function parseDeviceHosts(raw: unknown): Record<string, string> {
    const out: Record<string, string> = {};
    if (raw && typeof raw === "object")
        for (const [label, host] of Object.entries(
            raw as Record<string, unknown>
        ))
            if (
                label.startsWith(DEVICE_LABEL_PREFIX) &&
                typeof host === "string" &&
                host.length > 0
            )
                out[label] = host;
    return out;
}

/** Where an issue's device labels allow it to run. `unmapped` and `several`
 *  fail toward "not dispatched", never toward "any host". */
export type DeviceRoute =
    | { kind: "none" }
    | { kind: "host"; device: string; host: string }
    | { kind: "unmapped"; device: string }
    | { kind: "several"; devices: string[] };

export function deviceRoute(
    labels: readonly string[],
    deviceHosts: Readonly<Record<string, string>>
): DeviceRoute {
    const devices = [
        ...new Set(labels.filter((l) => l.startsWith(DEVICE_LABEL_PREFIX))),
    ];
    if (devices.length === 0) return { kind: "none" };
    if (devices.length > 1) return { kind: "several", devices };
    const host = deviceHosts[devices[0]];
    return host === undefined
        ? { kind: "unmapped", device: devices[0] }
        : { kind: "host", device: devices[0], host };
}

/** The summary line for an issue a device label keeps from dispatch. */
export function deviceLine(issue: number, route: DeviceRoute): string | null {
    switch (route.kind) {
        case "none":
            return null;
        case "host":
            return `#${issue} needs ${route.device}: its host has no free slot the load admits — left for a later run`;
        case "unmapped":
            return `#${issue} carries ${route.device}, which no host maps to — not dispatched`;
        case "several":
            return `#${issue} carries several device labels (${route.devices.join(", ")}) — not dispatched`;
    }
}

/**
 * The picker's `placeRefusal` (issue #13902): an issue that cannot run
 * anywhere gets no batch place; a device issue takes one of ITS host's free
 * slots, so it never costs another host's issue a place. With `load`, that
 * host must also admit the issue's weight (issue #14282): `planDispatch` would
 * refuse it after it had shaped the batch. Stateful — one instance per pick;
 * only a `take` call counts the place.
 */
export function devicePlacement(
    deviceHosts: Readonly<Record<string, string>>,
    freeHosts: readonly string[],
    labelsOf: (issue: { labels: { name: string }[] }) => string[],
    load?: HostLoadInput
): (
    issue: { number: number; labels: { name: string }[] },
    take?: boolean
) => string | null {
    const left = new Map<string, number>();
    for (const h of freeHosts) left.set(h, (left.get(h) ?? 0) + 1);
    const running = [...(load?.running ?? [])];
    return (issue, take = false) => {
        const route = deviceRoute(labelsOf(issue), deviceHosts);
        if (route.kind === "none") return null;
        if (route.kind !== "host") return deviceLine(issue.number, route);
        const n = left.get(route.host) ?? 0;
        if (n === 0) return deviceLine(issue.number, route);
        if (load) {
            const weight = load.weightOf(issue.number);
            const v = hostAdmission(
                load.reports[route.host] ?? "stale",
                running
                    .filter((r) => r.host === route.host)
                    .map((r) => r.weight),
                weight,
                load.config,
                route.host
            );
            if (!v.admit)
                return `${deviceLine(issue.number, route)}; ${hostNotAdmittedLine(route.host, v, issue.number, weight)}`;
            if (take) running.push({ host: route.host, weight });
        }
        if (take) left.set(route.host, n - 1);
        return null;
    };
}

// ─────────────────────────────────────────────────────────────────────────
// Admission by queue depth (issue #6988)
// ─────────────────────────────────────────────────────────────────────────

/** The merge queue's depth, from the dispatcher's one `gh pr list`. */
export interface QueueDepth {
    /** Open PRs labelled `ready-to-land` (queued, held or waiting) and not
     *  `land-failed`. */
    ready: number;
    /** Open PRs labelled `land-failed` — the failure is the newer fact when a
     *  stale `ready-to-land` stands beside it (`landQueueByBranch`'s rule). */
    failed: number;
}

export function queueDepth(
    rows: readonly { labels?: { name?: unknown }[] }[]
): QueueDepth {
    let ready = 0;
    let failed = 0;
    for (const p of rows) {
        const names = (p.labels ?? []).map((l) => l.name);
        if (names.includes(FAILED_LABEL)) failed++;
        else if (names.includes(READY_LABEL)) ready++;
    }
    return { ready, failed };
}

/**
 * What the queue's depth admits this run. The pipeline produced faster than
 * it merged (2026-10-24 → 10-25: 127 passes, 70 merges), and every PR queued
 * behind the merges was rebased again and again; the depth is the feedback.
 *
 *   * `failed` — `land-failed` PRs number `failedMax` or more: repairs only,
 *     no resume, no fresh pick;
 *   * `queue` — `ready-to-land` PRs number `queueMax` or more: no fresh pick;
 *     a resume (a dead pass's claim, work already started) and a repair (it
 *     shrinks the queue) still run;
 *   * `open` — picks as before.
 *
 * Not a `Hold`: a hold stops repairs too, and this is the normal regulator,
 * not an incident — it notifies nobody and lifts on the first run that reads
 * a smaller count.
 */
export type Admission =
    | { kind: "open" }
    | { kind: "queue" | "failed" | "red"; message: string };

export const OPEN_ADMISSION: Admission = { kind: "open" };

export function queueAdmission(
    depth: QueueDepth,
    config: Pick<AfkDispatchConfig, "queueMax" | "failedMax">
): Admission {
    if (depth.failed >= config.failedMax)
        return {
            kind: "failed",
            message: `land-failed ${depth.failed} ≥ ${config.failedMax} — repairs only`,
        };
    if (depth.ready >= config.queueMax)
        return {
            kind: "queue",
            message: `queue ${depth.ready} ≥ ${config.queueMax} — no new pick`,
        };
    return OPEN_ADMISSION;
}

/** An open health issue: one failure family, as the report left it. */
export interface HealthRed {
    issue: number;
    createdAt: string;
    /** Red tests the family names; a testless family counts one. */
    tests: number;
}

export interface RedPile {
    /** Red tests that count (known reds left out). */
    count: number;
    /** Hours the oldest counted red has stood; null when none is. */
    oldestHours: number | null;
    active: boolean;
}

/** The pile health's open issues stand for, as of `now`. Pure. */
export function redPile(
    reds: readonly HealthRed[],
    config: Pick<
        AfkDispatchConfig,
        "redMaxCount" | "redMaxAgeHours" | "knownRedIssues"
    >,
    now: number
): RedPile {
    let count = 0;
    let oldest: number | null = null;
    for (const r of reds) {
        if (config.knownRedIssues.includes(r.issue)) continue;
        count += Math.max(1, r.tests);
        const at = Date.parse(r.createdAt);
        if (Number.isFinite(at) && (oldest === null || at < oldest))
            oldest = at;
    }
    const oldestHours = oldest === null ? null : (now - oldest) / 3_600_000;
    return {
        count,
        oldestHours,
        active:
            count > config.redMaxCount ||
            (oldestHours !== null && oldestHours > config.redMaxAgeHours),
    };
}

/** The pile's line for the dispatcher summary and the health issue. */
export function redPileLine(
    pile: RedPile,
    config: Pick<AfkDispatchConfig, "redMaxCount" | "redMaxAgeHours">
): string {
    const age =
        pile.oldestHours === null ? "none" : `${pile.oldestHours.toFixed(1)} h`;
    return `red tests: ${pile.count} (max ${config.redMaxCount}), oldest ${age} (max ${config.redMaxAgeHours} h), mode ${pile.active ? "repairs-only" : "open"}`;
}

/** Above the threshold only health's issues, resumes and repairs are
 *  admitted (ADR 0191 §3); below it, anything. */
export function redAdmission(pile: RedPile): Admission {
    return pile.active
        ? { kind: "red", message: "red tests piled up — health issues only" }
        : OPEN_ADMISSION;
}

/** Queue depth wins when it already closes the door; then the red pile. */
export function dispatchAdmission(
    depth: QueueDepth,
    pile: RedPile,
    config: Pick<AfkDispatchConfig, "queueMax" | "failedMax">
): Admission {
    const q = queueAdmission(depth, config);
    return q.kind === "open" ? redAdmission(pile) : q;
}

/** An open `land-failed` PR and when it was labelled so. */
export interface RepairPick {
    pr: number;
    /** The newest `land-failed` label event; `null` when unreadable. */
    failedAt: string | null;
    /** The PR's creation — the age's floor when `failedAt` is unknown (it
     *  over-states the wait: the email errs toward sent). */
    createdAt: string;
}

export interface AgedRepair {
    pr: number;
    ageHours: number;
    /** When this pick crossed the threshold. */
    agedAtMs: number;
}

export interface AgedRepairNotice {
    /** Repair picks past the threshold, oldest first. */
    aged: AgedRepair[];
    /** THIS run fails, so GitHub sends the one email for the condition. */
    notify: boolean;
}

/**
 * The aged-repair condition: while the dispatcher holds (the kill switch
 * aside — the owner stopped it on purpose), at least one repair pick has
 * waited longer than `repairAgeHours`. Nothing repairs it: the hold keeps
 * every pass from starting, and a hold exits 0, so without this the work
 * waits in silence (2026-10-18: six PRs, 3–20 h, under `no-pass-workflow`).
 *
 * Once per condition, the failure streak's rule: the condition holds since
 * the earliest moment one of the CURRENT aged picks crossed the threshold;
 * a dispatcher run that FAILED (completed) since then is the email. Once
 * every aged pick is repaired the condition clears, and the next pick to age
 * crosses after that failure — a new condition, a new email.
 */
export function agedRepairNotice(
    hold: Hold | null,
    repairs: readonly RepairPick[],
    dispatchRuns: readonly WorkflowRun[],
    config: AfkDispatchConfig,
    nowMs: number
): AgedRepairNotice {
    if (hold === null || hold.kind === "disabled")
        return { aged: [], notify: false };
    const thresholdMs = config.repairAgeHours * 3_600_000;
    const aged: AgedRepair[] = [];
    for (const r of repairs) {
        const since =
            r.failedAt !== null && Number.isFinite(ms(r.failedAt))
                ? ms(r.failedAt)
                : ms(r.createdAt);
        if (!Number.isFinite(since) || nowMs - since <= thresholdMs) continue;
        aged.push({
            pr: r.pr,
            ageHours: (nowMs - since) / 3_600_000,
            agedAtMs: since + thresholdMs,
        });
    }
    aged.sort((a, b) => a.agedAtMs - b.agedAtMs);
    if (aged.length === 0) return { aged, notify: false };
    const reachedMs = aged[0].agedAtMs;
    const notified = dispatchRuns.some(
        (r) => r.conclusion === "failure" && ms(r.updatedAt) >= reachedMs
    );
    return { aged, notify: !notified };
}

/** One line per aged pick, for the job summary: PR, age, the hold. */
export function agedRepairLines(
    aged: readonly AgedRepair[],
    hold: Hold
): string[] {
    return aged.map(
        (a) =>
            `PR #${a.pr} \`${FAILED_LABEL}\` for ${a.ageHours.toFixed(1)} h, unrepaired under hold \`${hold.kind}\``
    );
}

/** What a dispatcher run saw when it dispatched nothing (issue #10716). */
export interface IdleDispatchFacts {
    freeSlots: number;
    /** `queueAdmission` is open: a queue-depth hold is on purpose, not a stall. */
    admissionOpen: boolean;
    /** `planHoldLines` is empty: a P0 hold or owner wait explains itself. */
    explained: boolean;
    /** Passes this run dispatches (fresh, resume, repair). */
    dispatched: number;
    /** `ready-for-agent` candidates the plan deferred. */
    deferred: number;
}

export interface IdleDispatchNotice {
    /** This run dispatches nothing, with a free slot, no hold and candidates
     *  deferred, and no pass has started for `idleHours`. */
    idle: boolean;
    /** THIS run fails, so GitHub sends the one email for the episode. */
    notify: boolean;
    /** Hours since the newest pass run was created (null = none listed). */
    idleHours: number | null;
}

/**
 * The silent stall (issue #10716): 2026-11-24 ~17:00 → 11-25 ~09:30 every run
 * printed `free pass slots: 3` and `dispatch: none`, exit 0, with 320
 * candidates deferred behind PRs nothing worked on. A genuinely empty queue
 * defers nothing and never trips this.
 *
 * The episode starts when the newest `afk-pass` run is `idleHours` old — a
 * pass in flight, or one started inside the window, means the pipeline moves.
 * Once per episode, the aged-repair rule: a dispatcher run that FAILED since
 * then is the email; the next episode starts at the next pass.
 */
export function idleDispatchNotice(
    facts: IdleDispatchFacts,
    passRuns: readonly WorkflowRun[],
    dispatchRuns: readonly WorkflowRun[],
    config: Pick<AfkDispatchConfig, "idleHours">,
    nowMs: number
): IdleDispatchNotice {
    const quiet: IdleDispatchNotice = {
        idle: false,
        notify: false,
        idleHours: null,
    };
    if (
        facts.freeSlots <= 0 ||
        !facts.admissionOpen ||
        !facts.explained ||
        facts.dispatched > 0 ||
        facts.deferred <= 0 ||
        passRuns.some(isActive)
    )
        return quiet;
    const thresholdMs = config.idleHours * 3_600_000;
    const newest = Math.max(
        ...passRuns.map((r) => ms(r.createdAt)).filter(Number.isFinite),
        Number.NEGATIVE_INFINITY
    );
    // No pass listed at all: the episode is taken to start at the threshold.
    const lastMs = Number.isFinite(newest) ? newest : nowMs - thresholdMs;
    if (nowMs - lastMs < thresholdMs) return quiet;
    const reachedMs = lastMs + thresholdMs;
    const notified = dispatchRuns.some(
        (r) => r.conclusion === "failure" && ms(r.updatedAt) >= reachedMs
    );
    return {
        idle: true,
        notify: !notified,
        idleHours: Number.isFinite(newest)
            ? (nowMs - lastMs) / 3_600_000
            : null,
    };
}

/**
 * The line naming what holds the queue (issue #10716): the in-flight PRs
 * whose files defer the most candidates (top three), and every `merge:manual`
 * PR waiting on the owner. Numbers only — the job log is public.
 */
export function idleDispatchLine(
    deferred: readonly { conflictsWith: number | null }[],
    prByIssue: Readonly<Record<number, number>>,
    ownerWaitPrs: ReadonlySet<number>
): string {
    const count = new Map<number, number>();
    for (const d of deferred)
        if (
            d.conflictsWith !== null &&
            prByIssue[d.conflictsWith] !== undefined
        )
            count.set(
                prByIssue[d.conflictsWith],
                (count.get(prByIssue[d.conflictsWith]) ?? 0) + 1
            );
    const top = [...count.entries()]
        .sort((a, b) => b[1] - a[1] || a[0] - b[0])
        .slice(0, 3)
        .map(([pr, n]) => `PR #${pr} (${n})`);
    const manual = [...ownerWaitPrs].sort((a, b) => a - b).map((n) => `#${n}`);
    return `idle: ${deferred.length} candidate(s) deferred, no pass dispatched — files held by ${top.join(", ") || "no open PR"}${manual.length ? `; waiting on owner merge: ${manual.join(", ")}` : ""}`;
}

// ─────────────────────────────────────────────────────────────────────────
// The resume breaker (issue #12065)
// ─────────────────────────────────────────────────────────────────────────

/**
 * An EMPTY resume: a resumed pass (`cur.resume`) that ended with the issue's
 * PR head where the previous pass of the issue left it and wore no PR label
 * the previous one did not — the pass changed nothing a reader can see. A
 * fresh pick is never empty (it is the baseline), and a record missing a
 * fact — no PR on either side, an older record without the fields — is never
 * empty either: the breaker fails OPEN, it never hands back on a guess.
 */
export function emptyResume(prev: PassRecord, cur: PassRecord): boolean {
    if (cur.resume !== true) return false;
    if (!cur.prHead || !prev.prHead || cur.prHead !== prev.prHead) return false;
    if (cur.prLabels === undefined || prev.prLabels === undefined) return false;
    const before = new Set(prev.prLabels);
    return cur.prLabels.every((l) => before.has(l));
}

const byEnd = (a: PassRecord, b: PassRecord) => ms(a.endedAt) - ms(b.endedAt);

/** Each issue's records, oldest first. */
function recordsByIssue(
    records: readonly PassRecord[]
): Map<number, PassRecord[]> {
    const out = new Map<number, PassRecord[]>();
    for (const r of records) {
        const list = out.get(r.issue) ?? [];
        list.push(r);
        out.set(r.issue, list);
    }
    for (const list of out.values()) list.sort(byEnd);
    return out;
}

/** The trailing run of empty resumes of one issue's records (oldest first):
 *  how many, and the head they left unchanged. A resume that moved the head
 *  or added a label, and any fresh pick, ends the run. */
export function zombieStreak(issueRecords: readonly PassRecord[]): {
    resumes: number;
    head: string | null;
    pr: number | null;
} {
    let resumes = 0;
    for (let i = issueRecords.length - 1; i > 0; i--) {
        if (!emptyResume(issueRecords[i - 1], issueRecords[i])) break;
        resumes++;
    }
    const last = issueRecords[issueRecords.length - 1];
    return {
        resumes,
        head: resumes > 0 ? (last.prHead ?? null) : null,
        pr: resumes > 0 ? last.pr : null,
    };
}

/** One issue the breaker stops resuming. */
export interface ZombieTrip {
    issue: number;
    /** Consecutive empty resumes read. */
    resumes: number;
    /** The PR head they left unchanged. */
    head: string;
    pr: number | null;
}

/**
 * The resume breaker: of the issues this run would resume (`candidates`),
 * those whose newest records end in `zombieResumes` or more empty resumes —
 * whatever the reason the loop happens (a misread claim verdict, issue
 * #12064; a PR held on an open blocker; a pass that dies the same way every
 * time). The dispatcher resumes none of them and hands each back
 * (`zombieHandBackArgs`); the hand-back takes the issue out of the queue, so
 * a later run never trips it again — one comment, one email.
 *
 * The records are the ones the dispatcher already reads (the budget window):
 * a loop slower than `zombieResumes` passes per window is not seen here, only
 * in the weekly count (`emptyResumeCounts`).
 */
export function zombieTrips(
    records: readonly PassRecord[],
    candidates: readonly number[],
    config: Pick<AfkDispatchConfig, "zombieResumes">
): ZombieTrip[] {
    const by = recordsByIssue(records);
    const out: ZombieTrip[] = [];
    for (const issue of [...new Set(candidates)].sort((a, b) => a - b)) {
        const s = zombieStreak(by.get(issue) ?? []);
        if (s.resumes >= config.zombieResumes && s.head !== null)
            out.push({ issue, resumes: s.resumes, head: s.head, pr: s.pr });
    }
    return out;
}

/** The run's resumes and repairs with the breaker applied: every tripped
 *  issue out of both lists, so no pass is dispatched for it this run. */
export function breakResumes(
    picked: PickResult,
    repairs: readonly RepairItem[],
    records: readonly PassRecord[],
    config: Pick<AfkDispatchConfig, "zombieResumes">
): { picked: PickResult; repairs: RepairItem[]; trips: ZombieTrip[] } {
    const trips = zombieTrips(
        records,
        [
            ...picked.resume.map((r) => r.number),
            ...repairs.map((r) => r.number),
        ],
        config
    );
    const tripped = new Set(trips.map((t) => t.issue));
    return {
        picked: {
            ...picked,
            resume: picked.resume.filter((r) => !tripped.has(r.number)),
        },
        repairs: repairs.filter((r) => !tripped.has(r.number)),
        trips,
    };
}

/** Empty resumes per issue over a window's records (issue #12065), most
 *  first, so a new loop class shows in a day, not after hundreds of runs.
 *  Issues with none are left out. */
export function emptyResumeCounts(
    records: readonly PassRecord[]
): { issue: number; empty: number; resumes: number }[] {
    const out: { issue: number; empty: number; resumes: number }[] = [];
    for (const [issue, list] of recordsByIssue(records)) {
        let empty = 0;
        for (let i = 1; i < list.length; i++)
            if (emptyResume(list[i - 1], list[i])) empty++;
        if (empty > 0)
            out.push({
                issue,
                empty,
                resumes: list.filter((r) => r.resume === true).length,
            });
    }
    return out.sort((a, b) => b.empty - a.empty || a.issue - b.issue);
}

/** The hand-back edit (`abort.md` § 2 and its release, ONE act): the claim
 *  off (`in-progress`, `pr-open`, the assignee), out of the queue
 *  (`ready-for-agent` off), to the owner (`ready-for-human` on). The PR is
 *  not touched. */
export function zombieHandBackArgs(issue: number): string[] {
    return [
        ...releaseEditArgs(issue),
        "--remove-label",
        "ready-for-agent",
        "--add-label",
        HAND_BACK_LABEL,
    ];
}

/** The one comment the hand-back posts: the run count, the unchanged head,
 *  the claim verdict the dispatcher kept reading. */
export function zombieComment(trip: ZombieTrip, verdict: string): string {
    return [
        `The AFK dispatcher stopped resuming this issue (resume breaker, issue #12065): ${trip.resumes} consecutive resumed passes left ${trip.pr === null ? "the PR" : `PR #${trip.pr}`}'s head at \`${trip.head}\` and added no PR label.`,
        "",
        `The claim verdict it kept reading: ${verdict}.`,
        "",
        `The claim is released and the issue handed back as \`${HAND_BACK_LABEL}\`; the PR is untouched. Fix whatever keeps the passes from moving it (or the verdict that keeps resuming it), then put \`ready-for-agent\` back.`,
    ].join("\n");
}

/** The job-summary line per trip: numbers and a SHA only. */
export function zombieLine(trip: ZombieTrip): string {
    return `resume breaker: #${trip.issue} handed back — ${trip.resumes} empty resumes, PR ${trip.pr === null ? "?" : `#${trip.pr}`} head \`${trip.head.slice(0, 12)}\` unchanged`;
}

// ─────────────────────────────────────────────────────────────────────────
// Claims
// ─────────────────────────────────────────────────────────────────────────

export interface OpenPr {
    number: number;
    headRefName: string;
    labels: string[];
    /** The PR head SHA, when the read asked for it (issue #12065). */
    headRefOid?: string;
}

export const ISSUE_BRANCH = /^(?:feat|fix)\/issue-(\d+)$/;

/** Clock slack between a claim's label event and the run it dispatched. */
export const CLAIM_RUN_SLACK_MS = 2 * 60_000;

/**
 * What the `afk-pass` runs say about one claim (`ClaimFacts.run` in
 * `lib/claim-verdict.ts`, whose `classifyClaim` is the ONE verdict, issue #6223):
 *
 *   * `active` — a run for the issue is queued or running;
 *   * `ended`  — a run for it was created AFTER the claim was taken
 *     (`claimedAt`, the newest `in-progress` label event, less a clock
 *     slack), and none is active: the pipeline's own pass died;
 *   * `none`   — no run created after the claim: a session outside the
 *     pipeline (an owner's `/next-ticket`, the old loop), or the dispatcher's
 *     own claim whose run is not listed yet. An older run of the same issue
 *     proves nothing about a newer claim;
 *   * `unknown` — runs of the issue exist but the claim time is unknown, so
 *     none can be attributed to it (fail closed — it releases nothing). No
 *     run at all is `none` whatever the claim time: nothing to attribute.
 */
export function passRunEvidence(
    issue: number,
    passRuns: readonly WorkflowRun[],
    claimedAt: string | null
): PassRunState {
    const mine = passRuns.filter((r) => passRunIssue(r.title) === issue);
    if (mine.some(isActive)) return "active";
    if (mine.length === 0) return "none";
    const at = claimedAt === null ? NaN : ms(claimedAt);
    if (!Number.isFinite(at)) return "unknown";
    return mine.some((r) => ms(r.createdAt) >= at - CLAIM_RUN_SLACK_MS)
        ? "ended"
        : "none";
}

/**
 * The orphan claims to release while the dispatcher holds (issue #6194): a
 * dead pass's claim with no pushed branch and no PR. Releasing starts no
 * pass, so every hold but the kill switch (`disabled`: the owner stopped the
 * machine, it touches nothing) still does it; dispatch and resume stay held.
 */
export function holdReleases(
    hold: Hold,
    claims: readonly JudgedClaim[]
): number[] {
    if (hold.kind === "disabled") return [];
    return claims.filter((c) => claimFate(c) === "release").map((c) => c.issue);
}

/** The newest completed pass run of each issue — whose runner names the host
 *  a resume is pinned to. */
/**
 * A repair already tried (issue #6795): a pass for the issue FINISHED after
 * its PR was last labelled `land-failed`, and the label still stands — that
 * pass could not repair it, and dispatching it again on every dispatcher run
 * would only spend a slot each time. A fresh `land-failed` label (a new red
 * landing) makes it a pick again. An unknown label time never blocks.
 */
export function repairAttempted(
    passRuns: readonly WorkflowRun[],
    issue: number,
    failedAt: string | null
): boolean {
    if (failedAt === null) return false;
    const last = lastPassRun(passRuns, issue);
    return last !== null && ms(last.createdAt) > ms(failedAt);
}

export function lastPassRun(
    passRuns: readonly WorkflowRun[],
    issue: number
): WorkflowRun | null {
    let best: WorkflowRun | null = null;
    for (const r of passRuns) {
        if (passRunIssue(r.title) !== issue || isActive(r)) continue;
        if (best === null || ms(r.createdAt) > ms(best.createdAt)) best = r;
    }
    return best;
}

/**
 * The second barrier behind the concurrency group: the claim is taken only
 * if the issue, read again just before, is still unclaimed and still queued.
 * One run at a time makes a race impossible; this keeps a claim made by
 * anything else (a session, the old loop) from being taken twice.
 */
export function mayClaim(labelsNow: readonly string[]): boolean {
    return (
        !labelsNow.includes(CLAIM_LABEL) &&
        labelsNow.includes("ready-for-agent")
    );
}

// ─────────────────────────────────────────────────────────────────────────
// Runner slots and the dispatch plan
// ─────────────────────────────────────────────────────────────────────────

export interface RunnerRow {
    name: string;
    /** `online` / `offline`. */
    status: string;
    busy: boolean;
    labels: string[];
}

export const PASS_LABEL = "pass";

/** A runner's host, from its `host:<name>` label. */
export function runnerHost(r: RunnerRow): string | null {
    const l = r.labels.find((x) => x.startsWith("host:"));
    return l ? l.slice("host:".length) : null;
}

export interface Slots {
    /** One entry per free `pass` slot: the host that offers it. */
    free: string[];
    /** Hosts with at least one ONLINE `pass` runner, busy or not. */
    online: string[];
    /** A host is quarantined (issue #10632): every dispatch names the host
     *  of the slot it took, or an unpinned `runs-on: pass` could land on the
     *  quarantined host's idle runner. */
    pinned?: boolean;
}

/**
 * The free `pass` slots: every online, idle `pass` runner, plus this
 * dispatcher's own runner when it is a `pass` one (it frees within seconds),
 * minus the `afk-pass` runs already waiting for a runner — each will take one
 * of these slots: a pinned one on its own host, an unpinned one on a host
 * nobody can predict, so the LAST slots go.
 * A `quarantined` host (issue #10632) offers no slot and does not count as
 * online: a resume last run there goes unpinned to a healthy host.
 */
export function passSlots(
    runners: readonly RunnerRow[],
    selfName: string | null,
    passRuns: readonly WorkflowRun[],
    quarantined: readonly string[] = [],
    /** Passes allowed per host (`afk:slots`, issue #12429): a host named here
     *  never runs more than its count, busy runners included; an unnamed host
     *  is not capped. */
    caps: Readonly<Record<string, number>> = {}
): Slots {
    const pass = runners.filter((r) => {
        if (!r.labels.includes(PASS_LABEL) || r.status !== "online")
            return false;
        const host = runnerHost(r);
        return host === null || !quarantined.includes(host);
    });
    const free: string[] = [];
    const busyOn = new Map<string, number>();
    for (const r of pass) {
        const host = runnerHost(r);
        if (host === null) continue;
        if (!r.busy || r.name === selfName) free.push(host);
        else busyOn.set(host, (busyOn.get(host) ?? 0) + 1);
    }
    const room = new Map<string, number>();
    const capped = free.filter((host) => {
        if (!(host in caps)) return true;
        const left = room.get(host) ?? caps[host] - (busyOn.get(host) ?? 0);
        room.set(host, left - 1);
        return left > 0;
    });
    free.splice(0, free.length, ...capped);
    // A waiting pass takes a slot it cannot yet be seen on. One pinned to a
    // host costs THAT host a slot only (issue #14058: two passes waiting for
    // the offline `huawei` left the MacBook at zero); an unpinned one is a
    // host nobody can predict, so the LAST slots go, as before.
    let unpinned = 0;
    for (const r of passRuns.filter(isWaiting)) {
        const at = r.pinnedHost ? free.indexOf(r.pinnedHost) : -1;
        if (!r.pinnedHost) unpinned++;
        else if (at >= 0) free.splice(at, 1);
    }
    return {
        free: free.slice(0, Math.max(0, free.length - unpinned)),
        online: [
            ...new Set(pass.map(runnerHost).filter((h) => h !== null)),
        ] as string[],
        // A capped host must be named by every dispatch: an unpinned
        // `runs-on: pass` could land on its idle runner past the cap.
        ...(quarantined.length > 0 ||
        pass.some(
            (r) => runnerHost(r) !== null && (runnerHost(r) as string) in caps
        )
            ? { pinned: true }
            : {}),
    };
}

// ─────────────────────────────────────────────────────────────────────────
// Admission by host load (ADR 0156 Amendment X, issue #12060)
// ─────────────────────────────────────────────────────────────────────────

/** A host's Host Load Report, or `"stale"` (missing, unparsable, old). */
export type HostLoadReading = HostLoadReport | "stale";

export interface HostVerdict {
    admit: boolean;
    /** Units in use: running passes + the owner's reserves. */
    used: number;
    units: number;
    manual: number;
    heavy: boolean;
    /** Why the candidate is not admitted; absent when it is. */
    why?: "brake" | "stale" | "budget";
}

/**
 * Whether ONE more pass of `candidateWeight` fits on a host. Pure.
 *
 * - **Brake**: memory pressure warn/critical (PSI at `PSI_BRAKE_PCT`), or swap
 *   at `swapBrakePct` → nothing is admitted.
 * - **Budget**: running weights + `manualSessions × manualReserve` + the heavy
 *   reserve (any hand-run gate) + the candidate ≤ the host's units.
 * - **Stale / missing report**: at most ONE running pass — never 0 (a dead
 *   heartbeat must not stop AFK), never the whole host (it must not starve
 *   the owner).
 */
export function hostAdmission(
    report: HostLoadReading | null,
    runningWeights: readonly number[],
    candidateWeight: number,
    config: HostBudgetConfig,
    host = ""
): HostVerdict {
    const running = runningWeights.reduce((a, b) => a + b, 0);
    if (report === null || report === "stale") {
        const units = config.units[host] ?? 1;
        return {
            admit: runningWeights.length < 1,
            used: running,
            units,
            manual: 0,
            heavy: false,
            ...(runningWeights.length < 1 ? {} : { why: "stale" as const }),
        };
    }
    const units = config.units[host] ?? report.ncpu;
    const heavy = report.manualHeavy > 0;
    const used =
        running +
        report.manualSessions * config.manualReserve +
        (heavy ? config.heavyReserve : 0);
    const base = { used, units, manual: report.manualSessions, heavy };
    const p = report.pressure;
    const pressed =
        p.source === "level" ? p.level !== "normal" : p.some60 >= PSI_BRAKE_PCT;
    if (pressed || report.swapUsedPct >= config.swapBrakePct)
        return { ...base, admit: false, why: "brake" };
    const fits = used + candidateWeight <= units;
    return fits
        ? { ...base, admit: true }
        : { ...base, admit: false, why: "budget" };
}

/** The log line for a candidate a host did not admit. */
export function hostNotAdmittedLine(
    host: string,
    v: HostVerdict,
    issue: number,
    weight: number
): string {
    const why =
        v.why === "brake"
            ? " (memory brake)"
            : v.why === "stale"
              ? " (no fresh report)"
              : "";
    return `host ${host}: load ${v.used}/${v.units} (manual ${v.manual}, heavy ${v.heavy ? "y" : "n"}), #${issue} weight ${weight} — not admitted${why}`;
}

/** What `planDispatch` needs to admit by load. */
export interface HostLoadInput {
    config: HostBudgetConfig;
    /** Per host; a host absent here reads as stale. */
    reports: Readonly<Record<string, HostLoadReading>>;
    /** Running passes with a known host: their check weights. */
    running: readonly { host: string; weight: number }[];
    /** A resume's / repair's weight (a fresh pick carries its own). */
    weightOf: (issue: number) => number;
}

export interface Dispatch {
    issue: number;
    model: string;
    resume: boolean;
    /** The host the pass is pinned to — a resume's last host, or any
     *  dispatch's slot under a quarantine (issue #10632); `null` = any `pass`
     *  runner. */
    host: string | null;
    /** A resume's open PR, when it has one. */
    pr: number | null;
}

export interface DispatchPlan {
    dispatch: Dispatch[];
    /** Orphan claims to release. */
    release: number[];
    /** Resume picks left for a later run (their host's runners are busy). */
    waiting: number[];
    /** Resumes and fresh picks the queue's depth did not admit
     *  (`queueAdmission`); a later run reads the depth again. */
    held: number[];
    /** Candidates no free host's load admitted (a hold, not a failure). */
    loadHeld: number[];
    /** One line per candidate × free host refused (`hostNotAdmittedLine`). */
    loadLines: string[];
    /** One line per issue a device label kept from dispatch (issue #13902). */
    deviceLines: string[];
}

/**
 * The dispatches for this run. Dead passes' work first, in the picker's priority
 * order: pinned to the host of their last run while that host is online and
 * has a free slot (its worktree may hold unpushed work), unpinned when the
 * host is offline (the branch is pushed). Then the `land-failed` repairs
 * (issue #6795), oldest PR first, on any host: a repaired PR's pass ENDED,
 * so its claim reads `pr-open` and the picker never offers it again — nothing
 * but this slot repairs it. Then the picker's batch, one slot each. Never more
 * dispatches than free slots. The queue's depth (`queueAdmission`) drops the
 * batch, and under `failed` the resumes too, into `held`.
 */
export function planDispatch(
    picked: PickResult,
    slots: Slots,
    hostOf: (issue: number) => string | null,
    /** `repairItems`' picks: the caller has already left out an issue a live
     *  pass holds, a closed one and an HITL one. */
    repairs: readonly RepairItem[] = [],
    admission: Admission = OPEN_ADMISSION,
    /** Issues health filed: the only fresh picks a `red` admission lets by. */
    healthIssues: ReadonlySet<number> = new Set(),
    /** Admission by host load (issue #12060); absent = slots alone. */
    load?: HostLoadInput,
    /** An issue's device route (issue #13902); absent = no device labels. */
    deviceOf: (issue: number) => DeviceRoute = () => ({ kind: "none" })
): DispatchPlan {
    const free = [...slots.free];
    const running = (load?.running ?? []).map((r) => ({ ...r }));
    const loadHeld: number[] = [];
    const loadLines: string[] = [];
    const deviceLines: string[] = [];
    const reserved = new Map<string, number>();
    for (const p of picked.plan.batch) {
        const r = deviceOf(p.number);
        if (r.kind === "host")
            reserved.set(r.host, (reserved.get(r.host) ?? 0) + 1);
    }
    const deviceSaid = new Set<number>();
    const say = (issue: number, route: DeviceRoute) => {
        if (deviceSaid.has(issue)) return;
        deviceSaid.add(issue);
        const l = deviceLine(issue, route);
        if (l) deviceLines.push(l);
    };
    // A device label's verdict: the host the issue is pinned to (`string`),
    // free to go anywhere (`null`), or kept (`undefined`: unmapped, several).
    const pin = (issue: number): string | null | undefined => {
        const route = deviceOf(issue);
        if (route.kind === "none") return null;
        if (route.kind === "host") return route.host;
        say(issue, route);
        return undefined;
    };
    // The host a dispatch names: the one asked for, else — under a
    // quarantine (`slots.pinned`) — the host of the slot it took; `undefined`
    // = no slot.
    const take = (
        host: string | null,
        issue: number,
        weight: () => number
    ): string | null | undefined => {
        // An unpinned pick leaves the slots a batch device issue waits for
        // (issue #13902): taking them would starve it run after run.
        const candidates =
            host === null
                ? [...new Set(free)].filter(
                      (h) =>
                          free.filter((x) => x === h).length >
                          (reserved.get(h) ?? 0)
                  )
                : free.includes(host)
                  ? [host]
                  : [];
        if (candidates.length === 0) return undefined;
        let slot: string | undefined;
        if (!load) slot = candidates[0];
        else {
            const w = weight();
            const refused: string[] = [];
            for (const h of candidates) {
                const v = hostAdmission(
                    load.reports[h] ?? "stale",
                    running.filter((r) => r.host === h).map((r) => r.weight),
                    w,
                    load.config,
                    h
                );
                if (v.admit) {
                    slot = h;
                    running.push({ host: h, weight: w });
                    break;
                }
                refused.push(hostNotAdmittedLine(h, v, issue, w));
            }
            if (slot === undefined) {
                loadHeld.push(issue);
                loadLines.push(...refused);
                return undefined;
            }
        }
        free.splice(free.indexOf(slot as string), 1);
        // Under load admission the pass MUST go to the host that admitted it:
        // an unpinned `runs-on: pass` could land on a braked host's idle runner.
        return host ?? (load || slots.pinned ? (slot as string) : null);
    };
    const dispatch: Dispatch[] = [];
    const waiting: number[] = [];
    const held: number[] = [];
    for (const r of picked.resume) {
        if (admission.kind === "failed") {
            held.push(r.number);
            continue;
        }
        const device = pin(r.number);
        if (device === undefined) continue;
        const last = hostOf(r.number);
        // A device host overrides the last host: the work may be on another
        // machine, but this issue runs nowhere else (issue #13902).
        const host = take(
            device ??
                (last !== null && slots.online.includes(last) ? last : null),
            r.number,
            () => load!.weightOf(r.number)
        );
        if (host === undefined && device !== null)
            say(r.number, deviceOf(r.number));
        if (host !== undefined)
            dispatch.push({
                issue: r.number,
                model: r.model,
                resume: true,
                host,
                pr: r.pr,
            });
        else waiting.push(r.number);
    }
    // One pass per issue: a resume wins, and two `land-failed` PRs naming one
    // issue repair it once. A resume the depth held is no pass: its
    // `land-failed` PR is still repaired here.
    const seen = new Set(
        picked.resume.map((r) => r.number).filter((n) => !held.includes(n))
    );
    for (const r of repairs) {
        if (seen.has(r.number)) continue;
        const device = pin(r.number);
        if (device === undefined) continue;
        const host = take(device, r.number, () => load!.weightOf(r.number));
        if (host === undefined && device !== null)
            say(r.number, deviceOf(r.number));
        if (host === undefined) {
            if (free.length === 0) break;
            continue;
        }
        seen.add(r.number);
        dispatch.push({
            issue: r.number,
            model: r.model,
            resume: true,
            host,
            pr: r.pr,
        });
    }
    for (const p of picked.plan.batch) {
        if (
            admission.kind !== "open" &&
            !(admission.kind === "red" && healthIssues.has(p.number))
        ) {
            held.push(p.number);
            continue;
        }
        const device = pin(p.number);
        if (device === undefined) continue;
        if (device !== null)
            reserved.set(device, Math.max(0, (reserved.get(device) ?? 0) - 1));
        const host = take(device, p.number, () => p.checkCost.weight);
        if (host === undefined && device !== null)
            say(p.number, deviceOf(p.number));
        if (host === undefined) {
            if (free.length === 0) break;
            continue;
        }
        dispatch.push({
            issue: p.number,
            model: p.model,
            resume: false,
            host,
            pr: null,
        });
    }
    const dispatched = new Set(dispatch.map((d) => d.issue));
    return {
        dispatch,
        release: [...picked.release],
        waiting,
        held: held.filter((n) => !dispatched.has(n)),
        loadHeld: loadHeld.filter((n) => !dispatched.has(n)),
        loadLines,
        deviceLines,
    };
}

/** `TRUSTED_AUTHORS` — logins separated by commas, spaces or new lines. */
export function parseTrustedAuthors(raw: string | undefined): string[] {
    return (raw ?? "")
        .split(/[\s,]+/)
        .map((s) => s.trim().replace(/^@/, ""))
        .filter((s) => s.length > 0);
}

/** The host a runner name belongs to: `<host>-<role>-<n>` (`github-runner`). */
export function hostOfRunnerName(name: string): string | null {
    const m = /^(.+)-(?:pass|lane|seed)-\d+$/.exec(name);
    return m ? m[1] : null;
}

// ─────────────────────────────────────────────────────────────────────────
// `/next-ticket` pre-flight (issue #13902)
// ─────────────────────────────────────────────────────────────────────────

/**
 * The machine's host name: a pass's runner name `<host>-pass-<n>`
 * (`RUNNER_NAME`, the way a pass record names it), else `TOLARIA_HOST` for an
 * interactive session (a terminal has no runner name; set it in the shell
 * profile), else `null`.
 */
export function machineHost(
    env: Readonly<Record<string, string | undefined>>
): string | null {
    const runner = env.RUNNER_NAME ? hostOfRunnerName(env.RUNNER_NAME) : null;
    return runner ?? (env.TOLARIA_HOST?.trim() || null);
}

/** `null` = this machine may work the issue; else the reason to stop before
 *  the claim. Touches no label. An unresolved machine host stops too: it
 *  fails toward "not worked", never toward "any machine". */
export function devicePreflight(
    labels: readonly string[],
    deviceHosts: Readonly<Record<string, string>>,
    host: string | null
): string | null {
    const route = deviceRoute(labels, deviceHosts);
    if (route.kind === "none") return null;
    if (route.kind === "unmapped")
        return `${route.device} maps to no host — not worked`;
    if (route.kind === "several")
        return `several device labels (${route.devices.join(", ")}) — not worked`;
    if (host === null)
        return `needs ${route.device} (host ${route.host}); this machine's host is unknown (no pass RUNNER_NAME, no TOLARIA_HOST) — not claimed`;
    return host === route.host
        ? null
        : `needs ${route.device} (host ${route.host}); this machine is ${host} — not claimed`;
}
