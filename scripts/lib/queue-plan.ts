// Queue planner — the `/process-gh-issues` scheduling decision, as code
// (issue #2181, PRD #2180).
//
// The loop used to derive its batch by having a language model read ~150 lines
// of prose and hand-roll a `jq` query on every pass: priority order, lineage
// sort, file-overlap disjointness, dependency resolution, model routing, skip
// classification. That layer's failures are silent and PLAUSIBLE — a wrong
// batch is indistinguishable from a right one — and it has already cost a real
// incident: `index("bug")` returns a POSITION, position 0 is falsy in jq, so
// "bug is the first label" classified identically to "no bug label", inverting
// the key across half the queue and skipping five older bugs with nothing red
// anywhere.
//
// This module is that decision, made once, with tests. Three properties are
// load-bearing:
//
//   * PURE — no clock, no network, no filesystem, no git. "Now" arrives through
//     config and every round-trip goes through the injected `QueuePort`, so the
//     planner is deterministic and its I/O cost is assertable.
//   * TWO-STAGE — the light list (`number,title,labels,parent,assignees`) is
//     enough to order and filter the whole queue; bodies are pulled one
//     candidate at a time and only while the batch still has room. Selection
//     cost scales with the batch, not the queue.
//   * TOTAL — every issue in the snapshot lands in exactly one of `batch`,
//     `deferred`, `skipped` or `staleClaims`. An issue the planner silently
//     drops is an issue nobody knows is stuck. ONE carve-out, and it is
//     explicit: a `--lineage` run (`PlanConfig.lineage`, issue #2327) is a
//     plan over a DECLARED subset, so an eligible issue outside that lineage
//     lands nowhere — it was never a candidate. The restriction that produced
//     the subset is recorded on `PlanRecord.lineage`, which is what keeps the
//     omission legible rather than silent.
//
// The orchestrator EXECUTES this plan; it does not re-derive it.

import {
    DOCS_NO_MERGE_MARKER,
    docsHandOffCommand,
    FAILED_LABEL,
    MANUAL_LABEL,
    READY_LABEL,
} from "./land-labels";
import {
    lintIssue,
    parseDependencies,
    isTargetFilesItem,
    targetFilesSection,
    type Finding,
} from "./queue-lint";
import { classifyPath, laneFor, type Lane } from "../check-lane";
import { issueCheckCost, type IssueCheckCost } from "./issue-check-cost";
import { MERGE_ABSORBED_PATHS } from "./generated-artifacts";
import {
    parentIsAbandoned,
    type IssueState,
    type StateReason,
} from "./orphans";
// Type-only: the liveness verdict is the CLASSIFIER's, never re-spelled here
// (issue #4384). The gathering of it is I/O and stays in `lib/claim-verdict.ts`.
import {
    classifyParkedPr,
    type ClaimVerdictState,
    type OpenPrRow,
    parkedPrCandidates,
} from "./claim-verdict";
import type { OrphanWorktree } from "./orphan-worktree";

// ─────────────────────────────────────────────────────────────────────────────
// Input — the shape `gh issue list --json number,title,labels,parent,assignees,updatedAt`
// actually returns. Index signatures are deliberate: the CLI carries more
// fields than the planner reads (label ids and colours, the parent's title and
// url), and narrowing them out here would make the captured golden fixtures
// fail to type-check for no benefit.
// ─────────────────────────────────────────────────────────────────────────────

export interface QueueLabel {
    name: string;
    [key: string]: unknown;
}

export interface QueueParent {
    number: number;
    /**
     * The parent's lifecycle, which `gh issue list --json parent` already
     * returns alongside its number and title — so both the priority degradation
     * and the orphan refusal below cost zero extra round-trips (issue #4105).
     *
     * REQUIRED, not optional: `effectivePriority` must treat a CLOSED parent
     * as no parent at all, and a field that may be missing degrades that rule
     * to "unless the caller forgot", silently. Making it required puts the
     * enforcement in `tsc` — a new call site that builds a parent without its
     * state goes red instead of inheriting a dead umbrella's priority.
     */
    state: IssueState;
    [key: string]: unknown;
}

export interface QueueAssignee {
    login: string;
    [key: string]: unknown;
}

export interface QueueIssue {
    number: number;
    title: string;
    labels: QueueLabel[];
    /** The native GitHub sub-issue edge. `null` for a standalone issue. */
    parent: QueueParent | null;
    assignees: QueueAssignee[];
    updatedAt: string;
}

/** Stage-2 detail for one issue. */
export interface IssueDetail {
    state: IssueState;
    /** Why it closed, when it is closed — `NOT_PLANNED` is what makes an open
     *  child of this issue an ORPHAN (issue #4105). `null` for an open issue,
     *  and for a closed one GitHub attributed to nothing. */
    stateReason: StateReason;
    labels: string[];
    body: string;
}

/**
 * The planner's only door to the outside world.
 *
 * `issueDetail` is a network round-trip in production, so the number of calls
 * the planner makes is part of its contract, not an implementation detail —
 * a planner that pulled the whole queue's bodies would erase two-stage
 * selection while still producing a correct plan.
 */
export interface QueuePort {
    issueDetail(number: number): IssueDetail;
    /**
     * The NATIVE blocked-by edges of one issue — the dependency graph the
     * board reads, which is a different store from the `## Blocked by` prose
     * in the body (issue #3794).
     *
     * A method, not a data field, because it is a per-issue REST round-trip
     * with no bulk form: unlike `priority`, there is no one call that answers
     * it for the whole queue. It is therefore part of the call-count contract
     * above — exactly ONE per Stage-2 candidate, paid beside the candidate's
     * own `issueDetail` and never for a blocker or a parent.
     */
    nativeBlockedBy(number: number): number[];
    /** The `gh` token's OAuth scopes, `null` when unreadable; absent in a
     *  port that cannot read them (the lint then fails closed). Read once per
     *  run by the real port. */
    tokenScopes?(): readonly string[] | null;
    /** Issues that currently have an open PR — the liveness signal that keeps a
     *  long-running claim from being swept as orphaned. */
    issuesWithOpenPr: number[];
    /**
     * The `Priority` field on the GitHub Project board, per issue number.
     *
     * A DATA field, not a method, on purpose: the board is ONE read for the
     * whole queue, so making it a per-issue lookup would invent a round-trip
     * the two-stage design exists to avoid.
     *
     * Absent from the map = the issue is not on the board, or is on it with no
     * Priority set. Both mean the same thing here — no explicit priority — and
     * the planner must not distinguish them: a board where only the urgent few
     * carry a value is the intended steady state, not a partially-filled one.
     */
    priority: Record<number, BoardPriority>;
}

/** The board's `Priority` single-select, strongest first.
 *
 *  `P3` is "deliberately later" — a maintainer looked at this and ruled it
 *  below `P2`. It is NOT the same statement as no value at all, which is
 *  "nobody has looked yet", and the two must never share a rank (issue
 *  #4051): the sort below is the only thing that separates a ruled-on
 *  backlog from the unexamined residue. */
export type BoardPriority = "P0" | "P1" | "P2" | "P3";

const PRIORITY_RANK: Record<BoardPriority, number> = {
    P0: 0,
    P1: 1,
    P2: 2,
    P3: 3,
};

/** Where an issue sits on the board's priority axis. Unprioritized sorts LAST
 *  — below every explicit value, including `P3`.
 *
 *  ONE PAST THE LAST NAMED RANK, and it moves whenever a priority is added. Left
 *  at `3` when `P3: 3` joined the table, `priorityRank` would return the same
 *  number for "deliberately last" and "never ruled on", the comparator would
 *  stop distinguishing them, and nothing would go red (issue #4051). */
export const UNPRIORITIZED = 4;

/** Rank of a priority that may be absent — the one place `undefined`/`null`
 *  becomes `UNPRIORITIZED`, so no caller can spell that fallback differently. */
export function priorityRank(p: BoardPriority | null | undefined): number {
    return p == null ? UNPRIORITIZED : PRIORITY_RANK[p];
}

/** The minimum a priority computation needs: the issue's own number and its
 *  native sub-issue parent, both already on every `QueueIssue` and on the
 *  ready-queue rows the planner gathers. */
export interface PrioritizedIssue {
    number: number;
    parent?: { number: number; state: IssueState } | null;
}

/**
 * Whether the parent edge is one that GOVERNS the child's priority.
 *
 * A CLOSED parent governs nothing (issue #4105). `gh issue list --json parent`
 * returns the parent whether it is open or closed, and the board map can still
 * carry a closed umbrella's `Priority` — so before this, an orphan under a
 * dead P0 epic kept competing as P0, and because the parent GOVERNS
 * (issue #4371) the child's own value could no longer outrank it. The priority a
 * maintainer maintains is the one on an OPEN umbrella; a closed one is a
 * ruling nobody is re-reading.
 *
 * The degradation is to the child's own value, not to unprioritized: the
 * child's `Priority` is a real statement, it was merely outranked by a
 * statement that has since stopped being made.
 */
function parentGoverns(
    parent: { number: number; state: IssueState } | null | undefined
): parent is { number: number; state: IssueState } {
    return parent != null && parent.state !== "CLOSED";
}

/**
 * The priority an issue competes in: its parent PRD's board `Priority`
 * when the parent carries one, else its own.
 *
 * A P0 PRD is P0 because it must CLOSE soon, and an umbrella closes only when
 * its last child does — so its children carry that urgency whatever their own
 * value says. Without this, a P0 epic drains in dribs while every standalone
 * P1 interleaves, and the board's strongest statement buys nothing.
 *
 * The parent GOVERNS, and that includes demoting. The umbrella is the
 * ruling a maintainer actually maintains: it is one row, re-read whenever the
 * plan changes. A child's own `Priority` is set per-slice, often at filing
 * time and often wrong — a queue once had children
 * mis-marked `P0` under a correctly-`P1` PRD were outranking unprioritized
 * children of a `P0` umbrella. Taking the stronger of the two makes every such
 * slip a board-wide override that nobody rules on again. The child's own value
 * is not discarded: it is the comparator key right below the competed priority, ordering
 * the slices INSIDE their umbrella's turn.
 *
 * A parent with no board value makes no statement, so the priority degrades to the
 * child's own — an unprioritized umbrella must not bury its children. A CLOSED
 * parent makes no statement either (`parentGoverns`): it is a
 * ruling nobody re-reads, and an orphan under a dead P0 epic must not hold
 * P0 against the live queue.
 *
 * ONE level. `gh issue list --json parent` carries the parent's number and
 * title and nothing else — no grandparent, no priority of its own — and the
 * priority is a lookup into the board map already in hand, so it costs no extra
 * API call.
 */
export function effectivePriority(
    issue: PrioritizedIssue,
    priority: Record<number, BoardPriority>
): BoardPriority | null {
    const own = priority[issue.number] ?? null;
    const parent = parentGoverns(issue.parent)
        ? (priority[issue.parent.number] ?? null)
        : null;
    return parent ?? own;
}

/** True when the priority came from the parent PRD rather than the issue itself —
 *  the comparator key right under the competed priority (issue #4371).
 *
 *  Inside one priority, a standalone issue leads the children of a PRD that landed
 *  in the same priority: `P0` set on an issue with no umbrella is the maintainer
 *  pointing at that issue and nothing else, while a `P0` slice is one of many
 *  ways into the same epic. Without this key the two tie on own priority and
 *  the order falls to the lineage tie-break, which is a creation date.
 *
 *  A parent that carries no board value governs nothing, so its children are
 *  `false` here and compete as standalones — the same degradation
 *  `effectivePriority` makes. */
export function priorityIsInherited(
    issue: PrioritizedIssue,
    priority: Record<number, BoardPriority>
): boolean {
    return parentGoverns(issue.parent) && priority[issue.parent.number] != null;
}

export interface PlanConfig {
    batchCap: number;
    /** A reason this issue cannot take a batch place, or `null` (issue
     *  #13902): the dispatcher's device pin. Asked without `take` before any
     *  reservation, so an issue with no place holds nothing (issue #14282);
     *  with `take` once every other check passed, to count the place. */
    placeRefusal?: (issue: QueueIssue, take?: boolean) => string | null;
    /** Admit issues of different lanes together (issue #14282): the
     *  dispatcher starts one pass per issue. Absent = one lane per batch. */
    mixedLanes?: boolean;
    staleClaimHours: number;
    defaultImplModel: string;
    /** `area:*` label → tier for an issue with no `model:*` label (issue
     *  #7654): `tolaria.config.json` `modelRouting.areas`, parsed by
     *  `parseAreaModels`. A `model:*` label always wins; an area absent here
     *  keeps `defaultImplModel`. */
    areaModels?: Record<string, string>;
    /** Injected, never read from the clock — the planner must be reproducible. */
    now: string;
    /** Shared files where every issue merely ADDS an entry. Excluded from the
     *  overlap check: the merge-train absorbs their trivial rebase conflicts by
     *  design, and treating them as edges would serialize every batch that
     *  ships a card. */
    appendOnlyPaths?: string[];
    /**
     * The in-flight set (issue #6195): issues whose claim is live or whose PR
     * is still open. Their files are OCCUPIED — a candidate overlapping one is
     * deferred exactly like a within-plan overlap, because two PRs on the same
     * files meet as a rebase conflict at the queue. Built by `inFlightSet`; an
     * entry with `files: null` has an unknown blast radius: it occupies
     * nothing and holds no other candidate (issue #8934), only a warning in
     * `inFlightUnknown`.
     */
    inFlight?: InFlightIssue[];
    /**
     * Stalled PRs (issue #8258), built by `stalledPrsOf`: they occupy nothing
     * (`inFlightSet` leaves them out); the planner only counts the candidates
     * overlapping their files, to warn. Absent = none.
     */
    stalledPrs?: StalledPr[];
    /**
     * Hours a PR's head may stay put before the PR counts as stalled (issue
     * #8258), from `tolaria.config.json` `queuePlan.stalledPrHours` via
     * `parseStalledPrHours`. Absent = the rule is off (pure callers).
     */
    stalledPrHours?: number;
    /**
     * File sets the ORCHESTRATOR inferred for issues that declare none.
     *
     * The planner will not guess a file set from prose — inference is a
     * judgment call and a wrong guess parallelizes two issues that collide. But
     * refusing outright is not free either: most of the existing queue predates
     * the `Target files:` convention, so a planner with no fallback degenerates
     * to a solo batch on almost every pass and the fan-out stops paying for
     * itself.
     *
     * So the judgment stays with the model and the arithmetic stays here. The
     * loop runs the planner once, reads which candidates came back with an
     * unknown blast radius, infers file sets for the ones it can (grep the
     * issue's key symbols for shared consumers — prose names the module an
     * issue is ABOUT, not every file it will touch), and re-runs with those
     * overrides. Given the same overrides the plan is still reproducible.
     *
     * An inferred set is admitted like a declared one but tagged `inferred`, so
     * the merge-train knows to re-check disjointness against the receipts'
     * actual touched paths.
     */
    inferredTargetFiles?: Record<number, string[]>;
    /**
     * Leave HITL candidates out of the batch entirely (#3088).
     *
     * `HITL` in a body means "an agent may implement this, but a human must
     * look before it merges". That is a precondition on the CALLER, not a
     * property of the issue, which is why this is a config flag and not a
     * blanket rule: an interactive session IS the human the flag asks for, so
     * it still admits them and the default stays `false`. An unattended run
     * cannot supply one — and since ADR 0110 retired the merge-train, the pass
     * it is handed to ends in `land`, which merges. So for the AFK driver the
     * flag is not "handle carefully", it is "never consider": the work is not
     * eligible for a process with no person in it.
     *
     * Excluded issues are DEFERRED, not skipped. Nothing is wrong with them and
     * no human action is owed — a `SkipAction` would be a lie, and would put
     * perfectly good issues in front of whoever triages malformed ones.
     */
    excludeHitl?: boolean;
    /**
     * Restrict the candidate set to the open sub-issues of ONE umbrella
     * (issue #2327).
     *
     * A maintainer request like "finish PRD #N" was not expressible, so the
     * batch got assembled BY HAND — which discards, in one move, the resolved
     * model tier, the dependency scan, the disjointness walk and the lineage
     * sort, and leaves a set of model-derived decisions no later run can
     * reconstruct. Expressing the scope as a config field keeps every one of
     * those rules: the restriction is applied to the ELIGIBLE set, and
     * everything downstream — sort, dependency resolution, disjointness,
     * lane homogeneity, model resolution — runs unchanged over it.
     *
     * The edge read is the NATIVE sub-issue one (`QueueIssue.parent`), never a
     * prose `Split out of #N` line: the list call already carries it, so the
     * restriction costs no round-trip and cannot disagree with the sort key
     * `effectivePriority` uses.
     *
     * Applied AFTER Stage 1, deliberately: `activeClaims` and `staleClaims`
     * are whole-queue facts the wrapper classifies for `resume`, and
     * filtering before they are collected would hide a dead pass's claim in
     * another lineage.
     *
     * Out-of-lineage candidates are absent from the plan, not `deferred`: a
     * deferral means "considered this pass, not admitted", and a restricted
     * plan did not consider them at all. What was restricted is recorded on
     * the durable artefact (`PlanRecord.lineage`), which is where
     * reproducibility lives.
     */
    lineage?: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Output
// ─────────────────────────────────────────────────────────────────────────────

/** What the orchestrator must DO about a skipped issue. A skip with no action
 *  is a skip that repeats itself on every pass forever. */
export type SkipAction =
    /** Relabel `ready-for-agent` → `ready-for-human`: no agent can land it. */
    | "relabel-human"
    /** Strip the stray `ready-for-agent` from an umbrella. */
    | "strip-ready"
    /** The issue is malformed; send it back for information. */
    | "needs-info"
    /** Its native parent was closed as `not planned`: the work was abandoned.
     *  Close it (`bun run issues:orphans --close`) or re-parent it to a live
     *  umbrella — issue #4105. */
    | "close-orphan"
    /** An unclaimed issue whose local worktree holds unpushed commits and
     *  whose owner is not proven gone (issue #5531): neither adopted nor
     *  picked fresh. The plan names the worktree. */
    | "held-worktree";

/** How much of the tree an issue may touch — the input to disjointness. */
export type BlastRadius =
    /** A `Target files:` section the planner could read. */
    | "declared"
    /** Supplied by the orchestrator via `inferredTargetFiles` — batched like a
     *  declared set, but the train re-checks it against the receipts. */
    | "inferred"
    /** No section at all: the planner will not guess, so the issue runs solo. */
    | "unknown"
    /** A declared `- *`: the issue itself says it touches everything. */
    | "everything";

export interface PlannedIssue {
    number: number;
    title: string;
    /** Branch/commit prefix — `bug` label ⇒ `fix`, everything else ⇒ `feat`. */
    type: "fix" | "feat";
    /** Always present, so the orchestrator cannot omit the `model` parameter and
     *  silently inherit the session's tier. */
    model: string;
    /** Several `model:*` labels — the most capable won; the loop should say so. */
    modelAmbiguity?: string[];
    /** The `area:*` label that routed `model` (issue #7654) — absent when a
     *  `model:*` label or the default decided it. */
    modelRoutedBy?: string;
    hitl: boolean;
    /** The board's `Priority`, when the maintainer set one. Echoed so the plan
     *  says WHY an issue jumped the queue — an unexplained reordering reads as
     *  a planner bug and gets "fixed". */
    priority?: BoardPriority;
    /** The priority the issue actually competed in, echoed ONLY when it DIFFERS
     *  from `priority` — i.e. when the parent PRD moved it, in either
     *  direction (issue #3212, issue #4371). Present means "this did not
     *  compete on its own priority, and here is the value it competed on";
     *  absent means the two agree and there is nothing to explain. The
     *  demotion case is the one that now most needs saying: a `P0` slice
     *  planned at `P1` looks like a planner bug until the priority is on
     *  the row beside it. */
    competedPriority?: BoardPriority;
    /** The issue this one BLOCKS, when `competedPriority` came from it rather than
     *  from a parent PRD (issue #4752): a prerequisite competes in the priority of
     *  the work it holds up. */
    priorityLiftedBy?: number;
    targetFiles: string[];
    blastRadius: BlastRadius;
    /**
     * The lane THIS issue's own `targetFiles` classify to, computed with the
     * EXACT predicate the lane classifier runs against a real diff
     * (`classifyPath`/`laneFor`, `scripts/check-lane.ts`) — never a second,
     * hand-maintained mapping from an `area:*` label. The label is a
     * hypothesis a human wrote before the code existed; this is the
     * authority, and the two are allowed to disagree (issue #2743, closing
     * PRD #2738 § "the issue's area:* label is the hypothesis … the
     * authority stays what the lane classifier derives from the real diff").
     *
     * Determines which OTHER issues may share this batch — see the
     * homogeneity check in `planBatch` — never who reads the batch.
     */
    lane: Lane;
    /** The load its checks will bring, from its Target files (else its
     *  `area:*` label) — issue #12059, ADR 0156 Amendment X. */
    checkCost: IssueCheckCost;
    reason: string;
}

/** One in-flight issue: `files` null = unknown blast radius (issue #6195). */
export interface InFlightIssue {
    number: number;
    files: string[] | null;
    /**
     * Its open PR carries `merge:manual` (issue #9137): only the owner's
     * `bun run merge:manual` lands it, so draining never clears this entry. The
     * PR number, for the dispatcher's line. Absent = the queue or a pass drains it.
     */
    awaitsOwnerPr?: number;
}

/** Open PRs waiting on the owner's hand merge (issue #9137): `merge:manual`. */
export function ownerWaitPrsOf(prs: readonly OpenPrFact[]): Set<number> {
    return new Set(
        prs.filter((p) => p.labels.includes(MANUAL_LABEL)).map((p) => p.number)
    );
}

/** Default for `queuePlan.stalledPrHours` (issue #8258). */
export const DEFAULT_STALLED_PR_HOURS = 6;

/**
 * The stalled-PR threshold from the parsed `tolaria.config.json` (issue
 * #8258): `queuePlan.stalledPrHours`, a positive number; anything else reads
 * as the default.
 */
export function parseStalledPrHours(doc: unknown): number {
    const v = (doc as { queuePlan?: { stalledPrHours?: unknown } } | null)
        ?.queuePlan?.stalledPrHours;
    return typeof v === "number" && Number.isFinite(v) && v > 0
        ? v
        : DEFAULT_STALLED_PR_HOURS;
}

/** What the planner knows of one open issue PR (issue #8258). */
export interface OpenPrFact {
    number: number;
    /** The issue its branch names; null = not an issue PR. */
    issue: number | null;
    labels: string[];
    files: string[];
    /** Latest commit date of the head, ISO; null = unreadable. */
    headCommittedAt: string | null;
}

/** A stalled PR (issue #8258): occupies nothing, is reported instead. */
export interface StalledPr {
    pr: number;
    issue: number;
    hoursStalled: number;
    files: string[];
    /** Candidates whose files overlap it — filled by `planBatch`. */
    overlapping?: number[];
}

const LAND_QUEUE_LABEL = "ready-to-land";
const LAND_FAILED_LABEL = "land-failed";

/**
 * Stalled PRs (issue #8258): an open issue PR whose head has not moved for
 * `hours` and whose issue has no live pass. A `ready-to-land` PR is the merge
 * queue's and never stalls. A `land-failed` one stalls only once NO repair is
 * owed it (issue #10716): `repairOwed` is the set of PR numbers a pass can
 * still be dispatched to repair (`repairDispatchables`); a PR outside it was
 * already tried since its label or is past the repair cap, so nothing works on
 * it and it would occupy its files forever. `repairOwed` absent = unknown, and
 * every `land-failed` PR keeps occupying (fail closed). An unreadable head date
 * is not stalled either. `liveIssues` is the issues a RUN is working
 * (`livePassIssues`) — a claim label alone is not a live pass. ONE authority
 * for `queue:plan` and the dispatcher's `pick`.
 */
export function stalledPrsOf(
    prs: readonly OpenPrFact[],
    liveIssues: ReadonlySet<number>,
    nowIso: string,
    hours: number | undefined,
    repairOwed?: ReadonlySet<number>
): StalledPr[] {
    if (hours === undefined) return [];
    const now = Date.parse(nowIso);
    const out: StalledPr[] = [];
    for (const p of prs) {
        if (p.issue === null || liveIssues.has(p.issue)) continue;
        if (p.labels.includes(LAND_QUEUE_LABEL)) continue;
        if (
            p.labels.includes(LAND_FAILED_LABEL) &&
            (repairOwed === undefined || repairOwed.has(p.number))
        )
            continue;
        const head =
            p.headCommittedAt === null ? NaN : Date.parse(p.headCommittedAt);
        if (!Number.isFinite(head) || !Number.isFinite(now)) continue;
        const age = (now - head) / 3_600_000;
        if (age < hours) continue;
        out.push({
            pr: p.number,
            issue: p.issue,
            hoursStalled: Math.floor(age),
            files: p.files.map(normalizePath),
        });
    }
    return out.sort((a, b) => a.pr - b.pr);
}

/** The first P0 deferred for a reason draining clears (issue #8920): it holds
 *  every slot below P0 until it is admitted. */
export interface PriorityHold {
    number: number;
    /** The holder's own deferral reason. */
    reason: string;
    /** Set for a P1 holder (issue #14058); absent = P0. */
    priority?: "P1";
}

/** The dispatcher's line for a P0 hold (issue #8920), so a quiet
 *  `dispatch: none` with free slots explains itself. */
export function priorityHoldLine(h: PriorityHold): string {
    return `held for ${h.priority ?? "P0"} #${h.number} (${h.reason})`;
}

/** A P0 deferred only by overlap with in-flight PRs that wait on the owner
 *  (issue #9137): its files stay occupied, but it holds no slot — draining
 *  cannot clear it. */
export interface OwnerWaitP0 {
    number: number;
    /** The `merge:manual` PR it waits on. */
    pr: number;
}

/** The dispatcher's line for a P0 behind an owner merge (issue #9137). */
export function ownerWaitLine(w: OwnerWaitP0): string {
    return `P0 #${w.number} waits on owner merge of PR #${w.pr} (${MANUAL_LABEL}) — not holding slots`;
}

/**
 * The dispatcher's lines for a plan that leaves slots idle on purpose: a real
 * P0 hold (issue #8920, only when it emptied the batch — a P0 admitted beside
 * it explains itself) or a P0 waiting on an owner merge (issue #9137), never
 * both. ONE authority, read by `afk-dispatch`.
 */
export function planHoldLines(
    plan: Pick<BatchPlan, "batch" | "priorityHold" | "ownerWaitP0">
): string[] {
    if (plan.priorityHold)
        return plan.batch.length === 0
            ? [priorityHoldLine(plan.priorityHold)]
            : [];
    return plan.ownerWaitP0 ? [ownerWaitLine(plan.ownerWaitP0)] : [];
}

/** One warning line per stalled PR — the plan's and the dispatcher's text. */
export function stalledPrLine(s: {
    pr: number;
    issue: number;
    hoursStalled: number;
    overlapping?: number[];
}): string {
    const n = s.overlapping?.length ?? 0;
    return `stalled PR #${s.pr} (issue #${s.issue}): head unmoved ${s.hoursStalled} h, occupies nothing — ${n} candidate(s) overlap it${n > 0 ? ` (${s.overlapping!.map((x) => `#${x}`).join(", ")})` : ""}`;
}

/**
 * The in-flight set from the claims that are live or hold an open PR
 * (issue #6195). An open PR's changed files are the real blast radius; without
 * one the declared (else inferred) `Target files` stand in; with neither the
 * radius is unknown (`files: null`). The caller passes ONLY claims that are
 * live or have an open PR — a stale or released claim occupies nothing. A
 * claim whose PR is in `stalledPrs` (issue #8258) occupies nothing either. A
 * claim whose PR is in `ownerWaitPrs` (`merge:manual`) is marked
 * `awaitsOwnerPr`.
 */
export function inFlightSet(
    claims: { issue: number; pr: number | null }[],
    prFiles: Record<number, string[]>,
    body: (issue: number) => string,
    inferred: Record<number, string[]> = {},
    stalledPrs: ReadonlySet<number> = new Set(),
    ownerWaitPrs: ReadonlySet<number> = new Set()
): InFlightIssue[] {
    return claims
        .filter(({ pr }) => pr === null || !stalledPrs.has(pr))
        .map(({ issue, pr }): InFlightIssue => {
            const owner =
                pr !== null && ownerWaitPrs.has(pr)
                    ? { awaitsOwnerPr: pr }
                    : {};
            const fromPr = pr === null ? undefined : prFiles[pr];
            if (fromPr && fromPr.length > 0)
                return {
                    number: issue,
                    files: fromPr.map(normalizePath),
                    ...owner,
                };
            const declared = parseTargetFiles(body(issue));
            if (declared !== null)
                return { number: issue, files: declared, ...owner };
            const guess = inferred[issue];
            if (guess && guess.length > 0)
                return {
                    number: issue,
                    files: guess.map(normalizePath),
                    ...owner,
                };
            return { number: issue, files: null, ...owner };
        });
}

export interface DeferredIssue {
    number: number;
    reason: string;
    /** The issue this one overlaps or is blocked by, when there is one. */
    conflictsWith: number | null;
}

export interface SkippedIssue {
    number: number;
    reason: string;
    action: SkipAction;
}

export interface BatchPlan {
    version: 1;
    /**
     * The lane every admitted issue shares — set once, from the first
     * admission (`batch[0].lane`), and `undefined` for an empty batch. A
     * batch is all-`skin`, all-`engine` or all-`full`, never mixed (issue
     * #2743): the orchestrator's payoff for homogeneity — one batch-level
     * `check:ui` for a `skin` batch, none at all for an `engine` one — holds
     * only when EVERY admitted issue's real target files land in the same
     * lane. A `full` batch pays neither of those rules; an issue inside one
     * that itself reaches `src/**` still owes its own per-PR check under
     * `.claude/rules/chrome-debug.md`, unchanged by this field.
     * Under `mixedLanes` it is the first admission's lane only.
     */
    lane?: Lane;
    batch: PlannedIssue[];
    deferred: DeferredIssue[];
    skipped: SkippedIssue[];
    staleClaims: number[];
    /** In-flight issues with an unknown blast radius (issue #6195): a warning,
     *  never a block (issue #8934) — they occupy nothing, and the plan names them. */
    inFlightUnknown?: number[];
    /** Stalled PRs (issue #8258): a warning, never a block — they occupy
     *  nothing. Each names its issue, hours stalled and overlapping candidates. */
    stalledPrs?: Omit<StalledPr, "files">[];
    /** A P0 waiting on in-flight work (issue #8920): every lower priority is
     *  deferred behind it. Absent = no such P0. */
    priorityHold?: PriorityHold;
    /** The first P0 deferred by overlap with `merge:manual` PRs only (issue
     *  #9137): no hold, only its own files reserved. Absent = no such P0. */
    ownerWaitP0?: OwnerWaitP0;
    /**
     * Issues held by a claim the planner judged LIVE — `in-progress`, not
     * stale, and not a PRD umbrella (which is skipped before the claim branch
     * is ever reached).
     *
     * The complement of `staleClaims` within the claimed set, and the input to
     * the wrapper's claim classification. It is reported rather than
     * re-derived because the wrapper's first cut recomputed it from the raw labels, which
     * is the same decision spelled a second way — and spelled slightly wrong:
     * it had no way to know the planner had already classified a claimed
     * umbrella as `skipped`.
     */
    activeClaims: number[];
    /**
     * Dead passes' claims for the next pass to RESUME before it starts
     * anything new (issue #4763, issue #5174) — set by the wrapper from the
     * liveness classifier,
     * never by `planBatch` (which holds no process evidence). The dispatcher
     * takes `resume[0]` over `batch[0]`.
     */
    resume?: ResumeItem[];
    /**
     * PRs labelled `land-failed` (issue #5469) — the FIRST
     * pick, ahead of `resume` and `batch`: a red landing is work already
     * reviewed and one fix away from merging. Set by the wrapper from one
     * `gh pr list --label land-failed`; the dispatcher takes `repair[0]` first.
     */
    repair?: RepairItem[];
    /**
     * Parked PRs whose issue the owner holds (`ready-for-human`, issue #7646):
     * listed with the hand-back age, never a pick.
     */
    ownerParked?: OwnerParkedItem[];
    /**
     * Open `docs/*` PRs that never reached the merge queue (issue #11700):
     * listed with their recovery command, never a pick — a docs PR has no
     * claim for the resume reading to find.
     */
    unqueued?: UnqueuedDocsPrItem[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Plan artefact — the durable record `queue:plan` writes to
// `.claude/telemetry/plans/` (issue #2518).
//
// Nothing recorded which plan a pick came from — a hand-picked batch was
// indistinguishable from a planned one, after the fact. This record names
// the session and carries the admitted batch (with the priority read for each
// issue, already on `PlannedIssue.priority`) and the `--lineage` restriction,
// so a later reader can tell whether a picked issue was actually in it.
//
// `buildPlanRecord` is pure — same discipline as `planBatch` itself. The
// actual filesystem write, the session id and the wall clock are the
// wrapper's job (`scripts/queue-plan.ts`).
// ─────────────────────────────────────────────────────────────────────────────

export interface PlanRecord {
    version: 1;
    /** The orchestrator's Claude Code session id. Empty string when the
     *  environment carries none — never guessed or invented, so an absent
     *  session reads as exactly that on a later audit, not as a fabricated
     *  join key that happens to never match. */
    session: string;
    /** Injected, never read from the clock — same discipline as
     *  `PlanConfig.now`, and in fact the SAME value: the record describes
     *  the plan built at that instant. */
    ts: string;
    /** True when this plan was built with `--no-priority`: the batch order
     *  is the queue's default order, not the board's, and a later reader
     *  must not mistake it for a prioritised plan. */
    noPriority: boolean;
    /** The umbrella `--lineage <N>` scoped this plan to, or `null` for an
     *  unrestricted pass (issue #2327). On the RECORD and not on `BatchPlan`
     *  deliberately: stdout's schema is what `/next-ticket` and `afk-dispatch`
     *  parse and it stays byte-identical, while the durable artefact is where
     *  "which candidate set produced this batch" has to be legible — without
     *  it a scoped plan is indistinguishable, after the fact, from a whole-queue
     *  one that happened to return the same issues. */
    lineage: number | null;
    plan: BatchPlan;
}

/**
 * Build the durable plan artefact for one `queue:plan` run.
 *
 * Pure: given the plan already produced, the session id and clock reading the
 * wrapper resolved, and whether `--no-priority` was passed, this only shapes
 * the record — it performs no I/O and makes no decision `planBatch` did not
 * already make.
 */
export function buildPlanRecord(
    plan: BatchPlan,
    session: string,
    now: string,
    noPriority: boolean,
    lineage: number | null = null
): PlanRecord {
    return { version: 1, session, ts: now, noPriority, lineage, plan };
}

/**
 * Filename for the plan artefact: `<session>-<epoch-ms>.json`.
 *
 * Sortable and joinable by session in one shot — a reader globs
 * `<session>-*.json` and a lexicographic sort of same-width epoch
 * milliseconds is a chronological sort too, so "the latest plan for this
 * session" is `sort | tail -1` with no JSON parsing required to find it.
 *
 * `session` empty (no session in the environment) falls back to `"unknown"`
 * rather than producing a bare `-<ts>.json`, which would glob-match every
 * session's lookup equally and defeat the join.
 */
export function planFilename(session: string, nowIso: string): string {
    const safeSession = session.trim() === "" ? "unknown" : session.trim();
    return `${safeSession}-${Date.parse(nowIso)}.json`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Defaults
// ─────────────────────────────────────────────────────────────────────────────

/** Hand-written registration points every ticket appends to. Kept short and
 *  explicit: an over-broad list would hide a genuine semantic collision. */
export const REGISTRATION_POINTS = [
    "convex/cards/index.ts",
    "convex/gre/serialize.ts",
];

/** The shared files that are not an edge: the registration points above, and
 *  every path a merge driver absorbs — read from the artefact registry, so the
 *  planner, `.gitattributes` and the registry classify each artefact ONE way
 *  (issue #6648; `data/card-index.json` was append-only here, immune-by-shape
 *  there, and driverless in `.gitattributes`). */
export const DEFAULT_APPEND_ONLY_PATHS = [
    ...REGISTRATION_POINTS,
    ...MERGE_ABSORBED_PATHS,
];

/** Implement tiers, weakest to strongest. An issue carrying several `model:*`
 *  labels resolves to the most capable — under-powering a ticket is the more
 *  expensive mistake, since a wrong abstraction survives review. */
const MODEL_RANK = ["haiku", "sonnet", "opus", "fable"];

// ─────────────────────────────────────────────────────────────────────────────
// Small helpers
// ─────────────────────────────────────────────────────────────────────────────

const labelNames = (issue: QueueIssue): string[] =>
    issue.labels.map((l) => l.name);

/** Membership, never a position lookup — see the header comment. */
const hasLabel = (issue: QueueIssue, name: string): boolean =>
    labelNames(issue).includes(name);

/** A child inherits its parent's queue position, not its own creation date, so
 *  an old umbrella's slices drain before a newer standalone issue. The key is
 *  the parent's NUMBER: issue numbers are monotonic in creation time, and the
 *  list payload's `parent` object carries no date at all. */
const lineage = (issue: QueueIssue): number =>
    issue.parent?.number ?? issue.number;

function hoursBetween(fromIso: string, toIso: string): number {
    return (Date.parse(toIso) - Date.parse(fromIso)) / 3_600_000;
}

/**
 * A claim nobody is working: no open PR for the issue and no activity on it
 * for longer than `staleClaimHours`. ONE definition, read by the planner
 * (which defers such an issue and excludes it from `activeClaims`) and by
 * its wrapper's in-flight set — two spellings of "stale" would let them
 * disagree.
 */
export function isStaleClaim(
    issue: { number: number; updatedAt: string },
    issuesWithOpenPr: number[],
    nowIso: string,
    staleClaimHours: number
): boolean {
    return (
        !issuesWithOpenPr.includes(issue.number) &&
        hoursBetween(issue.updatedAt, nowIso) > staleClaimHours
    );
}

/**
 * The repo root, as a normalized path. A `Target files` list of `- *` — the
 * "this touches everything" the intake skills document — normalizes to this and
 * collides with every path there is.
 */
export const EVERYTHING = "";

/** Strip decoration so a glob and a path underneath it compare equal. */
export function normalizePath(raw: string): string {
    const path = raw
        .trim()
        .replace(/^[-*]\s+/, "")
        .replace(/`/g, "")
        .trim()
        .replace(/\/\*\*$/, "")
        .replace(/\/\*$/, "")
        .replace(/\/+$/, "");
    // A bare `*` survived every strip above and then collided with NOTHING,
    // so an issue declaring the whole repo batched happily beside all of them.
    return path === "*" || path === "**" ? EVERYTHING : path;
}

/** Two paths collide when either contains the other. */
export function pathsOverlap(a: string, b: string): boolean {
    if (a === EVERYTHING || b === EVERYTHING) return true;
    return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

/**
 * Is `path` the append-only registration point `point`, or something inside it?
 *
 * **Directional on purpose, unlike `pathsOverlap`.** The append-only exclusion
 * asks "may I ignore this path when checking disjointness", and a DIRECTORY that
 * merely happens to contain a registration point is not itself append-only.
 * Using symmetric containment here means a broad declaration silently excludes
 * itself from every conflict check: `convex/gre/**` contains
 * `convex/gre/serialize.ts`, so the whole engine directory was dropped from
 * `comparable` and the issue looked conflict-free with everything. Observed on
 * the live queue — two issues that both edit `convex/gre/state.ts` were batched
 * together, which is the one wrong answer the fan-out cannot survive.
 */
export function isAppendOnlyPath(path: string, point: string): boolean {
    return path === point || path.startsWith(`${point}/`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Body parsing
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Read the `Target files` section, in either form the queue contains — the
 * `## Target files` heading and the Agent Brief template's `**Target files:**`
 * label (issue #3535). `targetFilesSection` is the single authority on which
 * forms are accepted; this reader only turns the section's lines into paths.
 *
 * Returns `null` when the section is absent — which is NOT the same as an empty
 * list. The planner does not infer a file set from prose: inference is a
 * judgment call, and a wrong guess parallelizes two issues that collide. An
 * absent section means "unknown", and unknown runs solo.
 *
 * **A label with no list items under it is absent too.** The section is there,
 * but it declares nothing, and an empty DECLARED set is the one answer that is
 * actively wrong: it reads as "this issue touches no file", which overlaps
 * nothing and batches happily beside everything.
 */
export function parseTargetFiles(body: string): string[] | null {
    const section = targetFilesSection(body);
    if (section === null) return null;

    const items: string[] = [];
    for (const line of section) {
        const trimmed = line.trim();
        if (trimmed === "") continue;
        if (isTargetFilesItem(trimmed)) {
            items.push(normalizePath(trimmed));
            continue;
        }
        // Prose. Before the list it is the section's preamble; after the list it
        // is the template's explanatory paragraph, and the list is over.
        if (items.length > 0) break;
    }
    return items.length > 0 ? items : null;
}

/**
 * Read every issue this one declares a dependency on.
 *
 * Re-exported from `./queue-lint`, which is where it moved when the lint grew
 * the `dependency-parity` rule (issue #3794): the parity rule compares the
 * body's dependency set against the NATIVE blocked-by edges, and it has to be
 * the planner's own reader that computes the first half of that comparison. A
 * second regex agreeing with this one today is how they disagree tomorrow —
 * and the copy the three intake skills carried did exactly that, matching the
 * `## Blocked by` section and ignoring the inline keyword form entirely.
 *
 * Importers keep reaching for it here; the planner is still its loudest
 * consumer and the module it reads as belonging to.
 */
export { parseDependencies };

const isHitl = (body: string): boolean => /⚠️\s*HITL|\bHITL\b/.test(body);

// ─────────────────────────────────────────────────────────────────────────────
// Well-formedness
//
// The rules themselves live in `queue-lint.ts` — one authority, called both at
// intake (before an issue is published) and here (before it is admitted). The
// planner used to carry a second copy of the unmergeable-work checks; two
// copies of a rule is how they drift, and the drift is invisible because each
// copy looks correct in its own file.
//
// This maps a blocking finding to the action the orchestrator must take. The
// mapping is here rather than in the lint because "what to do about it" is the
// LOOP's concern — the lint's job is to say what is wrong, and intake acts on
// the same findings differently (it sends them back to the author).
// ─────────────────────────────────────────────────────────────────────────────

function lintAction(blocking: Finding[]): SkipAction {
    if (blocking.some((f) => f.rule.startsWith("unmergeable"))) {
        return "relabel-human";
    }
    if (blocking.some((f) => f.rule === "prd-with-ready-for-agent")) {
        return "strip-ready";
    }
    return "needs-info";
}

// ─────────────────────────────────────────────────────────────────────────────
// Model routing
// ─────────────────────────────────────────────────────────────────────────────

/** The most capable of several tiers, by `MODEL_RANK`. */
const strongest = (tiers: string[]): string =>
    [...tiers].sort((a, b) => MODEL_RANK.indexOf(a) - MODEL_RANK.indexOf(b))[
        tiers.length - 1
    ];

/**
 * `tolaria.config.json` `modelRouting.areas` (issue #7654): `area:*` label →
 * tier. Absent block → no area routing; a malformed one throws — a table that
 * silently routed nothing would put Bot work back on the default tier, the
 * incident it exists for.
 */
export function parseAreaModels(doc: unknown): Record<string, string> {
    const routing = (doc as { modelRouting?: unknown } | null)?.modelRouting;
    if (routing === undefined) return {};
    const areas = (routing as { areas?: unknown } | null)?.areas;
    if (!areas || typeof areas !== "object" || Array.isArray(areas))
        throw new Error(
            "tolaria.config.json: modelRouting.areas must be an object"
        );
    const out: Record<string, string> = {};
    for (const [label, tier] of Object.entries(areas)) {
        if (!label.startsWith("area:"))
            throw new Error(
                `tolaria.config.json: modelRouting.areas key ${JSON.stringify(label)} is not an area:* label`
            );
        if (typeof tier !== "string" || !MODEL_RANK.includes(tier))
            throw new Error(
                `tolaria.config.json: modelRouting.areas[${JSON.stringify(label)}] must be one of ${MODEL_RANK.join(", ")}`
            );
        out[label] = tier;
    }
    return out;
}

/**
 * The implement tier: a `model:*` label wins (several → the most capable,
 * reported as ambiguity); else an `area:*` label routed by
 * `config.areaModels` (several → the most capable, `routedBy` naming it);
 * else `config.defaultImplModel`.
 */
export function resolveModel(
    issue: QueueIssue,
    config: PlanConfig
): { model: string; ambiguity?: string[]; routedBy?: string } {
    const declared = labelNames(issue)
        .filter((n) => n.startsWith("model:"))
        .map((n) => n.slice("model:".length));

    if (declared.length === 1) return { model: declared[0] };
    if (declared.length > 1)
        return { model: strongest(declared), ambiguity: declared };

    const routed = labelNames(issue).filter(
        (n) => config.areaModels?.[n] !== undefined
    );
    if (routed.length === 0) return { model: config.defaultImplModel };
    const model = strongest(routed.map((n) => config.areaModels![n]));
    const routedBy = routed.find((n) => config.areaModels![n] === model)!;
    return { model, routedBy };
}

// ─────────────────────────────────────────────────────────────────────────────
// The plan
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Plan one fan-out batch.
 *
 * Stage 1 (no bodies): classify and order the whole snapshot. Stage 2 (one body
 * per candidate, top-down, only while the batch has room): unmergeability,
 * dependencies, disjointness.
 */
export function planBatch(
    issues: QueueIssue[],
    config: PlanConfig,
    port: QueuePort
): BatchPlan {
    const appendOnly = (
        config.appendOnlyPaths ?? DEFAULT_APPEND_ONLY_PATHS
    ).map(normalizePath);

    const batch: PlannedIssue[] = [];
    const deferred: DeferredIssue[] = [];
    const skipped: SkippedIssue[] = [];
    const staleClaims: number[] = [];
    const activeClaims: number[] = [];

    // Occupied files (issue #6195): append-only paths stay excluded, as in the
    // within-plan check.
    const occupied = (config.inFlight ?? [])
        .filter((f) => f.files !== null)
        .map((f) => ({
            number: f.number,
            awaitsOwnerPr: f.awaitsOwnerPr,
            files: f.files!.filter(
                (p) => !appendOnly.some((a) => isAppendOnlyPath(p, a))
            ),
        }));
    // Files a higher priority waits on (issue #6897), filled as candidates are
    // deferred for in-flight overlap, in plan order. `all` is a P0's hold
    // (issue #8920): every slot, not only its files.
    const reserved: {
        number: number;
        rank: number;
        files: string[];
        all: boolean;
    }[] = [];
    let priorityHold: PriorityHold | undefined;
    let ownerWaitP0: OwnerWaitP0 | undefined;
    const stalledOverlap = new Map<number, Set<number>>();
    const inFlightUnknown = (config.inFlight ?? [])
        .filter((f) => f.files === null)
        .map((f) => f.number)
        .sort((x, y) => x - y);

    // ── Stage 1: eligibility ────────────────────────────────────────────────
    const eligible: QueueIssue[] = [];

    for (const issue of issues) {
        if (hasLabel(issue, "prd")) {
            // An umbrella is a spec, not a work item. Left alone it is skipped
            // on every pass forever AND permanently falsifies the loop's stop
            // condition — it is never `in-progress`, so "no unclaimed
            // ready-for-agent issues" never becomes true.
            skipped.push({
                number: issue.number,
                reason: "PRD — a spec umbrella, not a work item; the `ready-for-agent` label on it is a data defect",
                action: "strip-ready",
            });
            continue;
        }

        if (hasLabel(issue, "in-progress")) {
            const stale = isStaleClaim(
                issue,
                port.issuesWithOpenPr,
                config.now,
                config.staleClaimHours
            );
            if (stale) {
                staleClaims.push(issue.number);
                deferred.push({
                    number: issue.number,
                    reason: "stale claim — release it, then it is reselectable on a later pass",
                    conflictsWith: null,
                });
            } else {
                activeClaims.push(issue.number);
                deferred.push({
                    number: issue.number,
                    reason: "claimed by another session",
                    conflictsWith: null,
                });
            }
            continue;
        }

        if (issue.assignees.length > 0) {
            deferred.push({
                number: issue.number,
                reason: "assigned — someone is working it",
                conflictsWith: null,
            });
            continue;
        }

        eligible.push(issue);
    }

    // ── Lineage restriction (issue #2327) ───────────────────────────────────
    // Scope the candidate set to one umbrella's own children, and change
    // NOTHING else: the sort below, the dependency scan, the disjointness rule
    // and the model resolution all run over this set exactly as they run over
    // the whole queue. See `PlanConfig.lineage` for why it lands here and not
    // before the claim classification above.
    const candidates =
        config.lineage == null
            ? eligible
            : eligible.filter(
                  (issue) => issue.parent?.number === config.lineage
              );

    // ── Stage 1: order ──────────────────────────────────────────────────────
    // Priority first, then standalone-before-slice, then own priority,
    // then bugs, then oldest LINEAGE, then the issue's own number so the order
    // is total (a comparator with ties is not reproducible).
    //
    // Priority is the ZEROTH key, above `bug`, and that is the whole point: it
    // is the maintainer's live override, the one input whose criteria change
    // week to week. A P2 outranking an unprioritized `bug` is correct — the
    // human looked at the board and said so. Every key below it is a default
    // for the issues nobody has ruled on, which is the vast majority.
    //
    // The priority is the parent PRD's (`effectivePriority`, issue #3212, issue
    // #4371): a P0 umbrella closes only when its last child does, so its
    // children clear before any P1 starts — and a child's own value never
    // moves the priority, because the umbrella is the ruling that gets maintained
    // and a per-slice `Priority` is the one that rots.
    //
    // The three keys, in the order the maintainer enumerated them (issue
    // #4371): no PRD + `P0` · PRD `P0` + `P0` · PRD `P0` + anything weaker ·
    // `P1` with no PRD · PRD `P1` + … `priorityIsInherited` is what separates the
    // first two, and own priority is what orders the slices inside one
    // umbrella's turn. `bug` sits below all three — it is the default for what
    // nobody ruled on, and a ruling outranks a default.
    //
    // A BLOCKER competes in the priority of what it blocks (issue #4752), when
    // that is stronger than its own: a P0 issue waiting on an
    // unprioritized prerequisite would otherwise wait behind every
    // P1, and "no P1 until every P0 is done" would be false. The edges are
    // Stage-2 data (one read per candidate), so the lift is discovered where
    // they are read — the blocked issue's deferral below — and the rest of the
    // order is re-sorted then. Every issue is visited once, so a cycle
    // terminates; a lifted blocker's own blockers lift in turn, transitively.
    const lifted = new Map<number, { priority: BoardPriority; by: number }>();
    const priorityCompetedAt = (issue: QueueIssue): BoardPriority | null => {
        const base = effectivePriority(issue, port.priority);
        const lift = lifted.get(issue.number)?.priority ?? null;
        return priorityRank(lift) < priorityRank(base) ? lift : base;
    };
    const competedRank = (issue: QueueIssue): number =>
        priorityRank(priorityCompetedAt(issue));
    const inherited = (issue: QueueIssue): number =>
        priorityIsInherited(issue, port.priority) ? 1 : 0;
    const own = (issue: QueueIssue): number =>
        priorityRank(port.priority[issue.number]);
    const order = (a: QueueIssue, b: QueueIssue): number => {
        const rankDelta = competedRank(a) - competedRank(b);
        if (rankDelta !== 0) return rankDelta;
        const inheritedDelta = inherited(a) - inherited(b);
        if (inheritedDelta !== 0) return inheritedDelta;
        const ownDelta = own(a) - own(b);
        if (ownDelta !== 0) return ownDelta;
        const bugA = hasLabel(a, "bug") ? 0 : 1;
        const bugB = hasLabel(b, "bug") ? 0 : 1;
        if (bugA !== bugB) return bugA - bugB;
        const lineageDelta = lineage(a) - lineage(b);
        if (lineageDelta !== 0) return lineageDelta;
        return a.number - b.number;
    };
    candidates.sort(order);

    // A P0 deferred for a reason draining clears reserves EVERYTHING below P0
    // (issue #8920). Left to the file rule, a no-files or `*` P0 reserved
    // nothing and a declared one only its files, so in a busy queue — where
    // something is always in flight — the lower priorities kept every slot and the
    // P0 starved overnight. Deferrals draining cannot clear (a `Blocked by`
    // edge, a claim, HITL, lint) never call this: they must not freeze the
    // queue. Returns whether the hold was taken.
    //
    // A P1 does the same (issue #14058): with an unknown blast radius it runs
    // solo, so something in flight deferred it, and P2/P3 issues kept every
    // slot while eight Health reds waited. The reservation is below ITS priority
    // (`r.rank < competedRank(issue)`), so another P1 with disjoint files is still admitted.
    const holdLowerPriorities = (
        issue: QueueIssue,
        reason: string,
        unknownRadius = false
    ): boolean => {
        // Only an unknown blast radius holds from P1: a declared or `*` P1
        // reserves its own files as before.
        const p1 = unknownRadius && competedRank(issue) === priorityRank("P1");
        if (competedRank(issue) !== priorityRank("P0") && !p1) return false;
        reserved.push({
            number: issue.number,
            rank: competedRank(issue),
            files: [],
            all: true,
        });
        priorityHold ??= {
            number: issue.number,
            reason,
            ...(p1 ? { priority: "P1" as const } : {}),
        };
        return true;
    };

    // ── Stage 2: admission ──────────────────────────────────────────────────
    /** Set once a solo issue is admitted: nothing else may join it. */
    let closed = false;

    for (let at = 0; at < candidates.length; at++) {
        const issue = candidates[at];
        if (batch.length >= config.batchCap) {
            deferred.push({
                number: issue.number,
                reason: "batch is full",
                conflictsWith: null,
            });
            continue;
        }
        if (closed) {
            deferred.push({
                number: issue.number,
                reason: `batch closed — #${batch[0].number} runs solo`,
                conflictsWith: batch[0].number,
            });
            continue;
        }

        // Orphan refusal (issue #4105). An open child of a parent closed as
        // `not planned` is ABANDONED work — after the `/audit-tracker` fix a
        // tracker with live slices stays OPEN as a retired umbrella, so this
        // shape no longer overlaps with "survivor slice". Issue #3016 is the
        // case that paid for it: `ready-for-agent`, on the board, picked by a
        // session, and obsolete.
        //
        // SKIPPED, not deferred, and it names its exit: a deferral repeats
        // itself on every pass forever, which is precisely the state #3016 sat
        // in. The parent's `stateReason` is the one field the cheap Stage-1
        // list does not carry, so it costs ONE detail fetch — and only for a
        // candidate whose parent is already known CLOSED from that list.
        // The refusal is decided on lineage alone, so it never pays for the
        // orphan's own body — and the WRAPPER's `issueDetail` cache collapses
        // a whole abandoned epic's children into one parent read.
        if (issue.parent != null && issue.parent.state === "CLOSED") {
            const parentDetail = port.issueDetail(issue.parent.number);
            if (
                parentIsAbandoned({
                    state: parentDetail.state,
                    stateReason: parentDetail.stateReason,
                })
            ) {
                skipped.push({
                    number: issue.number,
                    reason: `orphan — its native parent #${issue.parent.number} is closed as \`not planned\`, so this work was abandoned, not moved (issue #4105). Close it (\`bun run issues:orphans --close\`) or re-parent it to a live umbrella`,
                    action: "close-orphan",
                });
                continue;
            }
        }

        const detail = port.issueDetail(issue.number);
        const declaredFiles = parseTargetFiles(detail.body);
        const inferredFiles = config.inferredTargetFiles?.[issue.number];

        // A declaration always wins over an override: the issue's own
        // `Target files:` section is the authoritative statement, and letting a
        // guess quietly overrule it would make the plan depend on which of two
        // sources the reader happened to trust.
        let blastRadius: BlastRadius;
        let targetFiles: string[];
        if (declaredFiles !== null) {
            // `normalizePath` maps a bare `*` to `EVERYTHING` (the empty repo
            // root), so this reads the NORMALIZED marker. Matching the raw `"*"`
            // here is what broke when normalization learned about it — and the
            // failure was silent: the issue kept a `declared` radius and stopped
            // announcing that it touches the whole repo.
            blastRadius = declaredFiles.includes(EVERYTHING)
                ? "everything"
                : "declared";
            targetFiles = declaredFiles;
        } else if (inferredFiles && inferredFiles.length > 0) {
            blastRadius = "inferred";
            targetFiles = inferredFiles.map(normalizePath);
        } else {
            blastRadius = "unknown";
            targetFiles = [];
        }
        const batchable =
            blastRadius === "declared" || blastRadius === "inferred";

        // Lane (issue #2743). Computed from the real `targetFiles` with the
        // SAME predicate the lane classifier runs against an actual diff — never
        // from the issue's `area:*` label, which this function never reads.
        // `unknown` (targetFiles === []) and `everything` (targetFiles ===
        // [EVERYTHING], and `classifyPath("")` is unrecognised) both feed
        // `laneFor` an input that resolves to `full` on its own fail-closed
        // terms, which is also the right answer: both are already solo
        // (`!batchable` below), so their lane never has to coexist with
        // anything else's.
        const lane: Lane = laneFor(targetFiles.map(classifyPath));

        // Well-formedness (issue #2188). The lint runs at both ends of the
        // queue's life: intake calls it before publishing, and the planner
        // calls it here so a pre-existing defect cannot poison a batch.
        //
        // It is the SINGLE authority on what makes an issue unworkable — the
        // planner used to carry its own copy of the unmergeable-work rules, and
        // two copies of a rule is how they drift. Only BLOCKING findings keep
        // an issue out: measured against the live queue, the advisory ones (no
        // declared target files, no acceptance criteria) describe 66 and 44 of
        // 100 issues respectively, and a planner that refused those would be an
        // outage, not a gate.
        // ONE REST round-trip per Stage-2 candidate (issue #3794), read here
        // so both consumers below share it: the lint's parity rule and the
        // dependency check. Reading it twice would double the planner's most
        // expensive per-candidate cost for nothing.
        const nativeBlockedBy = port.nativeBlockedBy(issue.number);

        const lintFindings = lintIssue(
            {
                number: issue.number,
                title: issue.title,
                labels: labelNames(issue),
                parentNumber: issue.parent?.number ?? null,
                blockedByNative: nativeBlockedBy,
                body: detail.body,
            },
            { readTokenScopes: port.tokenScopes }
        );
        // `no-target-files` blocks at intake (issue #8406) but is the planner's
        // own call: an unknown radius is admitted solo, never skipped — a
        // skip would send every undeclared issue in the backlog to needs-info.
        const lintBlockers = lintFindings.filter(
            (f) => f.severity === "blocking" && f.rule !== "no-target-files"
        );
        if (lintBlockers.length > 0) {
            skipped.push({
                number: issue.number,
                reason: lintBlockers
                    .map((f) => `${f.rule}: ${f.message}`)
                    .join("; "),
                action: lintAction(lintBlockers),
            });
            continue;
        }

        if (config.excludeHitl && isHitl(detail.body)) {
            deferred.push({
                number: issue.number,
                reason: "HITL — needs a human before it merges, so an unattended run never considers it",
                conflictsWith: null,
            });
            continue;
        }

        // The UNION of the two stores, never one of them (issue #3794). A
        // native-only edge used to be invisible here, so the planner admitted
        // the issue and the session discovered the unmerged prerequisite by
        // bouncing off it; a body-only edge is invisible on the board. Until
        // the parity rule has driven the disagreement to zero the planner
        // treats either declaration as binding — deferring an issue that was
        // going to block anyway costs one pass, admitting it costs a session.
        const blockers = [
            ...new Set([
                ...parseDependencies(detail.body, issue.number),
                ...nativeBlockedBy.filter((n) => n !== issue.number),
            ]),
        ].sort((a, b) => a - b);
        const openBlocker = blockers.find(
            (n) => port.issueDetail(n).state === "OPEN"
        );
        if (openBlocker !== undefined) {
            const blocking = priorityCompetedAt(issue);
            const pending = candidates.slice(at + 1);
            let moved = false;
            for (const waiting of pending) {
                if (!blockers.includes(waiting.number)) continue;
                if (priorityRank(blocking) >= competedRank(waiting)) continue;
                lifted.set(waiting.number, {
                    priority: blocking as BoardPriority,
                    by: issue.number,
                });
                moved = true;
            }
            if (moved)
                candidates.splice(
                    at + 1,
                    pending.length,
                    ...pending.sort(order)
                );
            deferred.push({
                number: issue.number,
                reason: `blocked by #${openBlocker}`,
                conflictsWith: openBlocker,
            });
            continue;
        }

        // No place for it this run (issue #13902): deferred before the checks
        // below, which would hold files or slots for it (issue #14282).
        const noPlace = config.placeRefusal?.(issue) ?? null;
        if (noPlace !== null) {
            deferred.push({
                number: issue.number,
                reason: noPlace,
                conflictsWith: null,
            });
            continue;
        }

        const comparable = targetFiles.filter(
            (p) => !appendOnly.some((a) => isAppendOnlyPath(p, a))
        );

        // Candidates overlapping a stalled PR (issue #8258) are counted for the
        // warning; the PR occupies nothing, so nothing is deferred for it.
        for (const st of config.stalledPrs ?? [])
            if (
                st.issue !== issue.number &&
                st.files.some((a) => comparable.some((c) => pathsOverlap(a, c)))
            ) {
                const set = stalledOverlap.get(st.pr) ?? new Set<number>();
                set.add(issue.number);
                stalledOverlap.set(st.pr, set);
            }

        // An unknown candidate runs solo against the in-flight set too (issue
        // #8406): the within-batch rule below sees an empty batch when the
        // dispatcher fills one slot at a time, so it never fires. This defers
        // only THAT candidate. The reverse direction, an in-flight entry with
        // `files: null` holding every other candidate, is gone (issue #8934):
        // what the planner cannot classify blocks nothing — on 2026-11-08 one
        // such claim idled the whole queue for ~7 h. It is named in
        // `inFlightUnknown` as a warning. The issue's own entry (a repair pick)
        // is exempt, as from overlap.
        const othersInFlight = (config.inFlight ?? []).filter(
            (f) => f.number !== issue.number
        );
        if (blastRadius === "unknown" && othersInFlight.length > 0) {
            // As in the overlap rule below (issue #9137): an entry that waits
            // on the owner (`merge:manual`) is not cleared by draining, so a P0
            // behind ONLY such entries is deferred without a hold — else one
            // owner-wait PR idles every slot below P0 until the owner merges
            // (issue #13719: PR #13405 held the queue behind P0 #13678).
            const drainable = othersInFlight.find(
                (f) => f.awaitsOwnerPr === undefined
            );
            const blocker = drainable ?? othersInFlight[0];
            const reason = `no declared target files and none inferred — an unknown blast radius runs solo, and #${blocker.number} is in flight`;
            if (drainable !== undefined)
                holdLowerPriorities(issue, reason, true);
            else if (competedRank(issue) === priorityRank("P0"))
                ownerWaitP0 ??= {
                    number: issue.number,
                    pr: blocker.awaitsOwnerPr!,
                };
            deferred.push({
                number: issue.number,
                reason,
                conflictsWith: blocker.number,
            });
            continue;
        }

        // In-flight overlap (issue #6195). A repair pick is never deferred by
        // its own PR: the issue's own entry occupies nothing against itself.
        const busyAll = occupied.filter(
            (f) =>
                f.number !== issue.number &&
                f.files.some((a) => comparable.some((c) => pathsOverlap(a, c)))
        );
        // Draining clears no entry that waits on the owner (issue #9137): a P0
        // behind ONLY such entries takes no hold. One drainable overlap keeps it.
        const drainable = busyAll.find((f) => f.awaitsOwnerPr === undefined);
        const busy = drainable ?? busyAll[0];
        if (busy) {
            // The deferred issue keeps its files (issue #6897): left free, the
            // slot goes to a lower priority on the same hot file, whose PR then
            // occupies it for the whole queue wait — and the next one after.
            // A `*` radius reserves nothing below P0: it would hold the whole
            // repo. A P0 holds every slot whatever its radius (issue #8920).
            const reason = `target files overlap in-flight #${busy.number}`;
            const ownerOnly = drainable === undefined;
            if (ownerOnly && competedRank(issue) === priorityRank("P0"))
                ownerWaitP0 ??= {
                    number: issue.number,
                    pr: busy.awaitsOwnerPr!,
                };
            if (
                !(ownerOnly ? false : holdLowerPriorities(issue, reason)) &&
                batchable
            )
                reserved.push({
                    number: issue.number,
                    rank: competedRank(issue),
                    files: comparable,
                    all: false,
                });
            deferred.push({
                number: issue.number,
                reason,
                conflictsWith: busy.number,
            });
            continue;
        }

        // Priority reservation (issue #6897): a strictly higher priority waiting
        // on these files gets them first. An unknown or `*` radius overlaps
        // every reservation, so it waits while any higher priority does — bounded
        // by the in-flight PR's life, which is the point. An equal priority keeps
        // the order it already has; a repair (its own PR in flight) already
        // holds its files, so deferring it frees nothing — and holding it
        // behind a P0's drain would deadlock the drain (issue #8920).
        const touchesAll =
            blastRadius === "unknown" || blastRadius === "everything";
        const repairing = (config.inFlight ?? []).some(
            (f) => f.number === issue.number
        );
        const holder =
            !repairing &&
            reserved.find(
                (r) =>
                    r.rank < competedRank(issue) &&
                    (r.all ||
                        touchesAll ||
                        r.files.some((a) =>
                            comparable.some((c) => pathsOverlap(a, c))
                        ))
            );
        if (holder) {
            deferred.push({
                number: issue.number,
                reason: holder.all
                    ? `every slot reserved by higher-priority #${holder.number} — a waiting P0 or P1 drains the in-flight set first`
                    : `target files reserved by higher-priority #${holder.number}`,
                conflictsWith: holder.number,
            });
            continue;
        }

        if (batch.length > 0) {
            if (!batchable) {
                const reason =
                    blastRadius === "unknown"
                        ? "no declared target files and none inferred — an unknown blast radius overlaps everything, so it runs solo"
                        : "declares `*` — it runs solo";
                holdLowerPriorities(issue, reason, blastRadius === "unknown");
                deferred.push({
                    number: issue.number,
                    reason,
                    conflictsWith: batch[0].number,
                });
                continue;
            }

            // Lane homogeneity (issue #2743). A batch is all-skin, all-engine,
            // all-docs or all-full — the reason lives on `BatchPlan.lane`
            // above. Nothing here enumerates the lanes: it is a plain equality
            // against the batch's first admitted lane, so a lane added to
            // `check-lane.ts` becomes another homogeneity class for free. This
            // is what makes a `area:ui-ux`-labelled issue whose declared
            // files actually reach `convex/**` harmless rather than
            // corrupting: it computes `full` on its own real target files (see
            // `lane` above, which never reads the label) and simply cannot
            // join a `skin` batch — it is deferred here like any other
            // cross-lane candidate, and every OTHER issue in the batch is
            // admitted or deferred exactly as if the mislabelled one had
            // never been in the queue (acceptance criterion 2).
            if (!config.mixedLanes && batch[0].lane !== lane) {
                const reason = `lane mismatch — batch is ${batch[0].lane} (from #${batch[0].number}), this issue's target files land in ${lane}`;
                holdLowerPriorities(issue, reason);
                deferred.push({
                    number: issue.number,
                    reason,
                    conflictsWith: batch[0].number,
                });
                continue;
            }

            const clash = batch.find((admitted) =>
                admitted.targetFiles.some((a) =>
                    comparable.some((c) => pathsOverlap(a, c))
                )
            );
            if (clash) {
                const reason = `target files overlap #${clash.number}`;
                holdLowerPriorities(issue, reason);
                deferred.push({
                    number: issue.number,
                    reason,
                    conflictsWith: clash.number,
                });
                continue;
            }
        }

        // Every check passed: the issue takes the place it was offered above.
        config.placeRefusal?.(issue, true);

        const { model, ambiguity, routedBy } = resolveModel(issue, config);
        const competed = priorityCompetedAt(issue);
        const movedPriority =
            competed !== null &&
            competed !== (port.priority[issue.number] ?? null)
                ? competed
                : null;
        const liftedBy = lifted.get(issue.number);
        batch.push({
            number: issue.number,
            title: issue.title,
            type: hasLabel(issue, "bug") ? "fix" : "feat",
            model,
            ...(ambiguity ? { modelAmbiguity: ambiguity } : {}),
            ...(routedBy ? { modelRoutedBy: routedBy } : {}),
            hitl: isHitl(detail.body),
            ...(port.priority[issue.number]
                ? { priority: port.priority[issue.number] }
                : {}),
            ...(movedPriority !== null
                ? { competedPriority: movedPriority }
                : {}),
            ...(liftedBy !== undefined && liftedBy.priority === movedPriority
                ? { priorityLiftedBy: liftedBy.by }
                : {}),
            targetFiles: comparable,
            blastRadius,
            lane,
            checkCost: issueCheckCost({
                labels: labelNames(issue),
                targetFiles,
            }),
            reason: batchable
                ? `admitted — ${blastRadius} target files, disjoint from the rest of the batch`
                : "admitted solo — blast radius is neither declared nor inferred",
        });

        if (!batchable) closed = true;
    }

    return {
        version: 1,
        lane: batch[0]?.lane,
        batch,
        deferred,
        skipped,
        staleClaims,
        activeClaims,
        ...(inFlightUnknown.length > 0 ? { inFlightUnknown } : {}),
        ...(priorityHold ? { priorityHold } : {}),
        ...(ownerWaitP0 ? { ownerWaitP0 } : {}),
        ...((config.stalledPrs ?? []).length > 0
            ? {
                  stalledPrs: config.stalledPrs!.map((st) => ({
                      pr: st.pr,
                      issue: st.issue,
                      hoursStalled: st.hoursStalled,
                      overlapping: [...(stalledOverlap.get(st.pr) ?? [])].sort(
                          (x, y) => x - y
                      ),
                  })),
              }
            : {}),
    };
}

// ─────────────────────────────────────────────────────────────────────────────
// Admission — what refuses a PICK before the plan is worth having (ADR 0136
// §6–7, issue #3775).
//
// The planner above answers "which issue is next". These answer the question
// in front of it: should this session take one AT ALL. Pure decisions over
// data the wrapper reads, for the same reason `planBatch` is: a refusal that
// cannot be tested is a refusal nobody can change with confidence.
//
// Each refusal NAMES ITS EXIT. A stop with no way out is how an unattended
// driver turns a two-minute fix into an idle night.
// ─────────────────────────────────────────────────────────────────────────────

/** A `land-failed` PR handed to the next pass as a repair (issue #5469): the
 *  PR, the issue its branch names, the branch `wt:new --resume` checks out,
 *  and the tier the ISSUE's `model:*` labels route to. */
export interface RepairItem {
    number: number;
    pr: number;
    branch: string;
    model: string;
}

/**
 * The plan's `repair` list (issue #5469): every open `land-failed` PR whose
 * branch names an issue (`feat|fix/issue-N`), oldest PR first, on the tier
 * the issue's own labels route to — `resolveModel`, the batch's rule. A PR
 * naming no issue (a `docs/` branch) has nothing for `/next-ticket` to resume
 * and is left to its human. `detailOf` is the wrapper's cached detail read;
 * `null` (the issue could not be read) leaves the PR out rather than routing
 * it to a guessed tier. `--exclude-hitl` holds as for `resume`: a repaired PR
 * is merged by the runner, and an HITL issue is for its human (#3088).
 */
export function repairItems(
    prs: { number: number; headRefName: string }[],
    detailOf: (issue: number) => { labels: string[]; body: string } | null,
    config: PlanConfig,
    /** Issues whose claim reads `live`: a repair already under way (a pass
     *  re-claimed it) is not offered again. */
    working: ReadonlySet<number> = new Set(),
    /** PRs past the repair cap (issue #6649, `cappedRepairPrs`): handed to a
     *  human, never offered again. */
    capped: { has(pr: number): boolean } = new Set()
): RepairItem[] {
    return [...prs]
        .sort((a, b) => a.number - b.number)
        .flatMap((pr) => {
            if (capped.has(pr.number)) return [];
            const m = /^(?:feat|fix)\/issue-(\d+)$/.exec(pr.headRefName);
            if (!m) return [];
            const number = Number(m[1]);
            if (working.has(number)) return [];
            const detail = detailOf(number);
            if (detail === null) return [];
            if (config.excludeHitl && isHitl(detail.body)) return [];
            const asIssue: QueueIssue = {
                number,
                title: "",
                labels: detail.labels.map((name) => ({ name })),
                parent: null,
                assignees: [],
                updatedAt: "",
            };
            return [
                {
                    number,
                    pr: pr.number,
                    branch: pr.headRefName,
                    model: resolveModel(asIssue, config).model,
                },
            ];
        });
}

/** A claim with no process behind it, handed to the next pass (issue #4763,
 *  issue #5174): the issue, its open PR (`null` = none), the verdict that put
 *  it here and the tier its labels route to. */
export interface ResumeItem {
    number: number;
    pr: number | null;
    /** `stranded` = pushed work; `recoverable` = a local branch only. */
    state: "stranded" | "recoverable";
    model: string;
}

/**
 * The plan's `resume` list: every `stranded` (issue #4763) and `recoverable`
 * (issue #5174) claim — a dead pass's work, pushed or local — on the tier its
 * own `model:*` labels route to, the SAME `resolveModel` the batch uses, so a
 * resumed `model:opus` issue is not quietly finished on the default tier. A
 * claim missing from the queue read (label dropped meanwhile) has no labels to
 * route by and is left out rather than guessed.
 *
 * Ordered by priority first (`effectivePriority`, the batch's own key), then
 * oldest issue: the dispatcher takes `resume` before a fresh pick, and a dead
 * P0 claim waiting behind a resumed P2 is the inversion issue #5174 is about.
 * An `orphan` is not here: nothing to resume, `afk-dispatch` drops
 * its label and it competes in its priority like any unclaimed issue.
 *
 * `--exclude-hitl` holds here too: a resumed pass ends in `land`, which
 * merges, so an HITL issue a dead pass left is for its human exactly as an
 * unstarted one is (#3088). `bodyOf` is the wrapper's cached detail read,
 * asked only for a resumable claim under that flag.
 */
export function resumeItems(
    classified: {
        issue: number;
        verdict: { state: ClaimVerdictState };
        pr: number | null;
    }[],
    issues: QueueIssue[],
    config: PlanConfig,
    bodyOf: (issue: number) => string = () => "",
    priority: Record<number, BoardPriority> = {}
): ResumeItem[] {
    const byNumber = new Map(issues.map((i) => [i.number, i]));
    const rank = (n: number): number => {
        const issue = byNumber.get(n);
        return issue
            ? priorityRank(effectivePriority(issue, priority))
            : priorityRank(null);
    };
    return classified
        .flatMap((c) => {
            const state = c.verdict.state;
            if (state !== "stranded" && state !== "recoverable") return [];
            const issue = byNumber.get(c.issue);
            if (!issue) return [];
            if (config.excludeHitl && isHitl(bodyOf(c.issue))) return [];
            return [
                {
                    number: c.issue,
                    pr: c.pr,
                    state,
                    model: resolveModel(issue, config).model,
                },
            ];
        })
        .sort((a, b) => rank(a.number) - rank(b.number) || a.number - b.number);
}

/** A parked PR whose issue wears `ready-for-human` (issue #7646). */
export interface OwnerParkedItem {
    number: number;
    pr: number;
    /** Hours since the hand-back comment; `null` = no comment readable. */
    ageHours: number | null;
}

/**
 * Issue #7646: the open PRs no queue label covers, by `classifyParkedPr`.
 * `resume` = the issue lost its claim with live work (no role label): a
 * `stranded` ResumeItem on the issue's own `model:*` tier (`resolveModel`).
 * `ownerParked` = handed back to the owner: listed with the age of the
 * hand-back comment (`handBackAt`, ms epoch or null), never picked — whether
 * its blocker is gone is not mechanical. `detailOf` null = unreadable, left out.
 */
export function parkedPrItems(
    rows: readonly OpenPrRow[],
    detailOf: (
        issue: number
    ) => { labels: string[]; body: string; open: boolean } | null,
    handBackAt: (issue: number) => number | null,
    config: PlanConfig,
    skip: ReadonlySet<number> = new Set()
): { resume: ResumeItem[]; ownerParked: OwnerParkedItem[] } {
    const resume: ResumeItem[] = [];
    const ownerParked: OwnerParkedItem[] = [];
    const candidates = parkedPrCandidates(rows).sort((a, b) => a.pr - b.pr);
    for (const c of candidates) {
        if (skip.has(c.issue)) continue;
        const d = detailOf(c.issue);
        if (d === null) continue;
        const state = classifyParkedPr(d.labels, d.open);
        if (state === "covered") continue;
        if (state === "owner-parked") {
            const at = handBackAt(c.issue);
            ownerParked.push({
                number: c.issue,
                pr: c.pr,
                ageHours:
                    at === null
                        ? null
                        : Math.round(
                              ((Date.parse(config.now) - at) / 3_600_000) * 10
                          ) / 10,
            });
            continue;
        }
        if (config.excludeHitl && isHitl(d.body)) continue;
        resume.push({
            number: c.issue,
            pr: c.pr,
            state: "stranded",
            model: resolveModel(
                {
                    number: c.issue,
                    title: "",
                    labels: d.labels.map((name) => ({ name })),
                    parent: null,
                    assignees: [],
                    updatedAt: "",
                },
                config
            ).model,
        });
    }
    return { resume, ownerParked };
}

/** An open `docs/*` PR no queue label covers (issue #11700). */
export interface UnqueuedDocsPrItem {
    pr: number;
    branch: string;
    /** Hours since the PR was opened. */
    ageHours: number;
    /** The command that hands it off, run from the PR's `docs/*` worktree. */
    recovery: string;
}

/** How old an unlabelled docs PR must be before it reads as stranded:
 *  `docs:ship` labels its PR within minutes, so an hour is past any live
 *  hand-off. */
export const UNQUEUED_DOCS_PR_MIN_HOURS = 1;

/**
 * Issue #11700: a `docs:ship` whose `land:ready` hand-off died leaves its PR
 * open with no queue label, and no claim exists for the stranded/recoverable
 * reading to see. ONE selector: an open, non-draft `docs/*` PR older than
 * `minHours`, wearing none of the queue's labels, whose body does not carry
 * `DOCS_NO_MERGE_MARKER` (`docs:ship --no-merge` left it out on purpose).
 * `bodyOf` is read only for the PRs that pass every other test; `null` =
 * unreadable, listed anyway (a stranded PR must not hide behind a failed
 * read). Pure.
 */
export function unqueuedDocsPrs(
    rows: readonly OpenPrRow[],
    now: string,
    bodyOf: (pr: number) => string | null,
    minHours: number = UNQUEUED_DOCS_PR_MIN_HOURS
): UnqueuedDocsPrItem[] {
    // `merge:manual`: the owner merges it by hand — `land:ready` would refuse.
    const queueLabels = new Set([
        READY_LABEL,
        FAILED_LABEL,
        MANUAL_LABEL,
        "queued",
    ]);
    const out: UnqueuedDocsPrItem[] = [];
    for (const r of rows) {
        if (!r.headRefName.startsWith("docs/") || r.isDraft) continue;
        if (!Number.isInteger(r.number)) continue;
        const pr = r.number as number;
        if ((r.labels ?? []).some((l) => queueLabels.has(l.name as string)))
            continue;
        const created = Date.parse(r.createdAt ?? "");
        if (Number.isNaN(created)) continue;
        const ageHours = (Date.parse(now) - created) / 3_600_000;
        if (ageHours < minHours) continue;
        if (bodyOf(pr)?.includes(DOCS_NO_MERGE_MARKER)) continue;
        out.push({
            pr,
            branch: r.headRefName,
            ageHours: Math.round(ageHours * 10) / 10,
            recovery: docsHandOffCommand(pr),
        });
    }
    return out.sort((a, b) => a.pr - b.pr);
}

/** The warning `queue:plan` prints for one unqueued docs PR. */
export function unqueuedDocsPrLine(item: UnqueuedDocsPrItem): string {
    return `unqueued docs PR #${item.pr} (${item.branch}, open ${item.ageHours}h, no ready-to-land/land-failed label) — from its worktree: \`${item.recovery}\``;
}

/**
 * Orphaned issue worktrees (issue #5531) in the plan's terms. An unclaimed
 * issue with unpushed commits in a local worktree never competes in `batch`:
 * a PROVEN orphan (`adopt`) is handed to the next pass as a `recoverable`
 * resume item, an unproven one (`held`) is skipped with a reason naming the
 * worktree. `none` (no unpushed commit) is absent from `orphans` by
 * construction and competes as before.
 */
export function orphanPlanParts(orphans: OrphanWorktree[]): {
    /** Issue numbers to keep out of `planBatch`. */
    excluded: Set<number>;
    /** Rows for `resumeItems`: `recoverable`, no PR. */
    classified: {
        issue: number;
        verdict: { state: ClaimVerdictState };
        pr: number | null;
    }[];
    skipped: SkippedIssue[];
} {
    return {
        excluded: new Set(orphans.map((o) => o.issue)),
        classified: orphans
            .filter((o) => o.verdict.state === "adopt")
            .map((o) => ({
                issue: o.issue,
                verdict: { state: "recoverable" as const },
                pr: null,
            })),
        skipped: orphans
            .filter((o) => o.verdict.state === "held")
            .map((o) => ({
                number: o.issue,
                reason: o.verdict.reason,
                action: "held-worktree" as const,
            })),
    };
}

export type Admission =
    | { admitted: true }
    | {
          admitted: false;
          refusal: /** `--lineage <N>` named an issue that is not an umbrella. */
              | "lineage-not-umbrella"
              /** `--lineage <N>` named an umbrella with no open children in
               *  the queue. */
              | "lineage-empty";
          message: string;
      };

/**
 * The `--lineage <N>` refusal (issue #2327): may a plan be scoped to this
 * umbrella at all?
 *
 * Two failures, and each NAMES which one it was — a scoped request that
 * quietly widened back to the whole queue is the failure mode the flag exists
 * to remove, so neither case returns a plan. `detail` is the target's own
 * Stage-2 record (one extra round-trip, paid once per run); `children` is the
 * set of queue rows whose native parent edge points at it.
 *
 *   * NOT AN UMBRELLA — no `prd` label. The flag means "finish PRD #N", and
 *     an issue that is not a PRD has no children to finish; reading its edges
 *     would silently plan an empty batch instead of saying the target was
 *     wrong.
 *   * NO OPEN CHILDREN — it is an umbrella, but nothing in the `ready-for-agent`
 *     queue is parented to it. Note the scope: a child that exists but is
 *     claimed, assigned or unlabelled is NOT this case — it is in `children`,
 *     and the plan that comes back is a legitimately empty one, exactly as an
 *     unrestricted pass over a fully-claimed queue would be.
 */
export function lineageRefusal(
    target: number,
    detail: IssueDetail,
    children: number[]
): Admission {
    if (!detail.labels.includes("prd")) {
        return {
            admitted: false,
            refusal: "lineage-not-umbrella",
            message:
                `--lineage #${target} is not an umbrella — it carries no \`prd\` label.\n` +
                `  The flag scopes a batch to ONE umbrella's open children; a work item has none.\n` +
                `  Pass the PRD's number, or drop --lineage to plan the whole queue.`,
        };
    }
    if (children.length === 0) {
        return {
            admitted: false,
            refusal: "lineage-empty",
            message:
                `--lineage #${target} is an umbrella with no open \`ready-for-agent\` children.\n` +
                `  Nothing is parented to it in the queue this run read, so there is nothing to plan.\n` +
                `  Check the sub-issue edges (\`gh issue edit <child> --parent ${target}\`) — a prose\n` +
                `  "Split out of #${target}" line is not one — or close the umbrella if its work is done.`,
        };
    }
    return { admitted: true };
}
