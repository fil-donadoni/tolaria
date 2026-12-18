#!/usr/bin/env bun
/**
 * `bun run gaps:sync` — the ONE filer of every computed Gap (ADR 0137, PRD
 * issue #3820, issues #3829, #3974 and #3869). Six kinds, one allowlist
 * (`data/grammar-gaps.json`), one stable-key scheme per kind, idempotent,
 * ranked per Target:
 *
 *   grammar    a missing Grammar Rule — the derived Op census `ops` rows
 *   mechanic   a quarantine class the engine owes a mechanic
 *   scenario   a card-dependent smoke-skip class (ADR 0105 § 7.1)
 *   bot        a Bot Gap key a ranked card carries (issue #4061)
 *   hand-tail  a ranked Target card whose residual gaps ALL sit below the floor
 *   migration  graduates, clustered by the rule that unlocked them
 *
 * Each issue's number is written back — into its `ops` row for `grammar`, into
 * a `claims` row for every other kind. A second run against unchanged inputs
 * writes nothing; see `lib/gap-issues.ts`'s header for the idempotency
 * contract, the scope and the umbrella, and `lib/gap-kinds.ts`'s for the two
 * measures and the rank.
 *
 * It CLOSES the claim issues whose work is done (issue #4516) — so no claim
 * waits on a human to close it: a `hand-tail` claim its card's marker settles
 * or whose card now compiles `ready`, and a `grammar` / `mechanic` /
 * `scenario` / `bot` claim whose key this run no longer computes
 * ({@link planClaimClosures}). Nothing else is ever closed, and the claim row
 * stays.
 *
 * It parents three kinds by BAND (issue #4056): `grammar` under the Grammar
 * Rules umbrellas, `mechanic` under the Ops umbrellas, `bot` under the Bot
 * Gaps umbrellas, one per band — the band being `backlog:triage`'s cards
 * source over the cards the gap reaches (`lib/gap-issues.ts` § Parent). An
 * open issue whose band is recomputed is MOVED; residue is listed and keeps
 * its parent.
 *
 * It also wires the ONE dependency a gap can have that is not computed from the
 * corpus: an engine issue declares, in a `## Unlocks` section of its own body,
 * the gap keys it unblocks, and this writes both halves of that edge — the
 * native `blocked by` relationship the board draws, and the `## Blocked by`
 * body section `queue:plan` defers a pick on (issue #4052,
 * `lib/gap-issues.ts` § `## Unlocks`). A declared key matching no filed gap is
 * reported as residue, never dropped.
 *
 * An open `area:cards` issue naming only cards no registered Target requires
 * is never touched: it is labelled `ready-for-human` with one templated
 * comment, the two exits the owner chose (add a Target row, or `wontfix`).
 *
 * `--dry-run` prints the plan and performs no write of any kind.
 *
 * `--band` is REFUSED (exit 2): the origin band of issue #4158 — the band of
 * the work that triggered the run, overriding a gap's computed Target band —
 * is retired by issue #5871. A gap's parent is its computed Target umbrella,
 * whatever the triggering PR's band (`lib/gap-issues.ts` § No ORIGIN band).
 *
 * The `housekeeping` cron runs this post-merge from the PRIMARY checkout —
 * like this command run by hand. It commits + pushes the allowlist update
 * straight to the base branch when it wrote one: the write is a single
 * `issue` field per row, at the same trust tier ADR 0137 already grants the
 * issue creation itself ("a deliberate exception to the loop drains the
 * queue, never fills it… these issues come from a computed gate… never a
 * subagent's judgement"). **A write-back that does not reach the base branch
 * fails the run** (exit 1, after every other pass has run): the issues exist
 * and the allowlist does not say so, and a silent pass here was how issue
 * #5871's duplicates were filed four times. The next run RECLAIMS them by
 * title (`lib/gap-issues.ts` § Reclaim) — so the failure is loud, and the
 * retry is idempotent.
 *
 * ── Why a direct push, not a PR ───────────────────────────────────────────
 *
 * This is the one place in the repo a script commits a TRACKED file straight
 * to the base branch outside `land`'s gated merge. A gitignored ledger (like
 * `.claude/telemetry/board-priority.json`) was rejected: `check-gaps.ts`
 * quotes `row.issue` as "the open issue that closes the gap", so a session
 * picking up an Op gap reads THAT field, and a private cache the committed
 * file never saw would drift from what the allowlist claims. The write is
 * narrow: one `issue` integer per row, never the shrink-only `ops[]`
 * membership `check-gaps.ts` guards — a bad value can only point a reader at
 * the wrong issue, which the next run re-checks against the tracker.
 *
 * The tracker talks to GitHub through `lib/gh.ts`, which strips
 * `GITHUB_TOKEN` so it authenticates as the developer, never as the app's
 * bug-report PAT (same rule `queue:plan` follows). It reads a KIND's filed
 * issues in ONE list call keyed on the kind's title prefix, not one `gh issue
 * view` per row — this runs on every landing.
 */

import { loadBladeMustCovered } from "./lib/blade-must-covered";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join, resolve } from "node:path";
import { ALLOWLIST_PATH, type Allowlist, parseAllowlist } from "./check-gaps";
import { BASE_BRANCH, ORIGIN_BASE } from "./lib/branches";
import { commitOnScratchIndex } from "./lib/commit-tree";
import { catalogueMatchOf, handTailTargetFiles } from "./lib/gap-target-files";
import {
    gh,
    issueBlockedBy,
    setIssueParent,
    subIssueCount as sharedSubIssueCount,
} from "./lib/gh";
import {
    cardBandIndex,
    gapCardBand,
    openCardIssueIndex,
} from "./lib/backlog-triage";
import {
    applyUpdatedCuts,
    applyUpdatedIssues,
    bandUmbrellaOf,
    buildGrammarGapFilings,
    CLUSTER_CUT_TITLE_PREFIX,
    GAP_TITLE_PREFIX,
    OP_KEY_PREFIX,
    PARTITIONED_KINDS,
    partitionCardIndex,
    PRD_ISSUE,
    RETIRED_UMBRELLAS,
    planUnlockEdges,
    closeAbsorbedSingles,
    clusterIssues,
    isAdoptedFiling,
    issuesOfPr,
    issuesWorkedByPrs,
    matchCluster,
    syncAdoptedBlocks,
    syncClusterCutTickets,
    closedStillListedLines,
    NO_FILE_BOT_FLAG,
    setFileColour,
    syncGaps,
    syncUnlockEdges,
    withPartitionBands,
    withUnlockBlockers,
    planLiveUnfiledMoves,
    strongestLiveUmbrella,
    type LiveUnfiledClaim,
    type ClusterIssueState,
    type GapFiling,
    type GapTracker,
    type TrackedIssue,
    type TrackedIssueSummary,
    type UnlockSource,
} from "./lib/gap-issues";
import {
    buildGraduates,
    cardModules,
    compilerGapCards,
    handTailMarkerIssues,
    handWrittenOracleIds,
    opUserOracleIds,
} from "./lib/coverage-context";
import {
    buildBotGapFilings,
    mustCoveredBotCards,
    pruneCoveredReached,
    buildFragmentGapFilings,
    buildHandTailFilings,
    buildMigrationFilings,
    buildQuarantineFilings,
    computedGapKeys,
    orphanCardActions,
    prioritySlices,
    enforcedCardIds,
    rankedTargetIds,
    type ComputedGapKeys,
    floorlessCardIds,
    rankedCardIds,
    registeredCardIds,
    type KindInputs,
} from "./lib/gap-kinds";
import { LOCKFILE_PATH } from "./check-gaps";
import {
    keptPrsLine,
    type OrphanPrCandidate,
    orphanPrComment,
    planOrphanPrs,
} from "./lib/orphan-prs";
import { botHash, FINDINGS_PATH, parseFindings } from "./lib/oracle-bot-reach";
import {
    mergeAllBotVerdicts,
    type BotFindingVerdict,
} from "./lib/bot-findings-merge";
import { parseLockfile } from "./lib/oracle-lockfile";
import {
    claimId,
    gapIndex,
    parseClaimRows,
    parseClusterRows,
    parseCutRows,
    readTargetRegistry,
    resolveContext,
    resolveTarget,
    splitClaimId,
    type CardMatch,
    type GapKind,
} from "./lib/targets";

/** Whether a failed `gh issue view` said the issue does not exist. */
export function isIssueNotFound(err: unknown): boolean {
    const e = err as { stderr?: unknown; message?: unknown };
    const text = `${String(e?.stderr ?? "")}\n${String(e?.message ?? "")}`;
    return /Could not resolve to an issue/i.test(text);
}

/** One issue as `gh issue list/view --json …,parent` returns it. */
interface GhIssueRow {
    readonly number: number;
    readonly state: string;
    readonly body: string;
    readonly title?: string;
    readonly parent?: { readonly number?: number } | null;
}

function trackedIssue(row: Omit<GhIssueRow, "number">): TrackedIssue {
    return {
        state: row.state === "CLOSED" ? "CLOSED" : "OPEN",
        body: row.body,
        ...(row.title === undefined ? {} : { title: row.title }),
        parent: row.parent?.number ?? null,
    };
}

/** The `gh`-backed `GapTracker` — the one place this module touches the
 *  network. */
export class GhGapTracker implements GapTracker {
    private cache: Map<number, TrackedIssue> | null = null;

    /** The title prefixes to prefetch by — one list call each, set by the
     *  kinds this run actually files. */
    private readonly prefixes: readonly string[];

    constructor(prefixes: readonly string[]) {
        this.prefixes = prefixes;
    }

    /** One list per prefix; search results are capped here (GitHub's search
     *  stops at 1000), and a page this full is read as TRUNCATED, not as the
     *  whole set. */
    private static readonly PREFETCH_LIMIT = 1000;

    /** True once any prefix returned a full page: `findOpenByTitle` then
     *  asks the tracker directly instead of trusting the cache (issue
     *  #5871) — a duplicate that fell off the page would be filed again. */
    private truncated = false;

    /** Every issue of every filed kind, open and closed, in one call per kind.
     *  A number the lists miss falls back to a single `view`. */
    private prefetch(): Map<number, TrackedIssue> {
        if (this.cache !== null) return this.cache;
        const rows: GhIssueRow[] = [];
        for (const prefix of this.prefixes) {
            const page = this.listByTitle(prefix);
            if (page.length >= GhGapTracker.PREFETCH_LIMIT) {
                this.truncated = true;
                console.error(
                    `gaps:sync: the "${prefix}" prefetch returned ${page.length} issue(s), the whole page — title look-ups go to the tracker for this run; paginate the prefetch`
                );
            }
            rows.push(...page);
        }
        this.cache = new Map(rows.map((r) => [r.number, trackedIssue(r)]));
        return this.cache;
    }

    private listByTitle(prefix: string): GhIssueRow[] {
        const out = gh([
            "issue",
            "list",
            "--search",
            `in:title "${prefix}"`,
            "--state",
            "all",
            "--limit",
            String(GhGapTracker.PREFETCH_LIMIT),
            "--json",
            "number,state,title,body,parent",
        ]);
        return JSON.parse(out) as GhIssueRow[];
    }

    getIssue(number: number): TrackedIssue | null {
        const hit = this.prefetch().get(number);
        if (hit !== undefined) return hit;
        try {
            const out = gh([
                "issue",
                "view",
                String(number),
                "--json",
                "state,title,body,parent",
            ]);
            return trackedIssue(JSON.parse(out) as Omit<GhIssueRow, "number">);
        } catch (err) {
            // Only "no such issue" means gone. Anything else — network, rate
            // limit, auth — rethrows: read as null it would file a duplicate
            // and orphan the real issue.
            if (isIssueNotFound(err)) return null;
            throw err;
        }
    }

    createIssue(input: {
        title: string;
        body: string;
        labels: readonly string[];
        parent: number;
    }): number {
        const args = [
            "issue",
            "create",
            "--title",
            input.title,
            "--body",
            input.body,
        ];
        for (const label of input.labels) args.push("--label", label);
        const url = gh(args).trim();
        const m = /\/issues\/(\d+)\s*$/.exec(url);
        if (m === null) {
            throw new Error(
                `gh issue create: could not read an issue number back from ${JSON.stringify(url)}`
            );
        }
        const number = Number(m[1]);
        this.setParent(number, input.parent);
        return number;
    }

    updateBody(number: number, body: string): void {
        gh(["issue", "edit", String(number), "--body", body]);
    }

    findSetUmbrella(setCode: string): number | null {
        const out = gh([
            "issue",
            "list",
            "--state",
            "open",
            "--label",
            "prd",
            "--search",
            `"[${setCode}]" in:title`,
            "--json",
            "number,title",
        ]);
        const rows = JSON.parse(out) as { number: number; title: string }[];
        const re = new RegExp(`^\\[${setCode}\\]`, "i");
        return rows.find((r) => re.test(r.title))?.number ?? null;
    }

    listOpen(label: string): readonly TrackedIssueSummary[] {
        const out = gh([
            "issue",
            "list",
            "--state",
            "open",
            "--label",
            label,
            "--limit",
            "500",
            "--json",
            "number,title,labels",
        ]);
        const rows = JSON.parse(out) as {
            number: number;
            title: string;
            labels: { name: string }[];
        }[];
        return rows.map((row) => ({
            number: row.number,
            title: row.title,
            labels: row.labels.map((l) => l.name),
        }));
    }

    /** From the prefetch (issue #5871): every kind this run files is listed
     *  by its title prefix before any write, so a gap this script already
     *  filed — and the allowlist forgot — is found without a call. Oldest
     *  first: the duplicates are the newer ones. */
    findOpenByTitle(title: string): readonly number[] {
        const cache = this.prefetch();
        const found: number[] = [];
        for (const [number, issue] of cache)
            if (issue.state === "OPEN" && issue.title === title)
                found.push(number);
        if (this.truncated) {
            // The cache may have missed it: one exact-title search. Search
            // tokenizes, so the exact match is re-checked here.
            const rows = JSON.parse(
                gh([
                    "issue",
                    "list",
                    "--search",
                    `in:title ${JSON.stringify(title)}`,
                    "--state",
                    "open",
                    "--limit",
                    "50",
                    "--json",
                    "number,title",
                ])
            ) as { number: number; title: string }[];
            for (const row of rows)
                if (row.title === title && !found.includes(row.number))
                    found.push(row.number);
        }
        return found.sort((a, b) => a - b);
    }

    addLabel(number: number, label: string): void {
        gh(["issue", "edit", String(number), "--add-label", label]);
    }

    private openPrIssues: ReadonlySet<number> | null = null;

    /** One list call per run, read on first need (`issuesWorkedByPrs`). */
    private openPrs(): ReadonlySet<number> {
        if (this.openPrIssues !== null) return this.openPrIssues;
        const limit = 500;
        this.openPrIssues = issuesWorkedByPrs(
            JSON.parse(
                gh([
                    "pr",
                    "list",
                    "--state",
                    "open",
                    "--limit",
                    String(limit),
                    "--json",
                    "headRefName,body",
                ])
            ) as { headRefName: string; body: string }[],
            limit
        );
        return this.openPrIssues;
    }

    clusterState(number: number): ClusterIssueState | null {
        let row: { state: string; body: string; labels: { name: string }[] };
        try {
            row = JSON.parse(
                gh([
                    "issue",
                    "view",
                    String(number),
                    "--json",
                    "state,body,labels",
                ])
            ) as typeof row;
        } catch (err) {
            if (isIssueNotFound(err)) return null;
            throw err;
        }
        return {
            open: row.state !== "CLOSED",
            inProgress: row.labels.some((l) => l.name === "in-progress"),
            openPr: this.openPrs().has(number),
            body: row.body,
        };
    }

    comment(number: number, body: string): void {
        gh(["issue", "comment", String(number), "--body", body]);
    }

    close(number: number, comment: string): void {
        gh(["issue", "close", String(number), "--comment", comment]);
    }

    private openPrRows: (OrphanPrCandidate & { body: string })[] | null = null;

    /** One list call per run, read on first need. A full page throws: a
     *  truncated list would read a live PR as absent (fail-open). */
    openPrsOf(issue: number): readonly OrphanPrCandidate[] {
        const limit = 500;
        if (this.openPrRows === null) {
            this.openPrRows = JSON.parse(
                gh([
                    "pr",
                    "list",
                    "--state",
                    "open",
                    "--limit",
                    String(limit),
                    "--json",
                    "number,headRefName,body,labels,author,isCrossRepository",
                ])
            ) as (OrphanPrCandidate & { body: string })[];
            if (this.openPrRows.length >= limit)
                throw new Error(
                    `gaps:sync: ${this.openPrRows.length} open PRs fill the page of ${limit} — cannot tell which belong to a closed gap`
                );
        }
        return this.openPrRows.filter((pr) => issuesOfPr(pr).includes(issue));
    }

    closePr(number: number, comment: string): void {
        gh(["pr", "close", String(number), "--comment", comment]);
    }

    /** One GraphQL call for every number — the close list re-reads the same
     *  already-closed issues on every landing. A failed batch (a deleted
     *  number errors the whole query) falls back to one `view` each. */
    readIssues(numbers: readonly number[]): Map<number, ClosableIssue | null> {
        const out = new Map<number, ClosableIssue | null>();
        if (numbers.length === 0) return out;
        const fields = numbers
            .map((n) => `i${n}: issue(number: ${n}) { state title }`)
            .join(" ");
        const asIssue = (row: {
            state: string;
            title: string;
        }): ClosableIssue => ({
            state: row.state === "CLOSED" ? "CLOSED" : "OPEN",
            title: row.title,
        });
        try {
            const data = JSON.parse(
                gh([
                    "api",
                    "graphql",
                    "-F",
                    "owner={owner}",
                    "-F",
                    "name={repo}",
                    "-f",
                    `query=query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields} } }`,
                ])
            ) as {
                data: {
                    repository: Record<
                        string,
                        { state: string; title: string } | null
                    >;
                };
            };
            for (const n of numbers) {
                const row = data.data.repository[`i${n}`];
                out.set(n, row == null ? null : asIssue(row));
            }
            return out;
        } catch {
            for (const n of numbers) {
                try {
                    out.set(
                        n,
                        asIssue(
                            JSON.parse(
                                gh([
                                    "issue",
                                    "view",
                                    String(n),
                                    "--json",
                                    "state,title",
                                ])
                            ) as { state: string; title: string }
                        )
                    );
                } catch (err) {
                    if (!isIssueNotFound(err)) throw err;
                    out.set(n, null);
                }
            }
            return out;
        }
    }

    /** One search call, not one read per open issue: the `## Unlocks` section
     *  is rare and the queue is hundreds of issues deep. Search tokenizes, so
     *  this over-fetches (any body saying "unlocks") and `parseUnlocks`
     *  decides — the other direction, a missed declaration, would silently
     *  drop an edge. */
    listUnlockSources(): readonly UnlockSource[] {
        const limit = 1000;
        const out = gh([
            "issue",
            "list",
            "--search",
            '"## Unlocks" in:body',
            "--state",
            "open",
            "--limit",
            String(limit),
            "--json",
            "number,body",
        ]);
        const rows = JSON.parse(out) as UnlockSource[];
        // FAIL CLOSED on a full page, like `subIssueCount`. This list is the
        // sole authority on what unlocks what, and the `## Blocked by` section
        // is composed INTO each gap body — so a TRUNCATED answer is not "fewer
        // edges", it is `syncGaps` stripping the section from every gap whose
        // declaration fell off the page while the native edge stays, leaving
        // the two halves out of parity and a body edit owed on every run.
        if (rows.length >= limit) {
            throw new Error(
                `gaps:sync: the \`## Unlocks\` search returned ${rows.length} issue(s), which is the whole page — raise the limit or paginate; a truncated list would strip the section from the gaps it missed`
            );
        }
        return rows;
    }

    /** Paginated (`issueBlockedBy`): this is both the idempotency check and
     *  `addBlockedBy`'s only proof that the write took, and `gh api` pages at
     *  30 — past that a freshly written edge falls off page one and the write
     *  reads as failed. Shared with the queue lint's parity rule since issue
     *  #3794; one reader, so the pagination rule cannot be re-learned. */
    blockedBy(issue: number): readonly number[] {
        return issueBlockedBy(issue);
    }

    /**
     * `gh issue edit --add-blocked-by` exits non-zero with `failed to update 1
     * issue` when SOME of the listed edges already exist, and the REST layer
     * answers `Target issue has already been taken` — so the exit code says
     * nothing in either direction and the read-back is the only check
     * (`/to-tickets`' own rule).
     *
     * A native edge cannot target a PR (`Could not resolve to an Issue`); every
     * blocker here comes from `gh issue list`, which never returns one.
     */
    addBlockedBy(issue: number, blocker: number): void {
        try {
            gh([
                "issue",
                "edit",
                String(issue),
                "--add-blocked-by",
                String(blocker),
            ]);
        } catch {
            // Read-back below is the real check either way.
        }
        if (!this.blockedBy(issue).includes(blocker)) {
            throw new Error(
                `gaps:sync: could not wire issue #${issue} blocked by issue #${blocker}`
            );
        }
    }

    subIssueCount(parent: number): number {
        // Fail closed: a missing field read as 0 would let the cap check pass.
        try {
            return sharedSubIssueCount(parent);
        } catch (err) {
            throw new Error(`gaps:sync: ${(err as Error).message}`);
        }
    }

    setParent(child: number, parent: number): void {
        if (!setIssueParent(child, parent)) {
            console.error(
                `gaps:sync: could not confirm issue #${child}'s parent is #${parent} after 3 attempts`
            );
        }
    }
}

/**
 * Every OPEN issue's number and body, for the `## Cards` adoption index (issue
 * #4515). FAILS CLOSED on a full page: a truncated list is not "fewer
 * adoptions", it is a duplicate filed for a card whose issue fell off the page.
 */
export function listOpenIssueBodies(): { number: number; body: string }[] {
    const limit = 2000;
    const rows = JSON.parse(
        gh([
            "issue",
            "list",
            "--state",
            "open",
            "--limit",
            String(limit),
            "--json",
            "number,body",
        ])
    ) as { number: number; body: string }[];
    if (rows.length >= limit) {
        throw new Error(
            `gaps:sync: the open-issue list returned ${rows.length} issue(s), which is the whole page — raise the limit or paginate; a truncated list would file a duplicate for a card whose issue it missed`
        );
    }
    return rows;
}

/** The subject of the one commit this script pushes straight to the base
 *  branch — `land` tells it from a foreign push by it (issue #5457). */
export const ALLOWLIST_COMMIT_SUBJECT =
    "gaps:sync — file per-gap issues, record them in the allowlist";

/** The deadline of the write-back's `git push` / `git fetch` (issue #5933):
 *  an ssh push that never answers must fail the write-back, never stall the
 *  run until the job timeout kills it. */
export const GIT_NET_TIMEOUT_MS = 120_000;

/** The allowlist as `gaps:sync` writes it: one canonical serialisation, so
 *  two runs over one tree write one file. */
export function renderAllowlist(allowlist: Allowlist): string {
    return `${JSON.stringify(allowlist, null, 4)}\n`;
}

/**
 * Land an allowlist update straight on `origin/<base>`, from the primary
 * checkout on that branch. `render` maps the allowlist text at a base commit
 * to the text to record there.
 *
 * **The checkout never runs ahead of the remote** (issue #5933). The commit
 * is built off a scratch index — never the checkout's index or working tree —
 * and pushed; only a push that landed moves the checkout, by fast-forward. A
 * run killed at any point (a missed deadline, the job's `timeout-minutes`, a
 * cancel) leaves the checkout exactly as it found it: no stranded commit for
 * the next run to build on, no dirty file for its fast-forward to refuse on.
 * That split — commit landed locally, push never ran — is what re-filed a
 * whole wave of Grammar Gaps on 2026-10-18 (issue #5871).
 *
 * A push that lost the race with a landing (~10 an hour) is rebuilt ONCE on
 * the fetched tip by re-running `render` on THAT tip's allowlist — the rows
 * are re-applied to whatever the landing wrote, never rebased as text, so a
 * landing that touched the allowlist itself merges instead of conflicting.
 *
 * Never throws, so the passes after it still run — but returns FALSE when the
 * update did not reach the remote, and `main` exits 1 on it (issue #5871):
 * the tracker then holds issues the base branch does not record, which
 * `housekeeping` must retry; the retry reclaims them by title.
 */
export function commitAndPushAllowlist(
    root: string,
    render: (base: string) => string,
    netTimeoutMs: number = GIT_NET_TIMEOUT_MS,
    /** The one file and commit subject this write-back owns; `land` tells the
     *  commit from a foreign push by both (`VERIFY_MERGED_TIP`). Default: the
     *  allowlist. `oracle:prune-regressions` reuses the machinery (issue #6061). */
    target: { path: string; subject: string } = {
        path: ALLOWLIST_PATH,
        subject: ALLOWLIST_COMMIT_SUBJECT,
    }
): boolean {
    const git = (
        args: string[],
        opts: { input?: string; env?: NodeJS.ProcessEnv; timeout?: number } = {}
    ) =>
        spawnSync("git", args, {
            cwd: root,
            encoding: "utf8",
            input: opts.input,
            env: opts.env,
            timeout: opts.timeout,
            killSignal: "SIGKILL",
            // The allowlist is ~140 KB and grows with every gap: past the
            // 1 MB default its `git show` would ENOBUFS (issue #6642).
            maxBuffer: 64 * 1024 * 1024,
        });
    const why = (r: ReturnType<typeof git>): string =>
        r.error !== undefined &&
        (r.error as { code?: string }).code === "ETIMEDOUT"
            ? `no answer within ${netTimeoutMs / 1000}s`
            : r.stderr.trim();
    /** The allowlist commit on `base`, or "unchanged" when `render` changes
     *  nothing there, or null (reported) when it cannot be built. */
    const build = (base: string): string | "unchanged" | null => {
        const shown = git(["show", `${base}:${target.path}`]);
        if (shown.status !== 0) {
            console.error(
                `gaps:sync: could not read ${target.path} at ${base}: ${why(shown)}`
            );
            return null;
        }
        let next: string;
        try {
            next = render(shown.stdout);
        } catch (err) {
            console.error(
                `gaps:sync: could not apply the update to ${target.path} at ${base}: ${err instanceof Error ? err.message : String(err)}`
            );
            return null;
        }
        if (next === shown.stdout) return "unchanged";
        const blob = git(["hash-object", "-w", "--stdin"], { input: next });
        if (blob.status !== 0) {
            console.error(
                `gaps:sync: could not build the allowlist commit on ${base}: ${why(blob)}`
            );
            return null;
        }
        // The scratch-index mechanics are shared with `derive:sync` (ADR
        // 0157, issue #6247): the checkout's index and tree are never touched.
        const built = commitOnScratchIndex(
            (args, opts) => git(args, opts),
            base,
            [{ path: target.path, blob: blob.stdout.trim() }],
            target.subject
        );
        if ("error" in built) {
            console.error(
                `gaps:sync: could not build the allowlist commit on ${base}: ${built.error}`
            );
            return null;
        }
        return built.sha;
    };
    // A compare-and-swap on the commit's parent (issue #6765): the push lands
    // only while the base tip IS that parent. A plain push accepted any
    // fast-forward, so a run on a feature branch rebased onto the base landed
    // the branch's own commits with the allowlist update, outside the queue.
    // Refused there, the update is re-applied on the fetched tip below.
    // `--no-verify` (issue #7150): generated state, never code — on a clone
    // whose `origin/HEAD` is the base, `.husky/pre-push` would run the full
    // gate inside the push deadline (`pushDerivedCommit`'s note).
    const push = (sha: string, parent: string) =>
        git(
            [
                "push",
                "-q",
                "--no-verify",
                `--force-with-lease=refs/heads/${BASE_BRANCH}:${parent}`,
                "origin",
                `${sha}:refs/heads/${BASE_BRANCH}`,
            ],
            { timeout: netTimeoutMs }
        );
    const resolve = (rev: string): string | null => {
        const r = git(["rev-parse", "--verify", "-q", `${rev}^{commit}`]);
        if (r.status !== 0 || r.stdout.trim() === "") {
            console.error(`gaps:sync: could not resolve ${rev}: ${why(r)}`);
            return null;
        }
        return r.stdout.trim();
    };

    const head = resolve("HEAD");
    if (head === null) return false;
    let sha = build(head);
    if (sha === null) return false;
    if (sha === "unchanged") return true;
    const first = push(sha, head);
    if (first.status !== 0) {
        console.error(
            `gaps:sync: could not push the allowlist update to ${BASE_BRANCH}: ${why(first)} — re-applying it on the fetched tip, once`
        );
        const fetched = git(["fetch", "-q", "origin", BASE_BRANCH], {
            timeout: netTimeoutMs,
        });
        if (fetched.status !== 0) {
            console.error(
                `gaps:sync: could not fetch ${BASE_BRANCH}: ${why(fetched)}`
            );
            return false;
        }
        const tip = resolve(ORIGIN_BASE);
        if (tip === null) return false;
        sha = build(tip);
        if (sha === null) return false;
        if (sha === "unchanged") return true;
        const again = push(sha, tip);
        if (again.status !== 0) {
            console.error(
                `gaps:sync: the allowlist update did not land on the second push either: ${why(again)}`
            );
            return false;
        }
    }
    // Landed: the checkout follows the remote, never the other way round. A
    // refused fast-forward loses nothing — the commit is on the base branch,
    // and housekeeping's next fast-forward brings the checkout up to it.
    const ff = git(["merge", "--ff-only", "-q", sha]);
    if (ff.status !== 0)
        console.error(
            `gaps:sync: the allowlist update landed on ${BASE_BRANCH}, but the checkout did not fast-forward to it: ${why(ff)}`
        );
    return true;
}

/** How many commits the checkout holds that `origin/<base>` does not — zero
 *  once every write-back of this run (or a later one in it) landed. */
export function commitsAhead(root: string): number {
    const out = spawnSync(
        "git",
        ["rev-list", "--count", `${ORIGIN_BASE}..HEAD`],
        { cwd: root, encoding: "utf8" }
    );
    return out.status === 0 ? Number(out.stdout.trim()) || 0 : -1;
}

/** The exit code a run whose allowlist write-back never reached the base
 *  branch ends with (issue #5871) — `housekeeping` keeps its batch in `retry`
 *  on any non-zero. */
export const WRITE_BACK_FAILED_EXIT = 1;

/**
 * Flags this script no longer takes, and REFUSES rather than ignores: a flag
 * read as nothing would silently do the opposite of what its caller meant.
 * `--band` (issue #4158's origin band) is retired by issue #5871 — a gap's
 * band is its Target's, never the triggering work's. Returns the message to
 * print before exiting 2, or null.
 */
export function retiredFlagError(argv: readonly string[]): string | null {
    const hit = argv.find((a) => a === "--band" || a.startsWith("--band="));
    if (hit === undefined) return null;
    return (
        `gaps:sync: \`${hit}\` is retired (issue #5871) — a gap files under its computed Target umbrella, ` +
        "never under the band of the work that triggered the run; drop the flag"
    );
}

/**
 * Card name → the set file a hand-written definition of it lives in (ADR
 * 0043's `<set>/<colour>.cards.ts`) — what a `hand-tail` Cluster Signature's
 * `{ set, colour }` is matched against (ADR 0146). The colour is its mana
 * cost's (`setFileColour`), read off the committed Full Catalogue. The set is
 * the card's first-print set when `data/card-index.json` knows it; else the
 * Full Catalogue's preferred printing, which for a reprinted card may be a
 * later set — the only printing an unwritten card has offline, and the SAME
 * attribute `/cluster-gaps` reads when it cuts, so a signature matches what
 * it was written against. Empty when the tree has no catalogue: a Hand Tail
 * gap then matches no card signature and is filed as a single, never
 * mis-adopted.
 */
export function readSetFileMatches(root: string): Map<string, CardMatch> {
    const dir = join(root, "data", "full-catalogue");
    const out = new Map<string, CardMatch>();
    if (!existsSync(dir)) return out;
    const file = readdirSync(dir).find(
        (f) => f.startsWith("full-catalogue-") && f.endsWith(".json.gz")
    );
    if (file === undefined) return out;
    const wire = JSON.parse(
        gunzipSync(readFileSync(join(dir, file))).toString("utf8")
    ) as { names: string[]; manaCosts: string[]; sets: string[] };
    const indexPath = join(root, "data", "card-index.json");
    const firstSet = new Map(
        existsSync(indexPath)
            ? (
                  JSON.parse(readFileSync(indexPath, "utf8")) as {
                      name: string;
                      firstSet?: string;
                  }[]
              )
                  .filter((e) => e.firstSet !== undefined)
                  .map((e) => [e.name, e.firstSet!] as const)
            : []
    );
    wire.names.forEach((name, i) => {
        const set = firstSet.get(name) ?? wire.sets[i];
        if (out.has(name) || set === undefined) return;
        out.set(name, {
            set,
            colour: setFileColour(wire.manaCosts[i] ?? ""),
        });
    });
    return out;
}

/**
 * Every filing of every kind, in the order they are reported — the ONE place
 * the six kinds of issue #3869 are assembled. `hand-tail` is gated by the
 * registry's `handTailFiling` flag and files only for `enforced` Targets'
 * cards (issue #4219); the other kinds file from day one.
 */
export function buildAllFilings(
    root: string,
    lock: ReturnType<typeof parseLockfile>,
    allowlist: ReturnType<typeof parseAllowlist>,
    registry: ReturnType<typeof readTargetRegistry>,
    ctx: ReturnType<typeof resolveContext>,
    /** The Bot Reach Findings report merged over the lockfile (issue #4406) —
     *  absent exactly when `data/bot-reach-findings.json` is missing. */
    botFindings?: ReadonlyMap<string, BotFindingVerdict>,
    /** Oracle id → the open issue naming the card in its `## Cards` section
     *  (issue #4515) — what a card-keyed claim adopts instead of filing. */
    openCardIssues?: ReadonlyMap<string, readonly number[]>,
    /** Card names a `must` blade entry covers (ADR 0143) — a `never-chosen`
     *  card in it files no Bot Gap. */
    mustCovered?: ReadonlySet<string>
): {
    filings: GapFiling[];
    handTailHeld: readonly GapFiling[];
    filed: ReadonlyMap<string, number>;
    settledHandTail: SettledHandTail;
    reachOf: (kind: GapKind, key: string) => ClaimReach;
} {
    const filed = new Map(
        parseClaimRows(allowlist, ALLOWLIST_PATH).map(
            (row) => [claimId(row.kind, row.key), row.issue] as const
        )
    );
    const slices = prioritySlices(registry, ctx);
    // priority ∪ enforced: `check:targets` reds an enforced Target's
    // below-floor card, so it needs a filer even with no priority.
    const ranked = rankedCardIds(registry, ctx, slices);
    const markerIssues = handTailMarkerIssues(root, ctx.byName);
    const setFiles = readSetFileMatches(root);
    const modules = cardModules(root);
    const inputs: KindInputs = {
        lock,
        slices,
        ranked,
        filed,
        floor: registry.handTailFloor,
        handTailFiling: registry.handTailFiling,
        enforced: enforcedCardIds(registry, ctx),
        floorless: floorlessCardIds(registry, ctx),
        handTail: new Set(markerIssues.keys()),
        handTailFiles: (name) =>
            handTailTargetFiles(
                catalogueMatchOf(modules, name),
                catalogueMatchOf(setFiles, name)
            ),
        botFindings,
        mustCovered,
        rankedTargets: rankedTargetIds(registry),
        openCardIssues,
        ...gapIndex(lock),
    };
    const handTail = buildHandTailFilings(inputs);
    // The band partition (issue #4056): the triage's own cards source, over
    // EVERY registered Target — the same index `backlog:triage` builds.
    const index = cardBandIndex(
        registry.targets.map((row) => ({
            id: row.id,
            ids: resolveTarget(row, ctx).cards.map((c) => c.oracleId),
        }))
    );
    const reached = partitionCardIndex(
        lock,
        opUserOracleIds(ctx.byName),
        inputs.gapKeys
    );
    // A grammar gap's hand-written cards are served and lend no band
    // (issue #8945): it falls to the lowest-ranked Target.
    const playable = handWrittenOracleIds();
    const strongest = (filing: GapFiling) =>
        gapCardBand(
            filing.kind,
            reached.get(claimId(filing.kind, filing.key)) ?? [],
            index,
            playable
        );
    // A `never-chosen` card a `must` Test Position covers carries no Bot Gap
    // (ADR 0143, issue #4825): it lends neither its name nor its band.
    const covered =
        mustCovered === undefined
            ? new Map<string, string>()
            : mustCoveredBotCards(lock.cards, botFindings, mustCovered);
    pruneCoveredReached(reached, covered);
    const nameOf = new Map(lock.cards.map((c) => [c.oracleId, c.name]));
    // Findings-only cards (hand-written, no lockfile row) reach their Bot Gap
    // and lend its band exactly like a lockfile card (issue #4180).
    const lockIds = new Set(lock.cards.map((c) => c.oracleId));
    for (const [oracleId, verdict] of botFindings ?? []) {
        if (lockIds.has(oracleId) || verdict.outcome === "played") continue;
        if (covered.has(oracleId)) continue;
        if (verdict.gap === undefined) continue;
        nameOf.set(oracleId, verdict.name ?? oracleId);
        const id = claimId("bot", verdict.gap);
        const set = reached.get(id) ?? new Set<string>();
        set.add(oracleId);
        reached.set(id, set);
    }
    const filings = withPartitionBands(
        [
            ...buildGrammarGapFilings(allowlist),
            ...buildFragmentGapFilings(inputs),
            ...buildQuarantineFilings(inputs, "mechanic"),
            ...buildQuarantineFilings(inputs, "scenario"),
            ...buildBotGapFilings(inputs),
            ...handTail.filings,
            ...buildMigrationFilings(inputs, buildGraduates(root, ctx)),
        ],
        (filing) => strongest(filing)?.target ?? null
    ).map((filing): GapFiling => {
        // What a Cluster Signature matches and a managed block lists
        // (ADR 0146): the cards the gap reaches, the band they lend, and —
        // for Hand Tail — the set file the card would be written in.
        const card =
            filing.kind === "hand-tail" ? setFiles.get(filing.key) : undefined;
        return {
            ...filing,
            cards: [...(reached.get(claimId(filing.kind, filing.key)) ?? [])]
                .map((id) => nameOf.get(id) ?? id)
                .sort(),
            band: strongest(filing)?.band ?? null,
            ...(card === undefined ? {} : { card }),
        };
    });
    return {
        filings,
        handTailHeld: handTail.held,
        filed,
        settledHandTail: settledHandTailOf(lock, markerIssues, inputs.gapKeys),
        // A claim no filing references (issue #13238): the cards its key
        // reaches and the Target lending it a band, for the stale report and
        // the re-parent plan.
        reachOf: (kind: GapKind, key: string): ClaimReach => {
            const cards = reached.get(claimId(kind, key)) ?? [];
            return {
                cards: [...cards].length,
                target:
                    gapCardBand(kind, cards, index, playable)?.target ?? null,
            };
        },
    };
}

/**
 * What the stale report needs to tell a SETTLED `hand-tail` claim from a gone
 * one (issue #4513) — both keyed by the card's lockfile name, the claim key.
 * Offline: the markers already parsed and the lockfile, no issue-state lookup.
 */
export interface SettledHandTail {
    /** Card → the issue its well-formed `hand-tail:` marker names. */
    readonly markerIssue: Map<string, number>;
    /** Cards still `unparsed` with at least one residual Grammar Gap. */
    readonly residual: Set<string>;
    /** Cards that compile `ready` — a Hand Tail claim's gap gone (issue
     *  #4516). Absent means none. */
    readonly ready?: Set<string>;
}

/**
 * {@link SettledHandTail} from the lockfile and the `hand-tail:` markers
 * (oracle id → issue), re-keyed by card name.
 */
export function settledHandTailOf(
    lock: Pick<ReturnType<typeof parseLockfile>, "cards">,
    markerIssues: ReadonlyMap<string, number>,
    gapKeys: KindInputs["gapKeys"]
): SettledHandTail {
    const settled = {
        markerIssue: new Map<string, number>(),
        residual: new Set<string>(),
        ready: new Set<string>(),
    };
    for (const row of lock.cards) {
        const issue = markerIssues.get(row.oracleId);
        if (issue !== undefined) settled.markerIssue.set(row.name, issue);
        if (row.state === "unparsed" && gapKeys(row).length > 0)
            settled.residual.add(row.name);
        if (row.state === "ready") settled.ready.add(row.name);
    }
    return settled;
}

/** What a claim key reaches this run (issue #13238). */
export interface ClaimReach {
    readonly cards: number;
    readonly target: string | null;
}

/** One row of the stale-claims report. */
export type StaleClaim =
    /** `live` (issue #13238): the key is still computed on this many cards
     *  but no filing carries it (its Target is not `enforced`, or the key sits
     *  below the floor) — the issue must stay open. Absent = gone. */
    | { kind: GapKind; key: string; issue: number; live?: number }
    /** A `hand-tail` claim whose card is hand-written under ANOTHER issue's
     *  marker: the claim's own issue may be an open orphan. */
    | { kind: "hand-tail"; key: string; issue: number; settledBy: number };

/**
 * A `claims` row no filing referenced this run: the gap it names is gone, but
 * rows are never pruned (`applyUpdatedIssues`), so its issue is open and no
 * longer updated by anything. Printed; the ones whose work is provably done
 * are closed by {@link planClaimClosures}, the rest stay a line in the log.
 *
 * A `hand-tail` row is not filed again once its card is hand-written under a
 * `hand-tail:` marker, yet its gap is still there (issue #4513): while the
 * card keeps a residual gap, a marker naming the claim's own issue is silent,
 * and one naming ANOTHER issue comes back with `settledBy` — the claim's
 * issue is a possible open orphan. A card with no residual gap left is stale
 * whatever its marker says.
 */
export function staleClaims(
    filed: ReadonlyMap<string, number>,
    filings: readonly GapFiling[],
    settled: SettledHandTail = { markerIssue: new Map(), residual: new Set() },
    liveGrammar?: {
        computed: ComputedGapKeys;
        reachOf: (kind: GapKind, key: string) => ClaimReach;
    }
): StaleClaim[] {
    const live = new Set(filings.map((f) => claimId(f.kind, f.key)));
    const out: StaleClaim[] = [];
    for (const [id, issue] of filed) {
        if (live.has(id)) continue;
        const { kind, key } = splitClaimId(id);
        if (kind === "grammar" && key.startsWith(OP_KEY_PREFIX)) continue; // `check:gaps` owns the ops rows.
        const marker = settled.markerIssue.get(key);
        if (
            kind === "hand-tail" &&
            marker !== undefined &&
            settled.residual.has(key)
        ) {
            if (marker !== issue)
                out.push({ kind, key, issue, settledBy: marker });
            continue;
        }
        if (
            kind === "grammar" &&
            liveGrammar !== undefined &&
            liveGrammar.computed.grammar.has(key)
        ) {
            out.push({
                kind,
                key,
                issue,
                live: liveGrammar.reachOf(kind, key).cards,
            });
            continue;
        }
        out.push({ kind, key, issue });
    }
    return out;
}

/** Why a claim's issue is closed — each names what the run measured. */
export type ClosureReason =
    /** A `hand-tail` claim whose card's `hand-tail:` marker names its issue. */
    | "settled"
    /** A `hand-tail` claim whose card now compiles `ready`. */
    | "ready"
    /** A `grammar` / `mechanic` / `scenario` / `bot` key this run no longer
     *  computes anywhere in the corpus. */
    | "gone";

/** One claim issue {@link planClaimClosures} closes. */
export interface ClaimClosure {
    readonly kind: GapKind;
    readonly key: string;
    readonly issue: number;
    readonly reason: ClosureReason;
}

/**
 * The claim issues whose work is done (issue #4516) — the pure half of the
 * close pass; `closeClaims` is the shell over it. Over every `claims` row no
 * filing referenced this run:
 *
 * - `hand-tail`: its card's marker names the claim's own issue (`settled`), or
 *   the card has no marker and compiles `ready` (`ready`). A marker naming
 *   ANOTHER issue is never closed: that row is the `settled` line of the stale
 *   report, a possible orphan a human reconciles (issue #4513).
 * - `grammar` / `mechanic` / `scenario`: its key is absent from `computed`.
 * - `bot`: the same, but ONLY while the Findings report agrees with the
 *   lockfile (`computed.bot !== null`); otherwise every stale `bot` row comes
 *   back in `botSkipped` — "gone" on the lockfile fallback may be spurious.
 * - `migration` and the `(op) ›` rows (`check:gaps` owns those): never.
 *
 * An issue is closed only when EVERY row naming it closes — a Grammar
 * Cluster with one member still live stays open — and never the PRD
 * placeholder a row points at before it is filed.
 */
export function planClaimClosures(
    filed: ReadonlyMap<string, number>,
    filings: readonly GapFiling[],
    settled: SettledHandTail,
    computed: ComputedGapKeys
): {
    close: ClaimClosure[];
    botSkipped: { kind: "bot"; key: string; issue: number }[];
} {
    const live = new Set(filings.map((f) => claimId(f.kind, f.key)));
    const candidates: ClaimClosure[] = [];
    const botSkipped: { kind: "bot"; key: string; issue: number }[] = [];
    for (const [id, issue] of filed) {
        if (live.has(id) || issue === PRD_ISSUE) continue;
        const { kind, key } = splitClaimId(id);
        const reason = closureReason(kind, key, issue, settled, computed);
        if (reason === "bot-unverified")
            botSkipped.push({ kind: "bot", key, issue });
        else if (reason !== null) candidates.push({ kind, key, issue, reason });
    }
    const rowsOf = new Map<number, number>();
    for (const issue of filed.values())
        rowsOf.set(issue, (rowsOf.get(issue) ?? 0) + 1);
    const closingOf = new Map<number, number>();
    for (const c of candidates)
        closingOf.set(c.issue, (closingOf.get(c.issue) ?? 0) + 1);
    return {
        close: candidates.filter(
            (c) => closingOf.get(c.issue) === rowsOf.get(c.issue)
        ),
        botSkipped,
    };
}

function closureReason(
    kind: GapKind,
    key: string,
    issue: number,
    settled: SettledHandTail,
    computed: ComputedGapKeys
): ClosureReason | "bot-unverified" | null {
    switch (kind) {
        case "hand-tail": {
            const marker = settled.markerIssue.get(key);
            if (marker !== undefined)
                return marker === issue ? "settled" : null;
            return settled.ready?.has(key) === true &&
                !settled.residual.has(key)
                ? "ready"
                : null;
        }
        case "grammar":
            if (key.startsWith(OP_KEY_PREFIX)) return null;
            return computed.grammar.has(key) ? null : "gone";
        case "mechanic":
        case "scenario":
            return computed[kind].has(key) ? null : "gone";
        case "bot":
            if (computed.bot === null) return "bot-unverified";
            return computed.bot.has(key) ? null : "gone";
        case "migration":
            return null;
    }
}

/** Why one closure closes, as the sentence its comment carries. */
function closureWhy(closure: ClaimClosure): string {
    switch (closure.reason) {
        case "settled":
            return `the card \`${closure.key}\` carries a \`hand-tail:\` marker naming this issue — it is hand-written, the claim is settled`;
        case "ready":
            return `the card \`${closure.key}\` now compiles \`ready\` — its Hand Tail gap is gone`;
        case "gone":
            return `the ${closure.kind} gap \`${closure.key}\` is no longer computed anywhere in the corpus`;
    }
}

/** The comment a close carries: every reason for the issue, and the tip it
 *  was measured at. */
export function closureComment(
    closures: readonly ClaimClosure[],
    tip: string,
    keptPrs: readonly number[] = []
): string {
    const kept = keptPrsLine(keptPrs);
    return [
        `Closed by \`gaps:sync\` at ${tip} (issue #4516):`,
        "",
        ...closures.map((c) => `- ${closureWhy(c)}.`),
        "",
        ...(kept === null ? [] : [kept, ""]),
        "The claim row in `data/grammar-gaps.json` stays; if the gap comes back, re-open this issue.",
    ].join("\n");
}

/** An issue as the close pass reads it: its state, and the title that says
 *  who filed it. */
export interface ClosableIssue {
    readonly state: "OPEN" | "CLOSED";
    readonly title: string;
}

/** What the close pass needs of the tracker — ONE batched read, and a close. */
export interface ClaimCloser {
    /** Every number asked → its issue, or `null` when it does not exist. */
    readIssues(numbers: readonly number[]): Map<number, ClosableIssue | null>;
    close(number: number, comment: string): void;
    /** The open PRs working an issue (issue #6920). */
    openPrsOf(issue: number): readonly OrphanPrCandidate[];
    closePr(number: number, comment: string): void;
}

/**
 * More OPEN issues than this in one pass refuses the whole pass: a truncated
 * or narrowed lockfile reads as every gap gone, and a closed claim is never
 * re-filed (`syncGaps`' `skip-closed`), so a mass close silently orphans live
 * work. A real landing closes a handful; a human re-runs past a refusal.
 */
export const CLOSE_CAP = 25;

/**
 * The thin shell over {@link planClaimClosures}: one `close` per open issue
 * (a Grammar Cluster's rows share one), carrying {@link closureComment}. An
 * already-closed issue — or one deleted — is a no-op, never an error.
 *
 * Only an issue `gaps:sync` FILED is closed: its title opens with the claim
 * kind's `GAP_TITLE_PREFIX`. A claim may record a human-written issue — one
 * adopted because its `## Cards` names the card (issue #4515), or a
 * hand-authored Grammar Cluster — whose scope is wider than the claim, so it
 * comes back `foreign` and stays open.
 */
export function closeClaims(
    closures: readonly ClaimClosure[],
    closer: ClaimCloser,
    tip: string,
    cap = CLOSE_CAP
): {
    issue: number;
    closures: ClaimClosure[];
    action: "closed" | "already-closed" | "missing" | "foreign" | "over-cap";
}[] {
    const byIssue = new Map<number, ClaimClosure[]>();
    for (const c of closures)
        byIssue.set(c.issue, [...(byIssue.get(c.issue) ?? []), c]);
    const tracked = closer.readIssues([...byIssue.keys()]);
    const decided = [...byIssue].map(([issue, rows]) => {
        const read = tracked.get(issue) ?? null;
        const action =
            read === null
                ? ("missing" as const)
                : read.state === "CLOSED"
                  ? ("already-closed" as const)
                  : rows.every((c) =>
                          read.title.startsWith(GAP_TITLE_PREFIX[c.kind])
                      )
                    ? ("closed" as const)
                    : ("foreign" as const);
        return { issue, closures: rows, action };
    });
    const closing = decided.filter((d) => d.action === "closed");
    if (closing.length > cap)
        return decided.map((d) =>
            d.action === "closed" ? { ...d, action: "over-cap" as const } : d
        );
    for (const d of closing) {
        // The PR of a retired gap has no owner once the claim goes with the
        // issue (issue #6920): close it unless the queue holds it. PRs go
        // first: a closed issue is skipped next run, so a PR whose close
        // failed would stay orphaned; it is named in the comment instead.
        const prs = planOrphanPrs(d.issue, closer.openPrsOf(d.issue));
        const kept = [...prs.keep];
        for (const pr of prs.close) {
            try {
                closer.closePr(pr, orphanPrComment(d.issue, tip));
            } catch {
                kept.push(pr);
            }
        }
        closer.close(d.issue, closureComment(d.closures, tip, kept));
    }
    return decided;
}

/**
 * The merged Bot verdicts `computedGapKeys` may trust, or `null`: only a
 * Findings report that exists AND has no row disagreeing with the lockfile
 * (issue #4516) — on the lockfile's own fallback a Bot Gap reading gone may
 * be spurious.
 */
export function trustedBotFindings(
    findings: unknown | null,
    botMerge: {
        readonly merged: ReadonlyMap<string, BotFindingVerdict>;
        readonly stale: readonly string[];
    }
): ReadonlyMap<string, BotFindingVerdict> | null {
    return findings !== null && botMerge.stale.length === 0
        ? botMerge.merged
        : null;
}

/** The gap kinds one run must not create, from `argv` — see {@link NO_FILE_BOT_FLAG}. */
export function heldKindsOf(argv: readonly string[]): ReadonlySet<GapKind> {
    return new Set<GapKind>(argv.includes(NO_FILE_BOT_FLAG) ? ["bot"] : []);
}

async function main(): Promise<void> {
    const root = resolve(".");
    const dryRun = process.argv.includes("--dry-run");
    const holdCreates = heldKindsOf(process.argv.slice(2));
    const retired = retiredFlagError(process.argv.slice(2));
    if (retired !== null) {
        console.error(retired);
        process.exit(2);
    }
    // Set by a write-back that did not reach the base branch; read at the
    // very end, so every pass after it still runs (issue #5871).
    let writeBackFailed = false;
    if (!existsSync(join(root, LOCKFILE_PATH))) {
        console.error(`${LOCKFILE_PATH} missing — run: bun run oracle:compile`);
        process.exit(1);
    }
    const lock = parseLockfile(readFileSync(join(root, LOCKFILE_PATH), "utf8"));
    // Reassigned once the write-back below lands, so the Cluster Cut ticket
    // pass's OWN write-back (further down) starts from the up-to-date rows,
    // never the tree read at the top of this run.
    let allowlist = parseAllowlist(
        readFileSync(join(root, ALLOWLIST_PATH), "utf8")
    );
    const registry = readTargetRegistry(root);
    const ctx = resolveContext(root, lock);

    // The Bot Reach Findings report (issue #4175) merged over the lockfile
    // (issue #4406) — the `bot` kind's second input, absent exactly when the
    // committed artifact is missing (a checkout that predates it, or a
    // narrowed local run that wrote its measurement elsewhere).
    const findingsPath = join(root, FINDINGS_PATH);
    const findings = existsSync(findingsPath)
        ? parseFindings(readFileSync(findingsPath, "utf8"))
        : null;
    // Freshly computed, never the lockfile's own header: that field only
    // catches up the next time `oracle:compile` REPLAYS a card, so it can
    // lag behind the Bot's actual source for arbitrarily long between full
    // compiler runs (`mergeBotVerdicts`'s own doc).
    const botMerge = mergeAllBotVerdicts(findings, lock.cards, botHash(root));
    if (botMerge.stale.length > 0) {
        const nameOf = new Map([
            ...(findings?.findings ?? []).map(
                (r) => [r.oracleId, r.name] as const
            ),
            ...lock.cards.map((c) => [c.oracleId, c.name] as const),
        ]);
        const names = botMerge.stale
            .map((id) => nameOf.get(id) ?? id)
            .slice(0, 20);
        console.log(
            `stale      ${FINDINGS_PATH}: ${botMerge.stale.length} row(s) disagree with the lockfile ` +
                "(Bot hash or definition hash moved since `bot:reach` last ran) — falling back to the " +
                `lockfile's own verdict, filing nothing from them: ${names.join(", ")}` +
                (botMerge.stale.length > names.length ? ", …" : "") +
                " — re-run `bun run bot:reach` to refresh"
        );
    }

    // Read before anything is filed, and a failed read THROWS: a card-keyed
    // claim adopts the open issue already naming the card (issue #4515), so an
    // empty index read as authoritative would file the duplicate. A dry run
    // makes no network call, so it previews without adoption.
    const openCardIssues = dryRun
        ? undefined
        : openCardIssueIndex(
              listOpenIssueBodies(),
              (name) => ctx.byName.get(name)?.oracleId
          );

    const mustCovered = await loadBladeMustCovered();
    const { filings, handTailHeld, filed, settledHandTail, reachOf } =
        buildAllFilings(
            root,
            lock,
            allowlist,
            registry,
            ctx,
            botMerge.merged,
            openCardIssues,
            mustCovered
        );

    // Reported whether or not filing is on — but a SUMMARY, plus one line per
    // card that is actually news: a hand-WRITTEN card whose `compiler-gap:`
    // names a gap that has since fallen below the floor. Its marker claims a
    // debt the grammar no longer has; the closing PR flips it to `hand-tail:`.
    if (handTailHeld.length > 0) {
        console.log(
            `hand-tail  ${handTailHeld.length} ranked card(s) below the floor of ${registry.handTailFloor}; not filed ` +
                (registry.handTailFiling
                    ? "(outside every `enforced` Target, issue #4219)"
                    : "(data/targets.json `handTailFiling`: false)")
        );
    }
    // Held AND filed cards alike: an enforced card with a stale marker is in
    // `filings`, and the nudge is exactly what its closing PR needs.
    const marked = compilerGapCards(root);
    for (const f of [
        ...handTailHeld,
        ...filings.filter((f) => f.kind === "hand-tail"),
    ].filter((f) => marked.has(f.key))) {
        console.log(
            `hand-tail  ${f.key} — its \`compiler-gap:\` marker names a gap now below the floor; flip it to \`hand-tail:\``
        );
    }
    // The close plan (issue #4516): the Bot's verdicts are trusted only while
    // the Findings report agrees with the lockfile, so a `bot` claim reading
    // gone on the lockfile's fallback is reported, never closed.
    const computed = computedGapKeys(
        lock,
        trustedBotFindings(findings, botMerge),
        mustCovered
    );
    const closures = planClaimClosures(
        filed,
        filings,
        settledHandTail,
        computed
    );
    const closing = new Set(closures.close.map((c) => claimId(c.kind, c.key)));
    const botSkipped = new Set(
        closures.botSkipped.map((c) => claimId(c.kind, c.key))
    );
    const staleRows = staleClaims(filed, filings, settledHandTail, {
        computed,
        reachOf,
    });
    for (const stale of staleRows) {
        const id = claimId(stale.kind, stale.key);
        if (closing.has(id)) continue;
        console.log(
            "settledBy" in stale
                ? `settled    hand-tail claim \`${stale.key}\` -> issue #${stale.issue} — the card is settled by #${stale.settledBy}; close #${stale.issue} if still open`
                : botSkipped.has(id)
                  ? `stale      bot claim \`${stale.key}\` -> issue #${stale.issue} — reads gone, not closed: ${FINDINGS_PATH} ${findings === null ? "is missing" : "disagrees with the lockfile"}`
                  : "live" in stale && stale.live !== undefined
                    ? `stale      ${stale.kind} claim \`${stale.key}\` -> issue #${stale.issue} — live, unfiled: the key is still computed on ${stale.live} card(s) but no filing carries it; the issue must stay open`
                    : `stale      ${stale.kind} claim \`${stale.key}\` -> issue #${stale.issue} — no filing references it; not closable, the row stays`
        );
    }
    for (const c of closures.close) {
        console.log(
            `${dryRun ? "would close" : "close     "} ${c.kind} claim \`${c.key}\` -> issue #${c.issue} (${c.reason})`
        );
    }

    // Residue of the Target partition: no ranked Target among the cards it
    // reaches. Listed, never swept into an umbrella — it keeps its parent.
    const bandResidue = filings.filter(
        (f) =>
            PARTITIONED_KINDS[f.kind] !== undefined &&
            bandUmbrellaOf(f) === null
    );
    for (const f of bandResidue) {
        const at =
            f.currentIssue === null ? "unfiled" : `issue #${f.currentIssue}`;
        const why =
            f.target === undefined || f.target === null
                ? "no ranked Target among the cards it reaches"
                : `its Target \`${f.target}\` has no umbrella in BAND_UMBRELLAS — add the family's row (docs/agents/issue-tracker.md)`;
        console.log(
            `residue    ${f.kind} \`${f.key}\` (${at}) — ${why}; no Target umbrella: it keeps its parent (none, or a retired one: it moves to its family's lowest-ranked Target umbrella)`
        );
    }

    // Parsed fail-closed BEFORE any write: a malformed signature is a row
    // that would silently adopt nothing, or the wrong thing (ADR 0146).
    const signatureRows = parseClusterRows(allowlist, ALLOWLIST_PATH);

    // Claim holders no filing reconciles (issue #13238): the live-unfiled
    // `grammar` rows, banded from the cards they reach.
    const liveUnfiled = (
        parents: (issue: number) => number | null,
        isOpen: (issue: number) => boolean = () => true
    ) =>
        staleRows
            .filter(
                (r) =>
                    "live" in r &&
                    r.live !== undefined &&
                    r.issue !== PRD_ISSUE &&
                    isOpen(r.issue)
            )
            .map(
                (r): LiveUnfiledClaim => ({
                    kind: r.kind,
                    key: r.key,
                    issue: r.issue,
                    target: reachOf(r.kind, r.key).target,
                    parent: parents(r.issue),
                })
            );

    if (dryRun) {
        // No network on a dry run: the parent is unread, so the preview names
        // the umbrella each holder would be reconciled under.
        const byHolder = new Map<number, LiveUnfiledClaim[]>();
        for (const c of liveUnfiled(() => null))
            byHolder.set(c.issue, [...(byHolder.get(c.issue) ?? []), c]);
        const holders = new Map<number, string>();
        for (const [issue, rows] of byHolder) {
            const best = strongestLiveUmbrella(rows);
            holders.set(
                issue,
                best === null
                    ? `residue (no ranked Target among the cards it reaches): keeps its parent`
                    : `would reconcile under umbrella #${best.umbrella} [${best.row.target}] (moves only if its parent differs)`
            );
        }
        for (const [issue, what] of holders)
            console.log(
                `unfiled    live grammar claim holder issue #${issue} — ${what}`
            );
        const clusters = clusterIssues(allowlist);
        for (const filing of filings) {
            // No network on a dry run, so a signature match is previewed
            // with every matching cluster assumed open and free — and only
            // for an unfiled gap: one whose recorded issue was deleted
            // reads "would reconcile" here, though the real run adopts it.
            const match =
                filing.currentIssue === null && !isAdoptedFiling(filing)
                    ? matchCluster(filing, signatureRows, () => ({
                          open: true,
                          inProgress: false,
                          openPr: false,
                      }))
                    : null;
            // A filed single a signature sends to ANOTHER cluster may be
            // absorbed (issue #4678) — closed by the real run, so previewed;
            // its title and state need the network, hence the proviso.
            const absorb =
                filing.currentIssue !== null &&
                filing.adopts === undefined &&
                !clusters.has(filing.currentIssue)
                    ? matchCluster(
                          {
                              kind: filing.kind,
                              key: filing.key,
                              card: filing.card,
                          },
                          signatureRows,
                          () => ({
                              open: true,
                              inProgress: false,
                              openPr: false,
                          })
                      )
                    : null;
            const at =
                match?.via === "signature"
                    ? `would ADOPT into Gap Cluster issue #${match.issue} (if open and not in progress)`
                    : absorb?.via === "signature" &&
                        absorb.issue !== filing.currentIssue
                      ? `would ABSORB issue #${filing.currentIssue} into Gap Cluster issue #${absorb.issue} and CLOSE it (if gaps:sync filed it, and both are open and free)`
                      : filing.currentIssue === null
                        ? "would CREATE"
                        : clusters.has(filing.currentIssue)
                          ? `would leave Grammar Cluster issue #${filing.currentIssue} alone`
                          : `would reconcile issue #${filing.currentIssue}`;
            const umbrella = bandUmbrellaOf(filing);
            const band =
                umbrella === null ? "" : ` [${filing.target} -> #${umbrella}]`;
            const shown =
                holdCreates.has(filing.kind) &&
                filing.currentIssue === null &&
                !isAdoptedFiling(filing)
                    ? `would HOLD (${NO_FILE_BOT_FLAG})`
                    : at;
            console.log(
                `${filing.kind.padEnd(10)} ${shown}${band}: ${filing.title}`
            );
        }
        console.log(
            "unlocks    skipped — reading the `## Unlocks` declarations is a network call, and --dry-run makes none"
        );
        console.log(
            `gaps:sync --dry-run: ${filings.length} filing(s), 0 writes`
        );
        return;
    }

    // The Cluster Cut prefix rides along: its tickets are reclaimed by title
    // like a kind's issues (issue #5871).
    const prefixes = [
        ...new Set(filings.map((f) => GAP_TITLE_PREFIX[f.kind])),
        CLUSTER_CUT_TITLE_PREFIX,
    ];
    const tracker = new GhGapTracker(prefixes);

    // The `## Unlocks` pass reads BEFORE anything is written, and a failed read
    // throws rather than degrading to "nothing unlocks anything": the blockers
    // compose the `## Blocked by` section INTO each body, so an empty map read
    // as authoritative would have `syncGaps` strip every section it wrote last
    // run — one body edit per run, forever (`lib/gap-issues.ts` § `## Unlocks`).
    const { blockers, residue } = planUnlockEdges(
        tracker.listUnlockSources(),
        new Set(filings.map((f) => claimId(f.kind, f.key)))
    );
    for (const row of residue) {
        const why =
            row.reason === "unreadable"
                ? "no gap key could be read from it — a declaration is a key, never prose"
                : "matches no filed gap — check the key against `data/grammar-gaps.json`";
        console.log(
            `unlocks    residue issue #${row.issue}: \`${row.line}\` — ${why}`
        );
    }

    // The tip is read once: a re-home comment names it (issue #4679), and
    // the close pass below closes at it.
    const tip = spawnSync("git", ["rev-parse", "HEAD"], {
        cwd: root,
        encoding: "utf8",
    }).stdout.trim();
    // Before any write: a re-home comment naming no tip is worse than no run.
    if (tip === "")
        throw new Error("could not read the tip (git rev-parse HEAD)");
    const result = syncGaps(
        withUnlockBlockers(filings, blockers),
        tracker,
        clusterIssues(allowlist),
        signatureRows,
        tip,
        holdCreates,
        new Set(filed.values())
    );
    for (const id of result.held)
        console.log(
            `held       ${id} — ${NO_FILE_BOT_FLAG}: not filed here; a run without the flag files it`
        );

    const counts = new Map<string, number>();
    for (const action of result.actions) {
        counts.set(action.action, (counts.get(action.action) ?? 0) + 1);
        if (action.action !== "noop") {
            console.log(
                `${action.kind.padEnd(10)} ${action.action.padEnd(11)} ${action.key} -> issue #${action.issue}` +
                    (action.parent === undefined
                        ? ""
                        : ` (parent #${action.parent})`) +
                    (action.single === undefined
                        ? ""
                        : ` (absorbs single #${action.single})`) +
                    (action.from === undefined
                        ? ""
                        : ` (off closed Gap Cluster #${action.from})`)
            );
        }
    }
    for (const line of closedStillListedLines(result.actions))
        console.log(line);
    for (const move of result.moves) {
        console.log(
            `${move.kind.padEnd(10)} move        ${move.key} -> issue #${move.issue}: parent ${move.from === null ? "none" : `#${move.from}`} -> #${move.to}`
        );
    }
    console.log(
        `gaps:sync: ${[...counts].map(([k, n]) => `${n} ${k}`).join(", ") || "no gaps"}; ` +
            `${result.moves.length} re-parented (${result.moves.filter((m) => m.from !== null && RETIRED_UMBRELLAS.has(m.from)).length} out of a retired umbrella), ${bandResidue.length} partition residue`
    );

    // The write-back comes FIRST, before any further network step: `syncGaps`
    // may have created issues, and a throw between the create and the write
    // leaves the tracker holding issues the allowlist never recorded — the
    // next run would file every one of them again (review of PR #3978).
    if (result.updatedRows.size > 0) {
        allowlist = applyUpdatedIssues(allowlist, result.updatedRows);
        console.log(
            `gaps:sync: ${result.updatedRows.size} allowlist row(s) updated in ${ALLOWLIST_PATH}`
        );
        // Re-applied to the allowlist AT the commit it lands on — the checkout
        // file is never written here (issue #5933).
        const rows = result.updatedRows;
        if (
            !commitAndPushAllowlist(root, (base) =>
                renderAllowlist(applyUpdatedIssues(parseAllowlist(base), rows))
            )
        )
            writeBackFailed = true;
    }

    // The live-unfiled claim holders (issue #13238): no filing carries them,
    // so `syncGaps` never moved them. After the write-back and in its own
    // try/catch: it records nothing, so a failure is re-tried next run. A
    // holder a filing names is `syncGaps`'s (a cluster's band only rises,
    // issue #4680), and a closed one is left alone.
    try {
        const owned = new Set(filings.map((f) => f.currentIssue));
        const open = new Map<number, ReturnType<typeof tracker.getIssue>>();
        const read = (issue: number) => {
            if (!open.has(issue)) open.set(issue, tracker.getIssue(issue));
            return open.get(issue) ?? null;
        };
        const unfiledMoves = planLiveUnfiledMoves(
            liveUnfiled(
                (issue) => read(issue)?.parent ?? null,
                (issue) => !owned.has(issue) && read(issue)?.state === "OPEN"
            )
        );
        for (const move of unfiledMoves) {
            tracker.setParent(move.issue, move.to);
            console.log(
                `${move.kind.padEnd(10)} move        ${move.key} -> issue #${move.issue}: parent ${move.from === null ? "none" : `#${move.from}`} -> #${move.to} (live, unfiled)`
            );
        }
        console.log(
            `gaps:sync: ${unfiledMoves.length} live-unfiled claim holder(s) re-parented`
        );
    } catch (err) {
        console.log(
            `unfiled    live claim holders not re-parented: ${err instanceof Error ? err.message : String(err)} — re-tried next run`
        );
    }

    // The absorbed singles (issue #4678), closed only now that their rows
    // point at their clusters — in their own try/catch, like the blocks: a
    // failed close leaves an open single, never a row on a closed issue.
    // Never after a lost write-back (issue #5871): the base branch still
    // points each row at its single, and a closed single reads `skip-closed`
    // for good; the retry absorbs and closes them.
    if (result.absorbed.length > 0 && writeBackFailed) {
        console.log(
            `absorb     ${result.absorbed.length} single(s) left open — the rows that re-point them did not reach ${BASE_BRANCH}; the retry closes them`
        );
    } else if (result.absorbed.length > 0) {
        try {
            for (const single of closeAbsorbedSingles(result.absorbed, tracker))
                console.log(`absorb     closed single issue #${single}`);
        } catch (err) {
            console.log(
                `absorb     singles not all closed: ${err instanceof Error ? err.message : String(err)} — close them by hand; their rows already point at the cluster`
            );
        }
    }

    // The Gap Clusters' managed blocks (ADR 0146), after the write-back and
    // in their own try/catch: every row is recorded, and a broken marker or a
    // failed edit is re-tried next run instead of costing this one its rows.
    if (signatureRows.length > 0) {
        try {
            const recorded = new Map([...filed, ...result.updatedRows]);
            for (const issue of syncAdoptedBlocks(
                signatureRows,
                recorded,
                filings,
                tracker
            ))
                console.log(
                    `cluster    managed block regenerated -> issue #${issue}`
                );
        } catch (err) {
            console.log(
                `cluster    managed blocks not regenerated: ${err instanceof Error ? err.message : String(err)} — re-tried next run`
            );
        }
    }

    // Cluster Cut tickets (ADR 0146 § Decision 7, issue #4681), after the
    // write-back and in its own try/catch: a failure here is not a failed
    // filing, and the `cuts` write-back that follows a `create` is its own
    // small file write, re-tried next run like the managed blocks above.
    try {
        const cutIssues = new Map(
            parseCutRows(allowlist, ALLOWLIST_PATH).map(
                (row) => [row.kind, row.issue] as const
            )
        );
        const cuts = syncClusterCutTickets(
            result.unabsorbable,
            cutIssues,
            tracker,
            registry.clusterCutThreshold
        );
        for (const action of cuts.actions) {
            if (action.action !== "noop")
                console.log(
                    `cut        ${action.kind.padEnd(10)} ${action.action} -> issue #${action.issue}`
                );
        }
        if (cuts.updatedRows.size > 0) {
            allowlist = applyUpdatedCuts(allowlist, cuts.updatedRows);
            console.log(
                `gaps:sync: ${cuts.updatedRows.size} Cluster Cut ticket(s) recorded in ${ALLOWLIST_PATH}`
            );
            const rows = cuts.updatedRows;
            if (
                !commitAndPushAllowlist(root, (base) =>
                    renderAllowlist(
                        applyUpdatedCuts(parseAllowlist(base), rows)
                    )
                )
            )
                writeBackFailed = true;
        }
    } catch (err) {
        console.log(
            `cut        Cluster Cut tickets not synced: ${err instanceof Error ? err.message : String(err)} — re-tried next run`
        );
    }

    // The NATIVE half of every `## Unlocks` edge, after the write-back: the
    // body half rode in on the filing above, and a gap created moments ago has
    // its number only now. Its own try/catch, like the orphan pass — every
    // filing is already recorded, and an unwired edge is re-tried next run.
    try {
        // An adopted issue's body is somebody else's and is never rewritten
        // (issue #4515), so it never gets the `## Blocked by` half of an edge:
        // wiring the native half alone would leave the two out of parity.
        const adopted = new Set(
            filings.filter(isAdoptedFiling).map((f) => claimId(f.kind, f.key))
        );
        const issueOf = new Map(
            result.actions
                .filter(
                    (a) =>
                        a.action !== "skip-closed" &&
                        !adopted.has(claimId(a.kind, a.key))
                )
                .map((a) => [claimId(a.kind, a.key), a.issue] as const)
        );
        const edges = syncUnlockEdges(blockers, issueOf, tracker);
        const count = (action: string) =>
            edges.filter((e) => e.action === action).length;
        for (const edge of edges) {
            if (edge.action === "link") {
                console.log(
                    `unlocks    link        issue #${edge.blocked} blocked by issue #${edge.blocker}`
                );
            } else if (edge.action === "skip-self") {
                console.log(
                    `unlocks    skip-self   issue #${edge.blocked} declares the gap it IS — no edge, an issue cannot block itself`
                );
            }
        }
        console.log(
            `gaps:sync: unlocks pass — ${count("link")} edge(s) wired, ` +
                `${count("noop")} already there, ${count("skip-self")} self-declared, ${residue.length} residue`
        );
    } catch (err) {
        console.error(
            `gaps:sync: the \`## Unlocks\` edge pass failed (${(err as Error).message}) — every filing above is already recorded`
        );
    }

    // The close pass (issue #4516), after every write above: it records
    // nothing, so its own try/catch — a failure here is not a failed filing.
    try {
        const done = closeClaims(closures.close, tracker, tip);
        for (const row of done.filter(
            (r) => r.action === "foreign" || r.action === "over-cap"
        )) {
            console.log(
                row.action === "foreign"
                    ? `close      issue #${row.issue} — not closed: its title is not a \`${GAP_TITLE_PREFIX[row.closures[0]!.kind]}\` issue gaps:sync filed (adopted or hand-authored)`
                    : `close      issue #${row.issue} — not closed: over CLOSE_CAP (${CLOSE_CAP}) open issues in one pass; check the lockfile, then close by hand or raise the cap`
            );
        }
        console.log(
            `gaps:sync: close pass at ${tip.slice(0, 12)} — ${done.filter((r) => r.action === "closed").length} issue(s) closed, ` +
                `${done.filter((r) => r.action === "already-closed" || r.action === "missing").length} already closed or missing, ` +
                `${done.filter((r) => r.action === "foreign").length} foreign, ${done.filter((r) => r.action === "over-cap").length} over cap, ${closures.botSkipped.length} bot claim(s) held`
        );
    } catch (err) {
        console.error(
            `gaps:sync: the close pass failed (${(err as Error).message}) — every filing above is already recorded`
        );
    }

    // Orphan card issues — the two exits the owner chose (issue #3869). Its
    // own try/catch: it labels and comments, it records nothing, so a failure
    // here must not look like a failed filing pass.
    try {
        const registered = registeredCardIds(registry, ctx);
        const open = tracker.listOpen("area:cards");
        const actions = orphanCardActions(
            open,
            (name) => ctx.byName.get(name)?.oracleId,
            registered
        );
        for (const orphan of actions) {
            tracker.addLabel(orphan.issue, "ready-for-human");
            tracker.comment(orphan.issue, orphan.comment);
            console.log(
                `orphan     ready-for-human issue #${orphan.issue} — ${orphan.cards.join(", ")} is required by no registered Target`
            );
        }
        console.log(
            `gaps:sync: orphan pass — ${open.length} open \`area:cards\` issue(s), ${actions.length} handed to ready-for-human ` +
                `(${registered.size} oracle ids are required by some registered Target)`
        );
    } catch (err) {
        console.error(
            `gaps:sync: the orphan-card pass failed (${(err as Error).message}) — every filing above is already recorded`
        );
    }

    // Last, so nothing above was skipped: the write-back is the one failure
    // that leaves the tracker ahead of the base branch (issue #5871). A
    // later write-back of the same run may have carried the lost commit up
    // with it — the checkout is asked, not the flag alone.
    if (writeBackFailed && commitsAhead(root) === 0) {
        console.log(
            `gaps:sync: an earlier write-back failed, but a later push landed every local commit on ${BASE_BRANCH}`
        );
        writeBackFailed = false;
    }
    if (writeBackFailed) {
        console.error(
            `gaps:sync: the allowlist write-back did not reach ${BASE_BRANCH} — the issues filed above are not recorded there; exit ${WRITE_BACK_FAILED_EXIT} so housekeeping retries (the next run reclaims them by title, nothing is filed twice)`
        );
        process.exit(WRITE_BACK_FAILED_EXIT);
    }
}

if (import.meta.main) await main();
