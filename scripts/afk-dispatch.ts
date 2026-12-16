#!/usr/bin/env bun
// `bun run afk:dispatch [--dry-run]` — the AFK dispatcher (issue #5649, PRD
// #5620, ADR 0156 Amendment I § The pass is dispatched, not just triggered).
//
// Run by `.github/workflows/afk-dispatch.yml`, one run at a time (its
// concurrency group), on a `pass` runner as the owner's user. It gathers the
// facts — the queue, the runners, the `afk-pass` and `afk-dispatch` runs, the
// passes' records, this machine's transcripts — and
// `lib/afk-dispatch.ts` decides; this file only reads and acts:
//
//   1. a HOLD (no pass workflow, failure streak, usage limit, budget, no
//      free runner) dispatches nothing and exits 0 — "nothing to do"; the
//      first run that sees a failure streak exits 1, once, for the email —
//      and so does the first that sees a repair pick (a `land-failed` PR)
//      waiting past `afkDispatch.repairAgeHours` under a hold (issue #5957);
//   2. orphan claims (`classifyClaim`'s verdict, `lib/claim-verdict.ts`) are released;
//   3. dead passes' pushed work is dispatched as `resume` — unless the
//      resume breaker trips: `afkDispatch.zombieResumes`
//      consecutive resumes that left the PR's head and labels unchanged hand
//      the issue back as `ready-for-human` with one comment, and the run
//      exits 1 once, for the email — then fresh picks
//      are claimed (`in-progress`, re-read just before) and dispatched to
//      `afk-pass.yml` with their issue and model tier — as far as the merge
//      queue's depth admits them (no fresh pick past
//      `afkDispatch.queueMax` `ready-to-land` PRs, repairs only past
//      `afkDispatch.failedMax` `land-failed` ones; logged, exits 0).
//
// `--dry-run` reads everything and prints the plan; it claims, releases and
// dispatches nothing. Nothing here prints Claude output or an issue body:
// the job log is public.

import { mkdtempSync, readFileSync, rmSync, appendFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { gh } from "./lib/gh";
import { repairDispatchables, repairPicks } from "./lib/repair-dispatchables";
import { sanitizeHost } from "./lib/github-runner";
import {
    SLOTS_VARIABLE,
    capsOf,
    excessToStop,
    parseOverrides,
    parseSlotsSchedule,
    slotsNow,
} from "./lib/afk-slots";
import { HEALTH_LABEL, parseMarker } from "./lib/health-issues";
import { releaseEditArgs, CLAIM_LABEL } from "./lib/claim-labels";
import { pick, type IssueProvenance, type JudgedClaim } from "./lib/picker";
import {
    classifyClaims,
    fetchBranchNames,
    fetchOpenPrRows,
    landQueueByBranch,
    openPrMap,
    shChecked,
    withClaimTimes,
    type ClaimedIssue,
    type OpenPrRow,
} from "./lib/claim-verdict";
import {
    DEFAULT_STALLED_PR_HOURS,
    parseAreaModels,
    parseStalledPrHours,
    ownerWaitPrsOf,
    planHoldLines,
    stalledPrLine,
    type PlanConfig,
    type RepairItem,
} from "./lib/queue-plan";
import {
    DEFAULTS,
    liveQueuePort,
    openPrFiles,
    readReadyQueue,
} from "./queue-plan";
import { readUsageWindow, DEFAULT_PROJECTS_DIR } from "./usage-window";
import { CONFIG_PATH, ORIGIN_BASE } from "./lib/branches";
import {
    ACK_MARKER,
    PASS_RECORD_ARTIFACT,
    PASS_WORKFLOW,
    agedRepairLines,
    agedRepairNotice,
    budgetReading,
    isLostRun,
    type JobStep,
    hostStreaks,
    quarantinedHosts,
    quarantineLine,
    quarantineToNotify,
    holdAdmitsRepairs,
    holdFor,
    type HoldInput,
    holdReleases,
    idleDispatchLine,
    idleDispatchNotice,
    hostOfRunnerName,
    hostAdmission,
    passRunIssue,
    PASS_LABEL,
    runnerHost,
    lastPassRun,
    livePassIssues,
    mayClaim,
    parseAfkDispatchConfig,
    parsePassRecord,
    parseTrustedAuthors,
    passSlots,
    planDispatch,
    planRepairsUnderHold,
    dispatchAdmission,
    redPile,
    redPileLine,
    type HealthRed,
    queueDepth,
    usageLimitResetAt,
    WORKFLOW_RUN_FIELDS,
    zombieComment,
    zombieHandBackArgs,
    zombieLine,
    breakResumes,
    parseWorkflowRuns,
    type BudgetConfig,
    type Dispatch,
    type PassRecord,
    type RepairPick,
    type RunnerRow,
    type DispatchPlan,
    type WorkflowRun,
    type HostLoadInput,
    type HostLoadReading,
} from "./lib/afk-dispatch";
import { readHostLoad, hostLoadVariable } from "./lib/host-load";
import { HOST_LOAD_STALE_MS } from "./lib/heartbeat";
import { issueCheckCost } from "./lib/issue-check-cost";
import { parseTargetFiles } from "./lib/queue-plan";

const DISPATCH_WORKFLOW = "afk-dispatch.yml";
const DRY_RUN = process.argv.includes("--dry-run");

function say(line: string): void {
    console.log(`afk-dispatch: ${line}`);
}

/** The job summary carries the decision, numbers only. */
function summary(lines: string[]): void {
    const file = process.env.GITHUB_STEP_SUMMARY;
    if (!file) return;
    try {
        appendFileSync(file, ["### afk-dispatch", "", ...lines, ""].join("\n"));
    } catch {
        // A summary that cannot be written is not a reason to fail the run.
    }
}

function repo(): string {
    const env = process.env.GITHUB_REPOSITORY;
    if (env) return env;
    return gh([
        "repo",
        "view",
        "--json",
        "nameWithOwner",
        "--jq",
        ".nameWithOwner",
    ]).trim();
}

function envNumber(name: string, fallback: number): number {
    const raw = process.env[name];
    if (raw === undefined || raw.trim() === "") return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
}

function workflowRuns(
    workflow: string,
    limit: number,
    filter: string[] = []
): WorkflowRun[] {
    return parseWorkflowRuns(
        gh([
            "run",
            "list",
            "--workflow",
            workflow,
            ...filter,
            "--limit",
            String(limit),
            "--json",
            WORKFLOW_RUN_FIELDS,
        ])
    );
}

/** The workflow exists on the default branch and is enabled. */
function workflowActive(slug: string, workflow: string): boolean {
    try {
        const state = gh([
            "api",
            `repos/${slug}/actions/workflows/${workflow}`,
            "--jq",
            ".state",
        ]).trim();
        return state === "active";
    } catch {
        return false;
    }
}

/** The job steps of a run (`gh run view --json jobs`); `null` when the read
 *  failed, which is an unknown, never a lost run. */
function runJobSteps(id: number): JobStep[][] | null {
    try {
        const out = JSON.parse(
            gh(["run", "view", String(id), "--json", "jobs"])
        ) as {
            jobs: { steps?: { name: string; conclusion: string | null }[] }[];
        };
        return out.jobs.map((j) =>
            (j.steps ?? []).map((s) => ({
                name: s.name,
                conclusion: s.conclusion || null,
            }))
        );
    } catch {
        return null;
    }
}

/** The records of the pass runs that ended inside the window. `missing`
 *  counts runs that finished (success or failure) and so owe one, but whose
 *  record could not be read — a fact the budget guard must not lose. `lost`
 *  names runs whose runner died before the job could write one (issue
 *  #8062): no record exists, so nothing was unreadable. */
function passRecords(
    runs: readonly WorkflowRun[],
    sinceMs: number
): { records: PassRecord[]; missing: number; lost: number[] } {
    const dir = mkdtempSync(join(tmpdir(), "afk-dispatch-"));
    try {
        const records: PassRecord[] = [];
        let missing = 0;
        const lost: number[] = [];
        for (const r of runs) {
            if (r.status !== "completed" || Date.parse(r.updatedAt) < sinceMs)
                continue;
            const into = join(dir, String(r.id));
            let rec: PassRecord | null = null;
            try {
                execFileSync(
                    "gh",
                    [
                        "run",
                        "download",
                        String(r.id),
                        "--name",
                        PASS_RECORD_ARTIFACT,
                        "--dir",
                        into,
                    ],
                    { stdio: "ignore" }
                );
                rec = parsePassRecord(
                    readFileSync(join(into, "record.json"), "utf8")
                );
            } catch {
                rec = null;
            }
            if (rec) records.push(rec);
            else if (r.conclusion === "success" || r.conclusion === "failure") {
                const jobs =
                    r.conclusion === "failure" ? runJobSteps(r.id) : null;
                if (jobs && isLostRun(jobs)) lost.push(r.id);
                else missing++;
            }
        }
        return { records, missing, lost };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

function runners(slug: string): RunnerRow[] {
    const lines = gh([
        "api",
        "--paginate",
        `repos/${slug}/actions/runners`,
        "--jq",
        ".runners[] | {name, status, busy, labels: [.labels[].name]} | @json",
    ]);
    return lines
        .split("\n")
        .filter((l) => l.trim() !== "")
        .map((l) => JSON.parse(l) as RunnerRow);
}

/**
 * Every claim's verdict — `lib/claim-verdict.ts`'s `classifyClaims`, the ONE
 * authority (issue #6223), over the union of the evidence: the claim time,
 * the `afk-pass` runs, local and pushed branches (the primary checkout's:
 * the job worktree shares its refs and worktrees),
 * open PRs and their queue state. Every read is fail-closed: a failed one
 * throws, and the caller releases nothing.
 */
function judgeClaims(
    slug: string,
    claimed: readonly ClaimedIssue[],
    passRuns: readonly WorkflowRun[],
    /** The run's one `gh pr list`, when it already made it. */
    openPrRows?: OpenPrRow[],
    /** Filled with each claim's verdict and reason, for the resume
     *  breaker's comment (issue #12065). */
    verdictText?: Map<number, string>
): JudgedClaim[] {
    if (claimed.length === 0) return [];
    const rows = openPrRows ?? fetchOpenPrRows(shChecked);
    const prs = openPrMap(rows);
    const verdicts = classifyClaims(
        withClaimTimes([...claimed], shChecked, slug),
        {
            prBranches: new Set(prs.keys()),
            prs,
            landQueue: landQueueByBranch(rows),
            branches: fetchBranchNames(shChecked),
            baseRef: ORIGIN_BASE,
            countRunner: shChecked,
            passRuns,
        }
    );
    if (DRY_RUN)
        for (const c of verdicts)
            say(`claim #${c.issue}: ${c.verdict.state} — ${c.verdict.reason}`);
    for (const c of verdicts)
        verdictText?.set(
            c.issue,
            `\`${c.verdict.state}\` — ${c.verdict.reason}`
        );
    return verdicts.map((c) => ({
        issue: c.issue,
        state: c.verdict.state,
        pr: c.pr,
    }));
}

/** Who opened each queued issue; who applied `ready-for-agent` is read only
 *  for an issue whose author the policy does not already trust. */
function provenance(
    slug: string,
    numbers: readonly number[],
    trusted: (login: string) => boolean
): Record<number, IssueProvenance> {
    const authors = new Map<number, string | null>();
    const rows = JSON.parse(
        gh([
            "issue",
            "list",
            "--label",
            "ready-for-agent",
            "--state",
            "open",
            "--limit",
            String(Math.max(DEFAULTS.limit, numbers.length + 50)),
            "--json",
            "number,author",
        ])
    ) as { number: number; author: { login: string } | null }[];
    for (const r of rows) authors.set(r.number, r.author?.login ?? null);
    const out: Record<number, IssueProvenance> = {};
    for (const n of numbers) {
        const author = authors.get(n) ?? null;
        let readyBy: string | null = null;
        if (author === null || !trusted(author)) {
            try {
                const actors = gh([
                    "api",
                    "--paginate",
                    `repos/${slug}/issues/${n}/events`,
                    "--jq",
                    '.[] | select(.event == "labeled" and .label.name == "ready-for-agent") | .actor.login',
                ])
                    .split("\n")
                    .filter((l) => l.trim() !== "");
                readyBy = actors.length ? actors[actors.length - 1] : null;
            } catch {
                readyBy = null;
            }
        }
        out[n] = { author, readyBy };
    }
    return out;
}

/** Passes allowed per host now (`afk:slots`, issue #12429): the schedule and
 *  the override variable. Unreadable → the schedule alone, never a stall. */
function hostCaps(): Record<string, number> {
    let raw: string | null = process.env[SLOTS_VARIABLE] || null;
    if (!raw) {
        try {
            raw = gh(["variable", "get", SLOTS_VARIABLE]).trim() || null;
        } catch {
            raw = null;
        }
    }
    let doc: unknown = null;
    try {
        doc = JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
    } catch {
        /* defaults */
    }
    return capsOf(
        slotsNow(parseSlotsSchedule(doc), parseOverrides(raw), Date.now())
    );
}

/** One host's Host Load Report from its Actions variable (issue #12060);
 *  unreadable, missing or old → `"stale"`. */
function readHostReport(host: string): HostLoadReading {
    let value: string | null = null;
    try {
        value = gh(["variable", "get", hostLoadVariable(host)]).trim() || null;
    } catch {
        value = null;
    }
    return readHostLoad(value, Date.now(), HOST_LOAD_STALE_MS);
}

/** The check weight of an issue already claimed or picked: its declared
 *  Target files, else its `area:*` label (issue #12059). Unreadable → 2. */
function issueWeight(issue: number): number {
    try {
        const d = JSON.parse(
            gh(["issue", "view", String(issue), "--json", "labels,body"])
        ) as { labels: { name: string }[]; body: string };
        return issueCheckCost({
            labels: d.labels.map((l) => l.name),
            targetFiles: parseTargetFiles(d.body ?? ""),
        }).weight;
    } catch {
        return 2;
    }
}

/** `--now` overrides (issue #12429): cancel the newest running passes on a
 *  host beyond its override count. A drain override cancels nothing. */
function stopExcessPasses(
    slug: string,
    passRuns: readonly WorkflowRun[]
): void {
    const now = Date.now();
    const stop = parseOverrides(
        process.env[SLOTS_VARIABLE] ?? safeVariable()
    ).filter((o) => o.now && o.until > now);
    for (const o of stop) {
        const running = passRuns
            .filter((r) => r.status === "in_progress")
            .filter((r) => hostOfRun(slug, r.id) === o.host)
            .map((r) => ({ id: r.id, startedAt: Date.parse(r.createdAt) }));
        for (const r of excessToStop(running, o.slots)) {
            try {
                gh(["run", "cancel", String(r.id)]);
                say(`--now override: cancelled pass run ${r.id}`);
            } catch {
                /* the next run retries */
            }
        }
    }
}

function safeVariable(): string | null {
    try {
        return gh(["variable", "get", SLOTS_VARIABLE]).trim() || null;
    } catch {
        return null;
    }
}

/** The host of a dead pass's last run, from the runner that ran its job. */
function hostOfRun(slug: string, runId: number): string | null {
    try {
        const name = gh([
            "api",
            `repos/${slug}/actions/runs/${runId}/jobs`,
            "--jq",
            '[.jobs[] | select(.labels | index("pass")) | .runner_name][0] // empty',
        ]).trim();
        return name ? hostOfRunnerName(name) : null;
    } catch {
        return null;
    }
}

/** One pass run's jobs, from one REST read (issue #10632): the steps
 *  `isLostRun` reads and the runner its `pass` job ran on. */
interface PassJobs {
    steps: JobStep[][];
    runner: string | null;
}

function passJobs(slug: string, runId: number): PassJobs | null {
    try {
        const out = JSON.parse(
            gh([
                "api",
                `repos/${slug}/actions/runs/${runId}/jobs`,
                "--jq",
                "[.jobs[] | {runner: .runner_name, labels, steps: [(.steps // [])[] | {name, conclusion}]}]",
            ])
        ) as {
            runner: string | null;
            labels: string[];
            steps: { name: string; conclusion: string | null }[];
        }[];
        const pass = out.find((j) => j.labels.includes(PASS_LABEL));
        return {
            steps: out.map((j) =>
                j.steps.map((s) => ({
                    name: s.name,
                    conclusion: s.conclusion || null,
                }))
            ),
            runner: pass?.runner || null,
        };
    } catch {
        return null;
    }
}

/** A runner's host by the SAME authority `passSlots` uses — its `host:`
 *  label — so a quarantine always names a host the slots can drop; the
 *  runner-name convention only for a runner no longer listed. */
function hostOfNamedRunner(
    rows: readonly RunnerRow[],
    name: string
): string | null {
    const row = rows.find((r) => r.name === name);
    return row ? runnerHost(row) : hostOfRunnerName(name);
}

/** Open `health-red` issues as plain data: one failure family each. */
function openHealthReds(): HealthRed[] {
    const raw = JSON.parse(
        gh([
            "issue",
            "list",
            "--state",
            "open",
            "--label",
            HEALTH_LABEL,
            "--limit",
            "200",
            "--json",
            "number,createdAt,body",
        ])
    ) as { number: number; createdAt: string; body: string }[];
    return raw.flatMap((i) => {
        const marker = parseMarker(i.body);
        return marker === null
            ? []
            : [
                  {
                      issue: i.number,
                      createdAt: i.createdAt,
                      tests: marker.tests.length,
                  },
              ];
    });
}

function labelsOf(issue: number): string[] {
    const raw = JSON.parse(
        gh(["issue", "view", String(issue), "--json", "labels"])
    ) as {
        labels: { name: string }[];
    };
    return raw.labels.map((l) => l.name);
}

function dispatchPass(d: Dispatch): void {
    gh([
        "workflow",
        "run",
        PASS_WORKFLOW,
        "-f",
        `issue=${d.issue}`,
        "-f",
        `model=${d.model}`,
        "-f",
        `resume=${d.resume}`,
        "-f",
        `host=${d.host ?? ""}`,
    ]);
}

/** Dispatches the `land-failed` repairs while a hold that admits them stands
 *  (`holdAdmitsRepairs`). Returns true when an act failed. Unreadable lists
 *  or slots cost the repairs this run, never the hold's own reporting. */
function repairsUnderHold(
    slug: string,
    passRuns: readonly WorkflowRun[],
    now: number,
    quarantined: readonly string[]
): boolean {
    let plan: DispatchPlan;
    try {
        const slots = passSlots(
            runners(slug),
            process.env.RUNNER_NAME ?? null,
            passRuns,
            quarantined,
            hostCaps()
        );
        if (slots.free.length === 0) {
            say("repairs under hold: no free pass runner");
            return false;
        }
        const config: PlanConfig = {
            batchCap: slots.free.length,
            staleClaimHours: DEFAULTS.staleClaimHours,
            defaultImplModel: DEFAULTS.defaultImplModel,
            areaModels: parseAreaModels(
                JSON.parse(readFileSync(CONFIG_PATH, "utf8"))
            ),
            now: new Date(now).toISOString(),
            excludeHitl: true,
        };
        plan = planRepairsUnderHold(
            slots,
            repairDispatchables(slug, passRuns, config, true)
        );
    } catch (err) {
        say(
            `repairs under hold unreadable (${(err as Error).message.split("\n")[0]}) — none this run`
        );
        return false;
    }
    const lines: string[] = [];
    let failed = false;
    for (const d of plan.dispatch) {
        try {
            dispatchPass(d);
            lines.push(
                `dispatched #${d.issue} (${d.model}, repair PR #${d.pr})`
            );
        } catch (err) {
            failed = true;
            lines.push(
                `dispatch #${d.issue} failed: ${(err as Error).message.split("\n")[0]}`
            );
        }
    }
    const shown = lines.length ? lines : ["no repair to dispatch"];
    for (const l of shown) say(`repairs under hold: ${l}`);
    summary(["", ...shown.map((l) => `- repairs under hold: ${l}`)]);
    return failed;
}

async function main(): Promise<void> {
    const slug = repo();
    const owner = process.env.GITHUB_REPOSITORY_OWNER ?? slug.split("/")[0];
    const now = Date.now();
    const budget: BudgetConfig = {
        budget: envNumber("AFK_TOKEN_BUDGET", 0),
        maxPct: envNumber("AFK_BUDGET_MAX_PCT", 80),
        hours: envNumber("AFK_BUDGET_HOURS", 5),
    };
    const sinceMs = now - budget.hours * 3_600_000;
    const selfRunner = process.env.RUNNER_NAME ?? null;
    const thisHost =
        (selfRunner && hostOfRunnerName(selfRunner)) ||
        sanitizeHost(hostname());

    // ── holds: everything below is cheap next to a queue read ──
    const dispatcherActive = workflowActive(slug, DISPATCH_WORKFLOW);
    const active = workflowActive(slug, PASS_WORKFLOW);
    const passRuns = active ? workflowRuns(PASS_WORKFLOW, 200) : [];
    // Only two kinds of dispatcher run matter to the streak: the owner's acks
    // (always a dispatch) and the failed runs (the email already sent). Read
    // by filter, so a burst of skipped label-event runs never pushes either
    // out of the window.
    const dispatchRuns = [
        // Every pass-end trigger is a dispatch too: deep enough that the
        // owner's last ack stays in view across a long run of passes.
        ...workflowRuns(DISPATCH_WORKFLOW, 500, [
            "--event",
            "workflow_dispatch",
        ]),
        ...workflowRuns(DISPATCH_WORKFLOW, 20, ["--status", "failure"]),
    ];
    const { records, missing, lost } = active
        ? passRecords(passRuns, sinceMs)
        : { records: [], missing: 0, lost: [] as number[] };
    const lostLine = lost.length
        ? `lost with their runner, no record, charged nothing to the budget: run ${lost.join(", run ")}`
        : null;
    if (lostLine) say(lostLine);
    // The streak is per host (issue #10632): the runners name the hosts.
    // Unreadable runners → no known host: every run is charged to
    // `UNKNOWN_HOST`, failing closed, with no jobs read for the host.
    let runnerRows: RunnerRow[] | null = null;
    try {
        runnerRows = runners(slug);
    } catch (err) {
        say(
            `runners unreadable (${(err as Error).message.split("\n")[0]}) — the failure streak cannot tell hosts apart`
        );
    }
    const onlineHosts = runnerRows
        ? passSlots(runnerRows, null, []).online
        : [];
    // The streak's window is wider than the budget's: ONE jobs read per run
    // the walk meets, cached, answering both "lost?" and "which host?".
    // Unreadable → not lost (fail closed) and `UNKNOWN_HOST`.
    const jobs = new Map<number, PassJobs | null>();
    const jobsOf = (r: WorkflowRun): PassJobs | null => {
        if (!jobs.has(r.id)) jobs.set(r.id, passJobs(slug, r.id));
        return jobs.get(r.id) ?? null;
    };
    const lostRun = (r: WorkflowRun): boolean => {
        const j = jobsOf(r);
        return j !== null && isLostRun(j.steps);
    };
    const hostOfPass = (r: WorkflowRun): string | null => {
        if (runnerRows === null) return null;
        const name = jobsOf(r)?.runner ?? null;
        return name === null ? null : hostOfNamedRunner(runnerRows, name);
    };
    const streaks = active
        ? hostStreaks(passRuns, dispatchRuns, lostRun, hostOfPass, onlineHosts)
        : {};
    const quarantined = quarantinedHosts(streaks);
    const quarantine = quarantineLine(streaks);
    // No RED hold (ADR 0191 §3, issue #12433): the old health verdict is no
    // longer read, so neither a RED nor an unreadable store holds a pass.
    // `holdFor` keeps both kinds until issue #12440 deletes them.
    const red = null;
    const local = active
        ? (await readUsageWindow(DEFAULT_PROJECTS_DIR, sinceMs)).models
        : {};
    const reading = budgetReading(
        local,
        records,
        thisHost,
        sinceMs,
        budget.budget
    );
    const holdInput: HoldInput = {
        dispatcherActive,
        passWorkflowActive: active,
        healthError: null,
        missingRecords: missing,
        streaks,
        onlineHosts,
        red,
        usageLimitResetAt: usageLimitResetAt(records, now),
        budget,
        reading,
    };
    const hold = holdFor(holdInput);
    const budgetLine = `budget ${reading.pct.toFixed(1)}% of ${budget.budget} over ${budget.hours} h (other machines ${Math.round(reading.remote)})`;
    if (hold) {
        say(`hold (${hold.kind}): ${hold.message}`);
        // An unreadable repair list is no aged pick: a crash here would fail
        // the run with no PR named, and that failure would spend the one
        // email the condition owes (`agedRepairNotice`).
        let repairs: RepairPick[] = [];
        let config = parseAfkDispatchConfig(null);
        if (hold.kind !== "disabled") {
            try {
                config = parseAfkDispatchConfig(
                    JSON.parse(readFileSync(CONFIG_PATH, "utf8"))
                );
                repairs = repairPicks(slug);
            } catch (err) {
                say(
                    `repair picks unreadable (${(err as Error).message.split("\n")[0]}) — no aged-repair check this run`
                );
            }
        }
        // Releasing starts no pass: orphans are released under any hold but
        // the kill switch (issue #6194). Unreadable → none this run.
        const released: string[] = [];
        let releaseFailed = false;
        try {
            if (hold.kind === "disabled") throw new Error("kill switch");
            const claimedNow = readReadyQueue().filter((i) =>
                i.labels.some((l) => l.name === CLAIM_LABEL)
            );
            const orphans = holdReleases(
                hold,
                judgeClaims(slug, claimedNow, passRuns)
            );
            if (DRY_RUN)
                say(
                    `would release: ${orphans.map((n) => `#${n}`).join(", ") || "none"}`
                );
            else
                for (const n of orphans)
                    try {
                        gh(releaseEditArgs(n));
                        released.push(`released orphan claim #${n}`);
                    } catch (err) {
                        releaseFailed = true;
                        released.push(
                            `release #${n} failed: ${(err as Error).message.split("\n")[0]}`
                        );
                    }
        } catch (err) {
            if (hold.kind !== "disabled")
                say(
                    `claims unreadable (${(err as Error).message.split("\n")[0]}) — no release this run`
                );
        }
        for (const l of released) say(l);
        const repairsAdmitted = holdAdmitsRepairs(
            hold,
            holdFor({ ...holdInput, red: null })
        );
        const aged = agedRepairNotice(hold, repairs, dispatchRuns, config, now);
        const agedLines = agedRepairLines(aged.aged, hold);
        for (const l of agedLines) say(l);
        summary([
            `**hold** \`${hold.kind}\`: ${hold.message}`,
            "",
            ...agedLines.map((l) => `- ${l}`),
            ...(agedLines.length ? [""] : []),
            ...released.map((l) => `- ${l}`),
            ...(released.length ? [""] : []),
            ...(lostLine ? [lostLine, ""] : []),
            budgetLine,
        ]);
        let fail = releaseFailed;
        // A new quarantine under another hold (RED, budget…) still mails
        // once (issue #10632): that hold's own failed run would otherwise
        // count as the quarantine's email.
        if (
            hold.kind !== "failure-streak" &&
            quarantineToNotify(streaks).length > 0
        ) {
            say(
                `${quarantine}; failing this run once so GitHub emails the owner`
            );
            fail = true;
        }
        if (hold.kind === "failure-streak" && hold.notify) {
            say(
                `failing this run once so GitHub emails the owner; acknowledge with "${ACK_MARKER}" (ack_failures=true)`
            );
            fail = true;
        }
        // Repairs a RED admits are dispatched below: no email for them.
        if (aged.notify && !repairsAdmitted) {
            say(
                `failing this run once so GitHub emails the owner: ${aged.aged.length} repair pick(s) wait under the hold`
            );
            fail = true;
        }
        if (repairsAdmitted && !DRY_RUN) {
            // Repair passes under a RED (issue #6652): a repair works on its
            // own PR's branch, never the base. New issues and resumes stay held.
            if (repairsUnderHold(slug, passRuns, now, quarantined)) fail = true;
        }
        if (fail) process.exit(1);
        return;
    }

    if (quarantine) say(quarantine);
    // A new quarantine mails the owner once (issue #10632): the run fails at
    // its end, after the healthy hosts' dispatches.
    const notifyQuarantine = quarantineToNotify(streaks).length > 0;
    const slots = passSlots(
        runnerRows ?? runners(slug),
        selfRunner,
        passRuns,
        quarantined,
        hostCaps()
    );
    if (!DRY_RUN) stopExcessPasses(slug, passRuns);
    if (slots.free.length === 0) {
        say("nothing to do: no free pass runner");
        summary([
            "nothing to do: no free `pass` runner",
            "",
            ...(quarantine ? [quarantine, ""] : []),
            ...(lostLine ? [lostLine, ""] : []),
            budgetLine,
        ]);
        if (notifyQuarantine) process.exit(1);
        return;
    }

    // The queue's depth (issue #6988), from the one `gh pr list` the claim
    // verdicts read too — read only once a slot is free. Unreadable → the run
    // fails: the claims need it.
    let dispatchConfig = parseAfkDispatchConfig(null);
    // Area routing (issue #7654): an unreadable or malformed table degrades
    // to the default tier, loudly — it never fails the pick.
    let areaModels: Record<string, string> | undefined;
    let stalledPrHours = DEFAULT_STALLED_PR_HOURS;
    try {
        const doc = JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
        dispatchConfig = parseAfkDispatchConfig(doc);
        areaModels = parseAreaModels(doc);
        stalledPrHours = parseStalledPrHours(doc);
    } catch (err) {
        say(
            `config unreadable (${(err as Error).message.split("\n")[0]}) — queue limits ${dispatchConfig.queueMax}/${dispatchConfig.failedMax}, NO area model routing (default tier)`
        );
    }
    const prRows = fetchOpenPrRows(shChecked);
    const depth = queueDepth(prRows);
    // The red pile (ADR 0191 §3, issue #12437): open health issues are the
    // last report's standing. Unreadable → open, loudly: a failed read must
    // not close the door on every pick.
    let pile = redPile([], dispatchConfig, now);
    try {
        pile = redPile(openHealthReds(), dispatchConfig, now);
    } catch (err) {
        say(
            `health issues unreadable (${(err as Error).message.split("\n")[0]}) — red pile read as empty`
        );
    }
    const admission = dispatchAdmission(depth, pile, dispatchConfig);
    const pileLine = redPileLine(pile, dispatchConfig);
    const depthLine = `queue: ready-to-land ${depth.ready} (max ${dispatchConfig.queueMax}), land-failed ${depth.failed} (max ${dispatchConfig.failedMax})`;

    // ── pick ──
    const issues = readReadyQueue();
    const trust = {
        owner,
        trustedAuthors: parseTrustedAuthors(process.env.TRUSTED_AUTHORS),
    };
    const trusted = (login: string) =>
        login === trust.owner || trust.trustedAuthors.includes(login);
    const claimed = issues.filter((i) =>
        i.labels.some((l) => l.name === CLAIM_LABEL)
    );
    const config: PlanConfig = {
        batchCap: slots.free.length,
        staleClaimHours: DEFAULTS.staleClaimHours,
        defaultImplModel: DEFAULTS.defaultImplModel,
        areaModels,
        stalledPrHours,
        now: new Date(now).toISOString(),
        excludeHitl: true,
    };
    const prs = openPrFiles();
    // An unreadable repair list costs the repairs this run, never the batch —
    // and leaves `repairOwed` unknown, so no `land-failed` PR reads stalled.
    let repairs: RepairItem[] = [];
    let repairOwed: Set<number> | undefined;
    try {
        const unreadable = new Set<number>();
        repairs = repairDispatchables(slug, passRuns, config, true, unreadable);
        repairOwed = new Set([...repairs.map((r) => r.pr), ...unreadable]);
    } catch (err) {
        say(
            `repair picks unreadable (${(err as Error).message.split("\n")[0]}) — no repair this run`
        );
    }
    const verdictText = new Map<number, string>();
    const pickedRaw = pick({
        prFiles: prs.files,
        prByIssue: prs.byIssue,
        prFacts: prs.facts,
        // The runs are the liveness evidence (issue #10716): a claim label
        // beside an open PR is not a pass.
        livePasses: livePassIssues(passRuns),
        repairOwed,
        issues,
        config,
        port: liveQueuePort(),
        trust,
        provenance: provenance(
            slug,
            issues.map((i) => i.number),
            trusted
        ),
        claims: judgeClaims(slug, claimed, passRuns, prRows, verdictText),
    });
    // The resume breaker (issue #12065): an issue whose last resumes changed
    // nothing is not resumed again — handed back below, whatever the reason
    // its claim keeps reading as resumable.
    const broken = breakResumes(pickedRaw, repairs, records, dispatchConfig);
    const { picked, trips } = broken;
    repairs = broken.repairs;
    // Admission by host load (ADR 0156 Amendment X, issue #12060).
    const weights = new Map<number, number>();
    const weightOf = (n: number): number => {
        if (!weights.has(n)) weights.set(n, issueWeight(n));
        return weights.get(n) as number;
    };
    const loadInput: HostLoadInput = {
        config: dispatchConfig.hostBudget,
        reports: Object.fromEntries(
            [...new Set(slots.free)].map((h) => [h, readHostReport(h)])
        ),
        running: passRuns
            .filter((r) => r.status === "in_progress")
            .flatMap((r) => {
                const host = hostOfPass(r);
                const n = passRunIssue(r.title);
                return host === null || n === null
                    ? []
                    : [{ host, weight: weightOf(n) }];
            }),
        weightOf,
    };
    const plan = planDispatch(
        picked,
        slots,
        (issue) => {
            const last = lastPassRun(passRuns, issue);
            return last ? hostOfRun(slug, last.id) : null;
        },
        repairs,
        admission,
        new Set(
            issues
                .filter((i) => i.labels.some((l) => l.name === HEALTH_LABEL))
                .map((i) => i.number)
        ),
        loadInput
    );
    const resumed = new Set(picked.resume.map((r) => r.number));
    const repairing = new Set(
        repairs.map((r) => r.number).filter((n) => !resumed.has(n))
    );

    const lines = [
        // Counts and issue numbers only: host names stay off a public log.
        `free pass slots: ${slots.free.length}`,
        ...(quarantine ? [quarantine] : []),
        depthLine,
        pileLine,
        ...(admission.kind === "open"
            ? []
            : [
                  `hold: ${admission.message}; held: ${plan.held.map((n) => `#${n}`).join(", ") || "none"}`,
              ]),
        `release: ${plan.release.map((n) => `#${n}`).join(", ") || "none"}`,
        `dispatch: ${plan.dispatch.map((d) => `#${d.issue} ${d.model}${repairing.has(d.issue) ? ` repair PR #${d.pr}` : d.resume ? " resume" : ""}${d.host ? " (pinned)" : ""}`).join(", ") || "none"}`,
        // Why free slots stay empty on purpose (issues #8920, #9137).
        ...planHoldLines(picked.plan),
        ...Object.entries(loadInput.reports).map(([h, r]) => {
            const v = hostAdmission(
                r,
                loadInput.running
                    .filter((x) => x.host === h)
                    .map((x) => x.weight),
                0,
                loadInput.config,
                h
            );
            return `host ${h} budget: load ${v.used}/${v.units} (manual ${v.manual}, heavy ${v.heavy ? "y" : "n"})${r === "stale" ? ", report stale" : ""}${v.why === "brake" ? ", memory brake" : ""}`;
        }),
        ...plan.loadLines,
        `resume waiting for its host: ${plan.waiting.map((n) => `#${n}`).join(", ") || "none"}`,
        `untrusted, skipped: ${picked.untrusted.length}`,
        budgetLine,
        // A warning, never a failure or an edit of the PR (issue #8258).
        ...(picked.plan.stalledPrs ?? []).map(stalledPrLine),
        ...trips.map(zombieLine),
    ];
    for (const l of lines) say(l);
    // The silent stall (issue #10716): free slots, nothing dispatched, files
    // held by PRs nobody works on. Fails ONE run per episode, for the email.
    const byFiles = picked.plan.deferred.filter((d) =>
        /^(target files|every slot reserved|no declared target files)/.test(
            d.reason
        )
    );
    const idle = idleDispatchNotice(
        {
            freeSlots: slots.free.length,
            admissionOpen: admission.kind === "open",
            // A load hold is explained too: a hold, not a stall.
            explained:
                planHoldLines(picked.plan).length === 0 &&
                plan.loadHeld.length === 0,
            dispatched: plan.dispatch.length,
            deferred: byFiles.length,
        },
        passRuns,
        dispatchRuns,
        dispatchConfig,
        now
    );
    const idleLines = idle.idle
        ? [idleDispatchLine(byFiles, prs.byIssue, ownerWaitPrsOf(prs.facts))]
        : [];
    for (const l of idleLines) say(l);
    if (idle.notify && !DRY_RUN)
        say(
            `failing this run once so GitHub emails the owner: no pass started for ${idle.idleHours?.toFixed(1) ?? `> ${dispatchConfig.idleHours}`} h with a free slot`
        );
    if (DRY_RUN) {
        say("dry run — nothing claimed, released or dispatched");
        return;
    }

    // ── act ── each act on its own: one failed `gh` call never skips the
    // rest, and the run fails once, at the end, naming every failure.
    const done: string[] = [];
    let failures = 0;
    const attempt = (what: string, act: () => void): boolean => {
        try {
            act();
            return true;
        } catch (err) {
            failures++;
            done.push(
                `${what} failed: ${(err as Error).message.split("\n")[0]}`
            );
            return false;
        }
    };
    for (const n of plan.release)
        if (attempt(`release #${n}`, () => gh(releaseEditArgs(n))))
            done.push(`released #${n}`);
    // The hand-back first, then its one comment: a comment whose relabel
    // failed would be posted again by the next run.
    for (const t of trips)
        if (
            attempt(`hand back #${t.issue}`, () =>
                gh(zombieHandBackArgs(t.issue))
            ) &&
            attempt(`comment #${t.issue}`, () =>
                gh([
                    "issue",
                    "comment",
                    String(t.issue),
                    "--body",
                    zombieComment(
                        t,
                        verdictText.get(t.issue) ?? "unknown (not read)"
                    ),
                ])
            )
        )
            done.push(`handed back #${t.issue} (resume breaker)`);
    for (const d of plan.dispatch) {
        if (!d.resume) {
            let free = false;
            if (
                !attempt(
                    `read #${d.issue}`,
                    () => (free = mayClaim(labelsOf(d.issue)))
                )
            )
                continue;
            if (!free) {
                done.push(`#${d.issue} claimed meanwhile — skipped`);
                continue;
            }
            const claimed = attempt(`claim #${d.issue}`, () =>
                gh([
                    "issue",
                    "edit",
                    String(d.issue),
                    "--add-label",
                    CLAIM_LABEL,
                    "--add-assignee",
                    "@me",
                ])
            );
            if (!claimed) continue;
        }
        if (attempt(`dispatch #${d.issue}`, () => dispatchPass(d)))
            done.push(
                `dispatched #${d.issue} (${d.model}${d.resume ? ", resume" : ""})`
            );
        // A fresh claim with no run behind it: undo it now.
        else if (!d.resume)
            attempt(`release #${d.issue}`, () => gh(releaseEditArgs(d.issue)));
    }
    for (const l of done) say(l);
    summary([
        ...[...lines, ...idleLines].map((l) => `- ${l}`),
        "",
        ...done.map((l) => `- ${l}`),
        ...(lostLine ? ["", lostLine] : []),
    ]);
    if (notifyQuarantine)
        say(
            `failing this run once so GitHub emails the owner about the quarantined host(s); acknowledge with "${ACK_MARKER}" (ack_failures=true)`
        );
    // A trip fails the run once, for the email: the hand-back takes the issue
    // out of the queue, so no later run trips it again.
    if (trips.length > 0)
        say(
            `failing this run once so GitHub emails the owner: ${trips.length} issue(s) handed back by the resume breaker`
        );
    if (failures > 0 || notifyQuarantine || idle.notify || trips.length > 0)
        process.exit(1);
}

if (import.meta.main) {
    main().catch((err: unknown) => {
        console.error(
            `afk-dispatch: ${(err as Error)?.message ?? String(err)}`
        );
        process.exit(1);
    });
}
