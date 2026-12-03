#!/usr/bin/env bun
// `bun run queue:plan` — print the next batch of the queue as JSON (`/next-ticket`
// consumes it with `--cap 1`).
//
// This wrapper holds NO decisions. It fetches, calls `planBatch`, and prints.
// Everything the loop used to derive from prose lives in `lib/queue-plan.ts`,
// where it is pure and tested; keeping the wrapper decision-free is what makes
// that true (a rule quietly re-implemented here would be untested again).
//
// Usage:
//   bun run queue:plan                 # default batch cap
//   bun run queue:plan --cap 2
//   bun run queue:plan --limit 100     # how deep to read the queue
//   bun run queue:plan --pretty
//   bun run queue:plan --inferred '{"2104":["convex/cards/sets/ice/**"]}'
//   bun run queue:plan --lineage 2180   # only PRD #2180's open children
//
// It REFUSES to plan while the release-health `RED` marker is up (ADR 0136
// §6): it prints the way out (`bun run health:fix`) and exits non-zero,
// which is what stops a driver rather than letting a pass pick for itself.
// Claims are labels (ADR 0156): no session cap is counted here.
//
// The `--inferred` map is the fallback for issues predating the `Target files:`
// convention: run once, read which candidates came back with an unknown blast
// radius, infer their file sets, re-run with the map. The planner refuses to
// guess; supplying the guess is the orchestrator's job, and doing it explicitly
// keeps the plan reproducible.
//
// The `gh` round-trips are the only I/O: one list call, then one body fetch per
// candidate the planner actually considers (plus one per dependency it has to
// resolve). Selection cost scales with the batch, not the queue.

import {
    mkdirSync,
    readdirSync,
    readFileSync,
    renameSync,
    statSync,
    unlinkSync,
    writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { gh, ghTokenScopes, issueBlockedBy } from "./lib/gh";
import {
    PASS_WORKFLOW,
    WORKFLOW_RUN_FIELDS,
    livePassIssues,
    parseWorkflowRuns,
} from "./lib/afk-dispatch";
import { repairDispatchables } from "./lib/repair-dispatchables";
import {
    fetchBoardPriority as fetchBoardPriorityShared,
    NO_PRIORITY_WARNING,
    VALID_PRIORITIES,
} from "./lib/board-priority";
import {
    repairItems,
    orphanPlanParts,
    resumeItems,
    parkedPrItems,
    buildPlanRecord,
    lineageRefusal,
    redRefusal,
    parseAreaModels,
    planBatch,
    planFilename,
    inFlightSet,
    ownerWaitPrsOf,
    parseStalledPrHours,
    stalledPrLine,
    stalledPrsOf,
    unqueuedDocsPrLine,
    unqueuedDocsPrs,
    type OpenPrFact,
    isStaleClaim,
    type BoardPriority,
    type HealthMarker,
    type IssueDetail,
    type PlanConfig,
    type QueueIssue,
    type QueuePort,
} from "./lib/queue-plan";
import { CONFIG_PATH, ORIGIN_BASE } from "./lib/branches";
import { primaryCheckout } from "./lib/primary-checkout";
import { infraNotice, type InfraRecord } from "./lib/health-verdict";
import {
    lineageBlocks,
    readVerdictLineage,
    verdictStore,
    type VerdictStore,
} from "./lib/health-verdict-store";
import { claimClassifications, fetchOpenPrRows } from "./lib/claim-verdict";
import { orphanWorktrees } from "./lib/orphan-worktree";
import { FAILED_LABEL } from "./lib/land-labels";
import { cappedRepairPrs, cappedUiReceiptPrs } from "./lib/repair-cap";

// Computed from a
// FILE's own directory, not from `import.meta.dir`, which is bun-only and
// would throw when this module is imported under vitest for its pure
// functions.
const REPO_ROOT = resolve(__dirname, "..");

export const DEFAULTS = {
    cap: 4,
    // Deep enough to see the WHOLE queue, not a window of it.
    //
    // The loop's original query used `--limit 60`, and `gh issue list` returns
    // NEWEST first — so with 176 open `ready-for-agent` issues it saw #2077 to
    // #2190 and nothing else: 126 issues, back to #1215, were invisible to
    // every pass. The lineage sort was ordering a window that had already
    // excluded everything old, which is precisely the starvation the lineage
    // sort exists to prevent (issue #2188, measured 2026-08-04).
    //
    // Raising it is free NOW and was not before: the list is consumed inside
    // this process and only the plan crosses into the model's context. At the
    // old shape the same change would have cost ~27k tokens of context per
    // pass. Silent truncation of a `gh` query is a recurring class here — the
    // default `--limit` is 30, and the previous instance of this bug also
    // under-counted a queue.
    // The FIRST page only: `readWholeQueue` grows it until a page comes back
    // short, so the queue outgrowing this number costs a second read, never
    // its oldest issues (issue #4752).
    limit: 300,
    staleClaimHours: 24,
    // The tier for every issue carrying no `model:*` label — which, since
    // `model:sonnet` was retired as pure noise, is the VAST MAJORITY of the
    // queue rather than a residue. The tracker keeps only the escalation
    // labels (`model:opus`, `model:fable`), so "unlabelled" now means "default
    // tier", not "nobody triaged it".
    //
    // Consequence, and the reason this is spelled out: changing this value
    // silently re-routes the whole unlabelled queue. It is a fleet-wide cost
    // and quality change, not a default tweak — if you change it, review what
    // it re-routes rather than assuming the labelled issues are the affected
    // ones.
    defaultImplModel: "sonnet",
};

/** Past this the read refuses instead of growing again: a queue this deep is
 *  a broken query, not a backlog. */
export const QUEUE_READ_CEILING = 5000;

/**
 * The WHOLE `ready-for-agent` queue, never a window of it (issue #4752).
 *
 * `gh issue list` returns newest first and stops at `--limit`, so a queue that
 * outgrew the limit lost its OLDEST issues silently — issue #2188's starvation,
 * returned by growth (402 queued against a limit of 300). A page that comes
 * back FULL is therefore never trusted as the whole queue: the limit doubles
 * and the read repeats until a page comes back short, and at the ceiling the
 * read throws, naming the limit, rather than plan on a truncated queue.
 */
export function readWholeQueue<T>(
    list: (limit: number) => T[],
    firstLimit: number,
    ceiling: number = QUEUE_READ_CEILING
): T[] {
    for (let limit = Math.max(1, firstLimit); ; limit *= 2) {
        const page = list(limit);
        if (page.length < limit) return page;
        if (limit >= ceiling)
            throw new Error(
                `the ready-for-agent read came back full at --limit ${limit} (${page.length} issues) — refusing to plan on a window of the queue`
            );
    }
}

function arg(name: string, fallback: number): number {
    const i = process.argv.indexOf(`--${name}`);
    if (i === -1) return fallback;
    const value = Number(process.argv[i + 1]);
    if (!Number.isFinite(value)) {
        console.error(`✗ --${name} needs a number`);
        process.exit(2);
    }
    return value;
}

/** Issues with an open PR — the liveness signal that keeps a long-running claim
 *  from being swept. Derived from the head branch name, because that branch is
 *  the loop's atomic ownership claim (`feat/issue-N` / `fix/issue-N`). */
export function issuesWithOpenPr(): number[] {
    const prs = JSON.parse(
        gh([
            "pr",
            "list",
            "--state",
            "open",
            "--json",
            "headRefName",
            "--limit",
            "100",
        ])
    ) as { headRefName: string }[];
    return prs
        .map((pr) => /^(?:feat|fix)\/issue-(\d+)$/.exec(pr.headRefName)?.[1])
        .filter((n): n is string => n !== undefined)
        .map(Number);
}

/**
 * Head commit date of each open PR (issue #8258), by PR number. A separate
 * GraphQL read of `commits(last: 1)`: `gh pr list --json commits` expands every
 * commit's authors and exceeds GitHub's node limit at 100 PRs, which would
 * empty `openPrFiles` altogether. Total: a failed read is an empty map, so
 * no PR reads as stalled (fail closed).
 */
function openPrHeadDates(): Map<number, string> {
    const out = new Map<number, string>();
    try {
        const doc = JSON.parse(
            gh([
                "api",
                "graphql",
                "-f",
                "query=query($o:String!,$n:String!){repository(owner:$o,name:$n){pullRequests(states:OPEN,first:100){nodes{number commits(last:1){nodes{commit{committedDate}}}}}}}",
                "-F",
                "o={owner}",
                "-F",
                "n={repo}",
            ])
        ) as {
            data: {
                repository: {
                    pullRequests: {
                        nodes: {
                            number: number;
                            commits: {
                                nodes: { commit: { committedDate: string } }[];
                            };
                        }[];
                    };
                };
            };
        };
        for (const pr of doc.data.repository.pullRequests.nodes) {
            const d = pr.commits.nodes[0]?.commit.committedDate;
            if (d) out.set(pr.number, d);
        }
    } catch (err) {
        console.error(
            `queue:plan: could not read PR head dates (${(err as Error).message.split("\n")[0]}) — no PR reads as stalled`
        );
    }
    return out;
}

/**
 * The runs-based evidence the stalled-PR rule reads (issue #10716), the SAME
 * the dispatcher hands `pick`: issues an `afk-pass` run is working, and the
 * `land-failed` PRs a repair is still owed. `null` when a read fails.
 */
function readStallEvidence(
    config: PlanConfig
): { livePasses: Set<number>; repairOwed: Set<number> } | null {
    try {
        const passRuns = parseWorkflowRuns(
            gh([
                "run",
                "list",
                "--workflow",
                PASS_WORKFLOW,
                "--limit",
                "200",
                "--json",
                WORKFLOW_RUN_FIELDS,
            ])
        );
        const unreadable = new Set<number>();
        const owed = repairDispatchables(
            "{owner}/{repo}",
            passRuns,
            config,
            false,
            unreadable
        );
        return {
            livePasses: livePassIssues(passRuns),
            repairOwed: new Set([...owed.map((r) => r.pr), ...unreadable]),
        };
    } catch {
        return null;
    }
}

/** Each open issue PR's number and changed files (issue #6195) — the real
 *  blast radius of an in-flight issue. Total: unreadable = nothing known, and
 *  the in-flight set then falls back to the declared `Target files`. Shared
 *  with the AFK dispatcher, so both pick through one rule. */
export function openPrFiles(): {
    byIssue: Record<number, number>;
    files: Record<number, string[]>;
    facts: OpenPrFact[];
} {
    const facts: OpenPrFact[] = [];
    const heads = openPrHeadDates();
    const byIssue: Record<number, number> = {};
    const files: Record<number, string[]> = {};
    try {
        const rows = JSON.parse(
            gh([
                "pr",
                "list",
                "--state",
                "open",
                "--json",
                "number,headRefName,files,labels",
                "--limit",
                "100",
            ])
        ) as {
            number: number;
            headRefName: string;
            files: { path: string }[];
            labels?: { name: string }[];
        }[];
        for (const r of rows) {
            const n = /^(?:feat|fix)\/issue-(\d+)$/.exec(r.headRefName)?.[1];
            if (n === undefined) continue;
            byIssue[Number(n)] = r.number;
            files[r.number] = r.files.map((f) => f.path);
            facts.push({
                number: r.number,
                issue: Number(n),
                labels: (r.labels ?? []).map((l) => l.name),
                files: files[r.number],
                headCommittedAt: heads.get(r.number) ?? null,
            });
        }
    } catch (err) {
        console.error(
            `queue:plan: could not read open PR files (${(err as Error).message.split("\n")[0]}) — in-flight files fall back to \`Target files\``
        );
    }
    return { byIssue, files, facts };
}

/** When the issue's last comment (the hand-back) was posted, ms epoch. */
function handBackTime(issue: number): number | null {
    try {
        const c = JSON.parse(
            gh(["issue", "view", String(issue), "--json", "comments"])
        ) as { comments: { createdAt: string }[] };
        const last = c.comments.at(-1);
        return last ? Date.parse(last.createdAt) : null;
    } catch {
        return null;
    }
}

/** Open PRs labelled `land-failed` (issue #5469) — the
 *  `repair` list's source. A failed read is an empty list: a repair pick
 *  missed this time is picked next time, and the batch is still sound. */
function landFailedPrs(): { number: number; headRefName: string }[] {
    try {
        return JSON.parse(
            gh([
                "pr",
                "list",
                "--state",
                "open",
                "--label",
                FAILED_LABEL,
                "--json",
                "number,headRefName",
                "--limit",
                "100",
            ])
        ) as { number: number; headRefName: string }[];
    } catch (err) {
        console.error(
            `queue:plan: could not read \`${FAILED_LABEL}\` PRs (${(err as Error).message.split("\n")[0]}) — no repair picks this time`
        );
        return [];
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Board priority — the maintainer's live override.
//
// The `Priority` single-select on the GitHub Project board is the one input
// whose criteria change week to week, so it cannot live on the issues: baking a
// priority into 265 issues means every change of mind is 265 edits. It is read
// here, at pick time, and applied as the planner's zeroth sort key.
//
// Reading it is ONE call for the whole board, which is why `QueuePort.priority`
// is a map rather than a lookup — a per-issue call would invent the round-trip
// the two-stage design exists to avoid.
//
// It is also a GraphQL call over a 400+-item board, and `gh` has a SEPARATE,
// much tighter GraphQL budget than REST (issue #2520: GraphQL sat at 29/5000
// remaining while REST sat at 4994/5000). With several sessions draining the
// queue in parallel, that budget is gone within the hour — so the read is
// CACHED to a shared file (§ below) and, on a rate-limit failure with a usable
// cached snapshot, the plan degrades to it rather than stopping. Only when
// there is no usable snapshot at all does the hard stop remain correct: a
// batch silently ordered on stale DEFAULTS (not a stale snapshot — the
// absence of the maintainer's override entirely) looks completely normal and
// nothing goes red.
// ─────────────────────────────────────────────────────────────────────────────

const PROJECT_OWNER = process.env.TOLARIA_PROJECT_OWNER ?? "fil-donadoni";
const PROJECT_NUMBER = process.env.TOLARIA_PROJECT_NUMBER ?? "2";
const PROJECT_REPO = process.env.TOLARIA_PROJECT_REPO ?? "fil-donadoni/tolaria";

function die(message: string): never {
    console.error(`✗ ${message}`);
    process.exit(2);
}

/** The GitHub CLI's own wording for an exhausted GraphQL budget
 *  (`GraphQL: API rate limit exceeded for user ID …`). Matched loosely on
 *  purpose — the id and phrasing around it are not contractual, "rate limit"
 *  is. */
export function isRateLimitError(message: string): boolean {
    return /rate limit/i.test(message);
}

/** A cached snapshot is fresh enough to REUSE (skip the fetch, make no
 *  GraphQL call at all) only inside the TTL. This is the ONLY thing the TTL
 *  governs — see `resolveBoardPriority`: a snapshot past it is still usable
 *  as a rate-limit fallback, just not as a silent stand-in for a live read. */
export function isCacheFresh(
    now: string,
    fetchedAt: string,
    ttlMs: number
): boolean {
    const age = Date.parse(now) - Date.parse(fetchedAt);
    return Number.isFinite(age) && age >= 0 && age <= ttlMs;
}

/** Human-readable snapshot age for the degraded-read announcement
 *  (`… snapshot from 3m ago`). Minutes below an hour, `${h}h${m}m` above. */
export function formatSnapshotAge(now: string, fetchedAt: string): string {
    const ms = Math.max(0, Date.parse(now) - Date.parse(fetchedAt));
    if (ms < 60000) return "<1m";
    const minutes = Math.round(ms / 60000);
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    const rem = minutes % 60;
    return rem === 0 ? `${hours}h` : `${hours}h${rem}m`;
}

/** Derived from the shared reader's own wording so the two cannot drift: this
 *  script handles `--no-priority` before the reader is ever called (the
 *  documented escape hatch must touch neither the cache nor the network), but
 *  an operator must see the same sentence either way. */
export const NO_PRIORITY_MESSAGE = `⚠ ${NO_PRIORITY_WARNING}`;

export function rateLimitFallbackMessage(ageLabel: string): string {
    return `⚠ board unread (GraphQL rate limit); using the priority snapshot from ${ageLabel} ago`;
}

export interface BoardPrioritySnapshot {
    fetchedAt: string;
    priority: Record<number, BoardPriority>;
}

export interface BoardPriorityDeps {
    /** ISO timestamp — injected so cache-age decisions are deterministic. */
    now: string;
    ttlMs: number;
    readCache: () => BoardPrioritySnapshot | undefined;
    /** May throw (EACCES, ENOSPC, a concurrent writer) — `resolveBoardPriority`
     *  treats that as best-effort and never lets it turn a successful live
     *  read into a failure. */
    writeCache: (snapshot: BoardPrioritySnapshot) => void;
    /** Throws on any read failure (rate limit or otherwise) — the caller
     *  classifies what to do about it. */
    fetchLive: () => Record<number, BoardPriority>;
}

export type BoardPriorityResult =
    | { priority: Record<number, BoardPriority>; source: "cache-fresh" }
    | { priority: Record<number, BoardPriority>; source: "live" }
    | {
          priority: Record<number, BoardPriority>;
          source: "cache-stale-fallback";
          ageLabel: string;
      };

/**
 * The three-outcome contract (issue #2520): fresh cache (reuse, no live call),
 * stale-but-present cache used ONLY after a live read fails (announced with
 * its age), and — when the live read fails with nothing cached at all — the
 * failure propagates so the caller can hard-stop exactly as before.
 *
 * A non-rate-limit failure (auth, CLI shape drift) is NEVER papered over by a
 * cache, however fresh: only a rate-limit-shaped error degrades.
 *
 * The cache WRITE is deliberately outside the try/catch that classifies
 * `fetchLive` failures: a write failure (EACCES, ENOSPC, a concurrent writer
 * on the shared cache file) is not rate-limit shaped, so it used to rethrow
 * and turn a live read that had ALREADY SUCCEEDED — priorities in hand — into
 * a hard stop caused entirely by the caching layer meant to prevent hard
 * stops. It is now best-effort: a failed write only costs the next pass's
 * cache-fresh skip, never this one's result.
 */
export function resolveBoardPriority(
    deps: BoardPriorityDeps
): BoardPriorityResult {
    const cached = deps.readCache();

    if (cached && isCacheFresh(deps.now, cached.fetchedAt, deps.ttlMs)) {
        return { priority: cached.priority, source: "cache-fresh" };
    }

    let priority: Record<number, BoardPriority>;
    try {
        priority = deps.fetchLive();
    } catch (err) {
        if (cached && isRateLimitError((err as Error).message)) {
            return {
                priority: cached.priority,
                source: "cache-stale-fallback",
                ageLabel: formatSnapshotAge(deps.now, cached.fetchedAt),
            };
        }
        throw err;
    }

    try {
        deps.writeCache({ fetchedAt: deps.now, priority });
    } catch {
        // Best-effort — see the function comment above. The live read already
        // succeeded; a write failure must not be reported to the caller.
    }
    return { priority, source: "live" };
}

/** Adds the `--no-priority` escape (unchanged behaviour: announces itself,
 *  makes no cache/live call at all) around `resolveBoardPriority`, and turns
 *  its result into the one message the caller prints, if any. Pure aside from
 *  the injected `deps` — the whole decision is testable with fakes. */
export function boardPriorityForArgv(
    argv: string[],
    deps: BoardPriorityDeps
): { priority: Record<number, BoardPriority>; message?: string } {
    if (argv.includes("--no-priority")) {
        return { priority: {}, message: NO_PRIORITY_MESSAGE };
    }
    const result = resolveBoardPriority(deps);
    if (result.source === "cache-stale-fallback") {
        return {
            priority: result.priority,
            message: rateLimitFallbackMessage(result.ageLabel),
        };
    }
    return { priority: result.priority };
}

const BOARD_PRIORITY_CACHE_REL = join(
    ".claude",
    "telemetry",
    "board-priority.json"
);
// A few minutes: short enough that a maintainer's board edit is visible to
// the next pass or two, long enough that five sessions draining the queue in
// the same window pay for one board read instead of five.
const BOARD_PRIORITY_CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Exported for direct testing — the validation here is load-bearing: an
 * unparseable `fetchedAt` would still qualify as a usable fallback and print
 * "snapshot from NaNhNaNm ago", and a cached priority outside
 * `VALID_PRIORITIES` would reach `PRIORITY_RANK` as `undefined` and make the
 * sort comparator return `NaN` — neither defect the live path allows (the
 * shared reader reports both, and this script's `onError` turns that into a
 * `die()`).
 */
export function readBoardPriorityCache(
    cachePath: string
): BoardPrioritySnapshot | undefined {
    try {
        const raw = readFileSync(cachePath, "utf8");
        const parsed = JSON.parse(raw) as Partial<BoardPrioritySnapshot>;
        if (
            typeof parsed.fetchedAt !== "string" ||
            typeof parsed.priority !== "object" ||
            parsed.priority === null ||
            Number.isNaN(Date.parse(parsed.fetchedAt))
        ) {
            return undefined;
        }
        const priority = parsed.priority as Record<string, unknown>;
        for (const value of Object.values(priority)) {
            if (
                typeof value !== "string" ||
                !VALID_PRIORITIES.includes(value as BoardPriority)
            ) {
                return undefined;
            }
        }
        return {
            fetchedAt: parsed.fetchedAt,
            priority: priority as Record<number, BoardPriority>,
        };
    } catch {
        // Missing file, corrupt JSON, wrong shape — all read the same as "no
        // usable snapshot" to the caller, which is exactly the distinction
        // the hard-stop path needs to keep making correctly.
        return undefined;
    }
}

/** Exported for direct testing. Several loops share this cache file
 *  concurrently; a bare `writeFileSync` (open O_TRUNC then write) lets a
 *  concurrent reader observe a truncated/zero-filled snapshot mid-write.
 *  Write to a sibling temp file and `renameSync` over the target — rename is
 *  atomic on the same filesystem, so a reader always sees either the old
 *  snapshot or the fully-written new one, never a partial one. */
export function writeBoardPriorityCache(
    cachePath: string,
    snapshot: BoardPrioritySnapshot
): void {
    mkdirSync(dirname(cachePath), { recursive: true });
    const tmpPath = `${cachePath}.tmp.${process.pid}`;
    writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2) + "\n");
    renameSync(tmpPath, cachePath);
}

/** Every degraded read the SHARED reader reports (`lib/board-priority.ts`)
 *  arrives here as a throw rather than a `die()`, because this caller has one
 *  more decision to make first: a rate-limit-shaped failure may degrade to a
 *  cached snapshot (issue #2520), and only what survives that classification
 *  becomes a hard stop. The reader's own `onError` messages already carry the
 *  operator guidance, so they are re-emitted verbatim. */
class BoardReadError extends Error {}

/**
 * Read the board's `Priority` column over the network, through the reader
 * shared with every board reader (#2519). Throws verbatim on any failure — `gh`
 * itself failing (including a rate limit), a CLI shape change, a truncated
 * list, an unranked `Priority` value — because the caller
 * (`resolveBoardPriority`) is what decides whether that is recoverable.
 *
 * `read` is a test seam only — the real reader is the default.
 */
export function liveFetchBoardPriority(
    read: typeof fetchBoardPriorityShared = fetchBoardPriorityShared
): Record<number, BoardPriority> {
    return read({
        owner: PROJECT_OWNER,
        projectNumber: PROJECT_NUMBER,
        repo: PROJECT_REPO,
        // `--no-priority` never reaches here: `boardPriorityForArgv` returns
        // before the cache or the network is touched, so `skip` would be dead
        // weight — and routing the escape hatch through a throwing `onError`
        // is exactly the shape PR #2545's review found deletes it.
        onError: (message) => {
            throw new BoardReadError(message);
        },
    });
}

/**
 * FAIL-LOUD on every degraded read with no usable fallback. Producing a plan
 * without the priorities is strictly worse than producing no plan: the batch
 * looks completely normal, the loop implements four issues in the wrong
 * order, and nothing anywhere is red. A stopped loop is a five-second fix; a
 * silently mis-ordered one is invisible. `--no-priority` is the explicit
 * escape, and it announces itself.
 */
function fetchBoardPriority(): Record<number, BoardPriority> {
    const cachePath = join(REPO_ROOT, BOARD_PRIORITY_CACHE_REL);
    try {
        const { priority, message } = boardPriorityForArgv(process.argv, {
            now: new Date().toISOString(),
            ttlMs: BOARD_PRIORITY_CACHE_TTL_MS,
            readCache: () => readBoardPriorityCache(cachePath),
            writeCache: (snapshot) =>
                writeBoardPriorityCache(cachePath, snapshot),
            fetchLive: liveFetchBoardPriority,
        });
        if (message) console.error(message);
        return priority;
    } catch (err) {
        // A `BoardReadError` is the shared reader's own operator-facing
        // message (access, truncation, an unranked value) — it already says
        // what to do, so re-emit it verbatim rather than burying it under a
        // wrapper that names only the access case. Anything else reaching
        // here is unexpected (a malformed `gh` payload, say), and the wrapper
        // is what gives it context.
        if (err instanceof BoardReadError) die(err.message);
        die(
            `cannot read project ${PROJECT_OWNER}/${PROJECT_NUMBER}: ${(err as Error).message}\n` +
                `  The board carries the Priority field the queue sorts on, so this plan would be\n` +
                `  silently mis-ordered. Fix the access — \`gh auth refresh -s read:project\` — or\n` +
                `  re-run with --no-priority to plan on the default order deliberately.`
        );
    }
}

/**
 * `--lineage <N>` — scope the plan to ONE umbrella's open children (issue
 * #2327).
 *
 * Parsing only. Whether `N` may be planned is `lineageRefusal`'s decision,
 * in the pure module with the other two refusals: a wrapper that decided it
 * here would be a rule with no test, which is exactly what this file is not
 * for.
 */
function lineageArg(): number | null {
    const i = process.argv.indexOf("--lineage");
    if (i === -1) return null;
    const value = Number(process.argv[i + 1]);
    if (!Number.isInteger(value) || value <= 0) {
        console.error("✗ --lineage needs an issue number");
        process.exit(2);
    }
    return value;
}

function inferredTargetFiles(): Record<number, string[]> | undefined {
    const i = process.argv.indexOf("--inferred");
    if (i === -1) return undefined;
    const raw = process.argv[i + 1];
    if (!raw) {
        console.error("✗ --inferred needs a JSON object, or a path to one");
        process.exit(2);
    }
    const text = raw.trim().startsWith("{") ? raw : readFileSync(raw, "utf8");
    try {
        return JSON.parse(text) as Record<number, string[]>;
    } catch (err) {
        console.error(
            `✗ --inferred is not valid JSON: ${(err as Error).message}`
        );
        process.exit(2);
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Plan artefact (issue #2518) — durable record of what THIS run produced, so
// a later audit can tell "planned batch" from "hand-picked claim". Written to
// `.claude/telemetry/plans/`, gitignored wholesale under `.claude/telemetry/`
// and pruned like the sibling `pass-markers` directory (deny-guard.sh §5).
//
// Keyed by `CLAUDE_CODE_SESSION_ID`, the id the session's telemetry carries.
// Falling back to empty string when the env var is absent (a manual,
// non-Claude-Code invocation) is deliberate — `planFilename` turns that into
// `"unknown"` rather than a guessed id that would falsely join to some other
// session.
// ─────────────────────────────────────────────────────────────────────────────

const PLANS_RETENTION_DAYS = 7;

function pruneOldPlans(dir: string): void {
    const cutoff = Date.now() - PLANS_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    let entries: string[];
    try {
        entries = readdirSync(dir);
    } catch {
        return;
    }
    for (const name of entries) {
        const full = join(dir, name);
        try {
            if (statSync(full).mtimeMs < cutoff) {
                unlinkSync(full);
            }
        } catch {
            // best-effort — a prune failure must never fail the plan itself
        }
    }
}

/**
 * Write the durable plan artefact. Best-effort and never fatal: the plan
 * this process prints to stdout is the contract every caller relies on, and
 * a telemetry write failing must not take that down with it.
 *
 * `now` is passed in rather than read here so the artefact carries the SAME
 * timestamp the plan was computed with (`PlanConfig.now`), which its
 * filename sorts by.
 */
function writePlanArtefact(
    plan: ReturnType<typeof planBatch>,
    now: string,
    lineage: number | null
): void {
    try {
        const dir = join(process.cwd(), ".claude/telemetry/plans");
        mkdirSync(dir, { recursive: true });
        pruneOldPlans(dir);
        const session = process.env.CLAUDE_CODE_SESSION_ID ?? "";
        const noPriority = process.argv.includes("--no-priority");
        const record = buildPlanRecord(plan, session, now, noPriority, lineage);
        const file = join(dir, planFilename(session, now));
        writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
    } catch (err) {
        console.error(
            `⚠ could not write plan artefact: ${(err as Error).message}`
        );
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Admission (ADR 0136 §6-7, issue #3775) — the two reads behind `admitPick`.
//
// Both records are written by OTHER processes (a shell hook, a health run in
// its own worktree), so both reads are total: an unreadable, missing or torn
// record reads as "nothing to refuse on" rather than throwing. The decisions
// themselves are pure and live in `lib/queue-plan.ts`; what is here is the
// I/O and the two root resolutions, which differ on purpose.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The release-health verdict, read through the verdict store (issue #5462) —
 * the `RED` marker under the PRIMARY checkout on the file backend, the
 * base branch's `health` commit statuses on the github one, so a RED found on
 * the other machine refuses here too. `null` means "no RED stands", which is
 * the only thing the decision needs; the verdict only supplies the sha and
 * the failed step the MESSAGE names, so a torn record still refuses, just
 * with less to say. An AMBER lineage (a proved repair landed) is not RED.
 *
 * Total: a store that cannot be read refuses nothing — a GitHub 502 must not
 * stop every pick — and says so on stderr.
 *
 * Exported for direct testing; `store` is injectable for the same reason.
 */
export function readHealthMarker(
    root: string,
    store: () => VerdictStore = () => verdictStore(root)
): HealthMarker | null {
    const lineage = readVerdictLineage(store);
    if (lineage.error)
        console.error(
            `queue:plan: the health verdict store could not be read (${lineage.error}) — no RED refuses this pick`
        );
    if (!lineageBlocks(lineage.kind)) return null;
    const v = lineage.verdict;
    return { sha: v?.sha, failedStep: v?.step, log: v?.log };
}

/**
 * The last health run's INFRA record (issue #4943), or null when the newest
 * verdict is anything else. Not a refusal — an infra tip is unproven, not
 * red — only the reason the planner prints, so a session (or the AFK loop)
 * that sees a stale verdict knows the machine, not the tree, is what to fix.
 * Total like `readHealthMarker`: a torn record reads as null.
 *
 * Exported for direct testing.
 */
export function readHealthInfra(
    root: string,
    store: () => VerdictStore = () => verdictStore(root)
): InfraRecord | null {
    try {
        const v = store().latest();
        if (v?.status !== "infra") return null;
        return { sha: v.sha, failedStep: v.step, reason: v.reason };
    } catch {
        return null;
    }
}

/** The whole open `ready-for-agent` queue, Stage-1 fields (`readWholeQueue`).
 *  Exported for the AFK dispatcher (issue #5649): one read, two callers. */
export function readReadyQueue(limit: number = DEFAULTS.limit): QueueIssue[] {
    return readWholeQueue(
        (page) =>
            JSON.parse(
                gh([
                    "issue",
                    "list",
                    "--label",
                    "ready-for-agent",
                    "--state",
                    "open",
                    "--json",
                    "number,title,labels,parent,assignees,updatedAt",
                    "--limit",
                    String(page),
                ])
            ) as QueueIssue[],
        limit
    );
}

/** A `gh issue view` state as the planner's open/closed blocker state (issue
 *  #8257). `gh issue view` also answers for a pull request, whose state is
 *  `OPEN`, `CLOSED` (unmerged) or `MERGED`: a merged PR is done, never an open
 *  blocker. Fail closed: any other value reads as `OPEN`, so a surprise from
 *  `gh` defers an issue instead of admitting it. */
export function blockerState(state: string): "OPEN" | "CLOSED" {
    return state === "CLOSED" || state === "MERGED" ? "CLOSED" : "OPEN";
}

/** The planner's live `QueuePort` over `gh` — cached detail and blocked-by
 *  reads, the open-PR set, the board priority. Exported for the AFK
 *  dispatcher (issue #5649), so both pick through the same door. */
export function liveQueuePort(): QueuePort {
    const detailCache = new Map<number, IssueDetail>();

    const blockedByCache = new Map<number, number[]>();

    return {
        issuesWithOpenPr: issuesWithOpenPr(),
        priority: fetchBoardPriority(),
        // The native dependency graph, one issue at a time (issue #3794).
        // Cached like `issueDetail` for the same reason: a candidate deferred
        // on one pass of the planner must not pay the round-trip twice.
        tokenScopes: ghTokenScopes,
        nativeBlockedBy(number: number): number[] {
            const cached = blockedByCache.get(number);
            if (cached) return cached;
            const edges = issueBlockedBy(number);
            blockedByCache.set(number, edges);
            return edges;
        },
        issueDetail(number: number): IssueDetail {
            const cached = detailCache.get(number);
            if (cached) return cached;
            const raw = JSON.parse(
                gh([
                    "issue",
                    "view",
                    String(number),
                    "--json",
                    // `stateReason` is the orphan refusal's one input (issue
                    // #4105) and the ONE field the cheap Stage-1 list cannot
                    // carry: the list's `parent` object has the parent's
                    // number, title and `state`, but never why it closed.
                    "state,stateReason,labels,body",
                ])
            ) as {
                state: string;
                stateReason: string | null;
                labels: { name: string }[];
                body: string;
            };
            const detail: IssueDetail = {
                state: blockerState(raw.state),
                stateReason:
                    raw.stateReason === "NOT_PLANNED" ||
                    raw.stateReason === "COMPLETED" ||
                    raw.stateReason === "REOPENED"
                        ? raw.stateReason
                        : null,
                labels: raw.labels.map((l) => l.name),
                body: raw.body ?? "",
            };
            detailCache.set(number, detail);
            return detail;
        },
    };
}

function main(): void {
    // RED first, and before the first `gh` round-trip: it needs neither the
    // queue nor the network, and a session on a broken base should not pay a
    // queue read plus a detail fetch per candidate to be told it may not pick.
    const health = redRefusal(readHealthMarker(primaryCheckout()));
    if (!health.admitted) die(health.message);
    const infra = readHealthInfra(primaryCheckout());
    if (infra) console.error(`queue:plan: ${infraNotice(infra)}`);

    // Parsed before the first round-trip too: a malformed `--lineage` is a
    // typo, and paying a queue read and a board read to be told so is two
    // `gh` budgets spent on nothing.
    const lineage = lineageArg();

    const limit = arg("limit", DEFAULTS.limit);

    const issues = readReadyQueue(limit);
    const port = liveQueuePort();

    // The lineage restriction is decided BEFORE the plan, and it is fatal:
    // a `--lineage` whose target is wrong must never degrade into a plan over
    // the whole queue, which is the hand-assembly this flag replaces. The
    // umbrella's own detail goes through the same cached port as every
    // candidate's, so the check costs at most one extra round-trip.
    if (lineage != null) {
        const scoped = issues
            .filter((issue) => issue.parent?.number === lineage)
            .map((issue) => issue.number);
        const admitted = lineageRefusal(
            lineage,
            port.issueDetail(lineage),
            scoped
        );
        if (!admitted.admitted) die(admitted.message);
    }

    const config: PlanConfig = {
        batchCap: arg("cap", DEFAULTS.cap),
        staleClaimHours: arg("stale-hours", DEFAULTS.staleClaimHours),
        defaultImplModel: DEFAULTS.defaultImplModel,
        // Area routing (issue #7654): unlabelled Bot/engine issues → opus.
        areaModels: parseAreaModels(
            JSON.parse(readFileSync(CONFIG_PATH, "utf8"))
        ),
        stalledPrHours: parseStalledPrHours(
            JSON.parse(readFileSync(CONFIG_PATH, "utf8"))
        ),
        now: new Date().toISOString(),
        inferredTargetFiles: inferredTargetFiles(),
        // Opt-in, and only the AFK driver passes it (#3088): an interactive
        // session is the human an HITL flag is asking for, so it keeps seeing
        // that work. See `PlanConfig.excludeHitl`.
        excludeHitl: process.argv.includes("--exclude-hitl"),
        lineage: lineage ?? undefined,
    };

    // Orphaned issue worktrees (issue #5531): an unclaimed issue whose local
    // worktree holds unpushed commits is resumed (proven ownerless) or held,
    // never picked fresh. Read BEFORE the plan so it stays out of `batch`.
    const orphans = orphanWorktrees(
        new Set(
            issues
                .filter((i) => !i.labels.some((l) => l.name === "in-progress"))
                .map((i) => i.number)
        ),
        { baseRef: ORIGIN_BASE }
    );
    const orphanParts = orphanPlanParts(orphans);

    // In-flight set (issue #6195): live claims and open PRs occupy their
    // files. A stale claim occupies nothing.
    const prs = openPrFiles();
    const occupying = new Set<number>(Object.keys(prs.byIssue).map(Number));
    for (const i of issues)
        if (
            i.labels.some((l) => l.name === "in-progress") &&
            !isStaleClaim(
                i,
                port.issuesWithOpenPr,
                config.now,
                config.staleClaimHours
            )
        )
            occupying.add(i.number);
    // Stalled PRs (issue #8258): occupy nothing, reported in the plan. The
    // live passes are the claims counted above (claimed and not stale).
    const claimedLive = new Set(
        issues
            .filter(
                (i) =>
                    i.labels.some((l) => l.name === "in-progress") &&
                    !isStaleClaim(
                        i,
                        port.issuesWithOpenPr,
                        config.now,
                        config.staleClaimHours
                    )
            )
            .map((i) => i.number)
    );
    // The dispatcher's own evidence (issue #10716): the `afk-pass` runs are
    // the liveness authority and `repairDispatchables` the "repair still
    // owed" one. Unreadable → the old rule (a live claim is a live pass, every
    // `land-failed` PR keeps occupying): fail closed, never a stall.
    const stallEvidence = readStallEvidence(config);
    const liveIssues = stallEvidence?.livePasses ?? claimedLive;
    config.stalledPrs = stalledPrsOf(
        prs.facts,
        liveIssues,
        config.now,
        config.stalledPrHours,
        stallEvidence?.repairOwed
    );
    config.inFlight = inFlightSet(
        [...occupying].map((n) => ({ issue: n, pr: prs.byIssue[n] ?? null })),
        prs.files,
        (n) => port.issueDetail(n).body,
        config.inferredTargetFiles,
        new Set(config.stalledPrs.map((p) => p.pr)),
        ownerWaitPrsOf(prs.facts)
    );

    const plan = planBatch(
        issues.filter((i) => !orphanParts.excluded.has(i.number)),
        config,
        port
    );
    plan.skipped.push(...orphanParts.skipped);

    // The planner's own classification (`activeClaims`, `staleClaims`),
    // never the raw labels, asked of the liveness classifier: a dead pass's
    // claim — `stranded` (pushed work) or `recoverable` (a local branch) — is
    // handed to the next pass as `resume`. STALE claims are classified too:
    // a dead pass's committed work past the 24-hour rule is still work.
    const claimed = new Set([...plan.activeClaims, ...plan.staleClaims]);
    const classified = claimClassifications(
        issues
            .filter((i) => claimed.has(i.number))
            .map((i) => ({
                number: i.number,
                title: i.title,
                updatedAt: i.updatedAt,
            })),
        ORIGIN_BASE
    );

    // Repair picks FIRST (issue #5469): a PR the queue labelled
    // `land-failed`. Its claim reads `stranded` too, so it is dropped from
    // `resume` — one issue, one list. One whose claim reads `live` is a
    // repair already under way (a pass re-claimed it): not offered again.
    const working = new Set(
        classified.filter((c) => c.verdict.state === "live").map((c) => c.issue)
    );
    const failedPrs = landFailedPrs();
    plan.repair = repairItems(
        failedPrs,
        (n) => {
            try {
                const d = port.issueDetail(n);
                return { labels: d.labels, body: d.body };
            } catch {
                return null;
            }
        },
        config,
        working,
        // Past the repair cap (issue #6649): the dispatcher escalates, the
        // planner only stops offering the PR.
        new Set([
            ...cappedRepairPrs("{owner}/{repo}", failedPrs).keys(),
            ...cappedUiReceiptPrs().keys(),
        ])
    );
    const repaired = new Set(plan.repair.map((r) => r.number));
    plan.resume = resumeItems(
        [...classified, ...orphanParts.classified],
        issues,
        config,
        (n) => port.issueDetail(n).body,
        port.priority
    ).filter((r) => !repaired.has(r.number));

    // Parked PRs (issue #7646): open, no queue label, issue not claimed. One
    // extra `gh pr list` plus a detail read per candidate; a comment read only
    // per owner-parked issue. A failed read parks nothing this time.
    try {
        const taken = new Set([
            ...repaired,
            ...plan.resume.map((r) => r.number),
        ]);
        const openRows = fetchOpenPrRows((_cmd, args) => gh(args));
        // Unqueued docs PRs (issue #11700): same rows, one body read per
        // candidate only.
        plan.unqueued = unqueuedDocsPrs(openRows, config.now, (n) => {
            try {
                return gh([
                    "pr",
                    "view",
                    String(n),
                    "--json",
                    "body",
                    "--jq",
                    ".body",
                ]);
            } catch {
                return null;
            }
        });
        const parked = parkedPrItems(
            openRows,
            (n) => {
                try {
                    const d = port.issueDetail(n);
                    return {
                        labels: d.labels,
                        body: d.body,
                        open: d.state === "OPEN",
                    };
                } catch {
                    return null;
                }
            },
            handBackTime,
            config,
            taken
        );
        plan.resume.push(...parked.resume);
        plan.ownerParked = parked.ownerParked;
    } catch (err) {
        console.error(
            `queue:plan: could not read parked PRs (${(err as Error).message.split("\n")[0]})`
        );
    }

    writePlanArtefact(plan, config.now, lineage);

    // A warning, never a failure (issue #8258).
    for (const s of plan.stalledPrs ?? [])
        console.error(`queue:plan: ${stalledPrLine(s)}`);
    for (const u of plan.unqueued ?? [])
        console.error(`queue:plan: ${unqueuedDocsPrLine(u)}`);

    process.stdout.write(
        JSON.stringify(plan, null, process.argv.includes("--pretty") ? 2 : 0) +
            "\n"
    );
}

if (import.meta.main) {
    main();
}
