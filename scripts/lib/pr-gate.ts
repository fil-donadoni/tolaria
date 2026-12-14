/**
 * The two gates the merge queue requires (ADR 0156 §3, §8; issue #5637),
 * posted by `.github/workflows/pr-gate.yml` as commit statuses on a PR's
 * head, from the BASE's code. Pure — `scripts/pr-gate.ts` is the I/O.
 *
 *  - `trusted-author` — green when the PR's author is in `TRUSTED_AUTHORS`;
 *    red when the PR touches `.github/` or `.mergify.yml` (never queueable,
 *    the owner merges those by hand, so no pass loosens its own gates).
 *    Mergify's own queue PRs are exempt: the gates were the queued PRs'
 *    entry conditions.
 *  - `base-health` — the RED rule the land-runner applies (issue #4964):
 *    green unless a RED (or second RED) stands on the base's lineage, and
 *    under a RED green only for a PR closing a declared repair issue.
 *    `healthAdmission` is that rule, and `planTick` reads it too. Mergify's
 *    queue PRs are exempt on the same ground (issue #5978): Mergify re-checks
 *    `queue_conditions` on its draft while a PR is queued, and a draft that
 *    fails one dequeues the PR for good — no GREEN requeues it.
 *
 * A RED is a hold, not a PR's red (issue #6110): `.mergify.yml` leaves a PR
 * whose `base-health` is red `ready-to-land` when the queue dequeues it, and
 * `needsRequeue` is the GREEN that puts it back.
 */
import { closingIssueRefs, redLandGate } from "./red-land-gate";
import { FAILED_LABEL, HELD_LABEL, READY_LABEL } from "./land-labels";
import {
    DESCRIPTION_MAX,
    lineageBlocks,
    lineageLabel,
    lineageRedStands,
    type Lineage,
    type LineageKind,
} from "./health-verdict-store";

export const TRUSTED_AUTHOR_CONTEXT = "trusted-author";
export const BASE_HEALTH_CONTEXT = "base-health";

/** What `scripts/pr-gate.ts` posts since the cut (ADR 0191 §3, issue
 *  #12645): `trusted-author`, the one status the ruleset requires beside
 *  `gate`. `base-health` and `declared-repair` read the pre-cut health
 *  lineage, which holds nothing any more; the helpers below that decide them
 *  are no longer called, and go with the old pipeline (issue #12440). */
export const POSTED_CONTEXTS = [TRUSTED_AUTHOR_CONTEXT] as const;

/** What a re-gate does to a PR's labels since the cut: a `queue:held` left by
 *  the pre-cut hold is removed — nothing holds a PR now. Pure. */
export function gatePlan(input: { labels: readonly string[] }): {
    removeLabels: string[];
} {
    return {
        removeLabels: input.labels.includes(HELD_LABEL) ? [HELD_LABEL] : [],
    };
}

/** Paths a queued PR may never touch: the gates themselves — workflows and
 *  both places Mergify reads its configuration from. */
const PROTECTED_PREFIXES = [".github/", ".mergify/"];
const PROTECTED_FILE = ".mergify.yml";

/** The account Mergify opens its queue PRs as, and their branch prefix. */
export const MERGIFY_LOGIN = "mergify[bot]";
export const MERGIFY_QUEUE_BRANCH = "mergify/merge-queue/";

/** `pending` holds the queue without blaming the PR: the gate could not
 *  read what it decides on, and the next sweep decides again. */
export type GateState = "success" | "failure" | "pending";

/** One commit status, as `POST /repos/{repo}/statuses/{sha}` takes it. */
export interface GateStatus {
    context: string;
    state: GateState;
    description: string;
}

/** A PR as the gate reads it — the REST `pull_request` object's fields. */
export interface GatePr {
    number: number;
    author: string;
    body: string;
    headSha: string;
    headRef: string;
    /** `owner/name` of the head repository; differs from base on a fork. */
    headRepo: string;
    baseRepo: string;
    /** Every path the PR touches — a rename contributes both its names. */
    files: readonly string[];
    /** The PR's own count of changed files; `files` may be shorter (the
     *  REST list stops at 3000) — then the list proves nothing. */
    changedFiles?: number;
}

/** The REST `pull_request` fields the gate reads (event payload or
 *  `GET /repos/{repo}/pulls`). `head.repo` is null once a fork is deleted. */
export interface RestPr {
    number: number;
    user: { login: string };
    body: string | null;
    head: { sha: string; ref: string; repo: { full_name: string } | null };
    base: { repo: { full_name: string } };
    labels?: { name: string }[];
    changed_files?: number;
}

export function gatePrOf(raw: RestPr, files: readonly string[]): GatePr {
    return {
        number: raw.number,
        author: raw.user.login,
        body: raw.body ?? "",
        headSha: raw.head.sha,
        headRef: raw.head.ref,
        headRepo: raw.head.repo?.full_name ?? "",
        baseRepo: raw.base.repo.full_name,
        files,
        changedFiles: raw.changed_files,
    };
}

/** The PRs a re-dispatch re-gates: the open ones labelled `ready-to-land`
 *  — what the queue would admit once both statuses are green. */
export function queuedPrs(open: readonly RestPr[]): RestPr[] {
    return open.filter((p) =>
        (p.labels ?? []).some((l) => l.name === READY_LABEL)
    );
}

/** Mergify's own label on a PR it holds in the queue. */
export const MERGIFY_QUEUED_LABEL = "queued";

/** The comment that puts a dequeued PR back in the merge queue. */
export const REQUEUE_COMMENT = "@mergifyio requeue";

/**
 * Whether a re-gate must requeue a PR (issue #6110). A RED dequeues the PRs
 * in the queue, and Mergify never requeues a PR whose conditions stopped
 * holding (issue #5978), so the GREEN does it: the PR was held (`prior`
 * `base-health` red or pending), is released now (`next` green), would enter
 * the queue (`ready-to-land`, no `land-failed`, `trusted-author` green) and
 * is not in it already (`queued`, Mergify's label). Keyed on the held→green
 * edge, so the 15-minute sweep never repeats the comment on a PR that
 * simply waits its turn.
 */
export function needsRequeue(input: {
    labels: readonly string[];
    prior: GateState | undefined;
    next: GateState;
    trustedAuthor: GateState;
}): boolean {
    const { labels } = input;
    return (
        input.next === "success" &&
        (input.prior === "failure" || input.prior === "pending") &&
        input.trustedAuthor === "success" &&
        labels.includes(READY_LABEL) &&
        !labels.includes(FAILED_LABEL) &&
        !labels.includes(MERGIFY_QUEUED_LABEL)
    );
}

/**
 * Whether a re-gate labels a PR `queue:held` BEFORE it posts `base-health`
 * `failure` on it (issue #6986). `.mergify.yml`'s hold exemption read the
 * status when the rule ran, not when the dequeue happened: a RED that
 * cleared in the meantime left `base-health` green on a PR Mergify had
 * dequeued for it, and the repair-pick rule labelled the whole queue
 * `land-failed`. The label is the stateful exemption: it is on the PR before
 * the failure that dequeues it, and `heldPrAction` releases it off RED
 * (requeue first when the PR was dequeued, at once when it is still
 * `queued`). Only a PR the queue holds (`ready-to-land`, no `land-failed`)
 * not already labelled, and not one `trusted-author` keeps out of the
 * queue (an owner-merged PR is never dequeued, and its label would stick:
 * `heldPrAction` waits on `trusted-author`). An unread `trusted-author`
 * holds.
 */
export function holdsBeforeRed(input: {
    labels: readonly string[];
    baseHealth: GateState;
    trustedAuthor: GateState | undefined;
}): boolean {
    const { labels } = input;
    return (
        input.baseHealth === "failure" &&
        (input.trustedAuthor === undefined ||
            input.trustedAuthor === "success") &&
        labels.includes(READY_LABEL) &&
        !labels.includes(FAILED_LABEL) &&
        !labels.includes(HELD_LABEL)
    );
}

/**
 * How long a posted `@mergifyio requeue` is given to take before the hold is
 * released anyway: a re-gate fired by another event minutes later must not
 * read Mergify's latency as a refusal.
 */
export const REQUEUE_GRACE_MS = 10 * 60_000;

/**
 * What a re-gate does with a `queue:held` PR once the base is off RED (issue
 * #6957), or under RED once it is a declared repair (issue #7140: its own
 * `base-health` is green, and holding it until the RED clears deadlocks the
 * repair that clears it). Keyed on the label, never on a `base-health` transition: a PR whose
 * status was already green when the RED cleared never transitions, and its
 * stale label made `pr-refresh` rebase it on every base push.
 *
 * Two steps, because Mergify's dequeue reason is sticky (issue #6163): with
 * the label gone and the reason still `checks-failed`, `.mergify.yml`'s "a PR
 * the queue rejects is a repair pick" labels the PR `land-failed`. So:
 *  - `requeue` — the PR would enter the queue and no `@mergifyio requeue`
 *    was posted since it was labelled held: post one, KEEP the label;
 *  - `release` — the PR is `queued` again (the hold is over), is no longer
 *    `ready-to-land` or is already `land-failed`: remove the label and let
 *    the repair-pick rules judge it;
 *  - `release-refused` — the same, because a requeue older than
 *    `REQUEUE_GRACE_MS` did not take: the PR also says so;
 *  - `twin` — a cancelled `pr-check` twin is what the queue refuses
 *    (`cancelledTwinRuns`). No requeue can take and a release
 *    would make it a false repair pick, so the label stays, the PR says why,
 *    and the re-run (the owner's credentials: `housekeeping`) ends it;
 *  - `none` — not held, the lineage cannot be read, this PR's own
 *    `base-health` (red under RED for a non-repair) or `trusted-author` is
 *    not green (an entry gate,
 *    not the PR's red: the label keeps it off the repair-pick rules), its
 *    advisory lane is still the red the cleared RED put there
 *    (`laneRedPredatesRelease`: the queue's
 *    `-check-failure=check:lane (advisory)` refuses the requeue, and a
 *    release would make the base's red a repair pick — `pr-refresh` pushes
 *    it, and the fresh lane decides), or a requeue is still within its grace.
 */
export type HeldAction =
    | "none"
    | "requeue"
    | "release"
    | "release-refused"
    | "twin";

export function heldPrAction(input: {
    labels: readonly string[];
    lineage: { kind: LineageKind; error?: string };
    baseHealth: GateState | undefined;
    trustedAuthor: GateState | undefined;
    /** When the newest requeue since the hold was posted, or null. Read
     *  only when the answer matters: it costs two API calls. */
    lastRequeueAt: () => string | null;
    /** `laneRedPredatesRelease` on this PR's head. Read only when the
     *  answer matters: it costs one API call. */
    laneRedStale: () => boolean;
    /** `cancelledTwinRuns` found one on this PR's head. Read only when the
     *  answer matters: it costs one API call. */
    twinHolds: () => boolean;
    now: number;
}): HeldAction {
    const { labels } = input;
    if (!labels.includes(HELD_LABEL)) return "none";
    if (input.lineage.error) return "none";
    // Under RED a green `base-health` is a declared repair (issue #7140):
    // the RED clears only once it lands, so it is requeued like off RED.
    if (input.baseHealth !== "success") return "none";
    if (labels.includes(MERGIFY_QUEUED_LABEL)) return "release";
    if (!labels.includes(READY_LABEL) || labels.includes(FAILED_LABEL))
        return "release";
    if (input.trustedAuthor !== "success") return "none";
    if (input.laneRedStale()) return "none";
    if (input.twinHolds()) return "twin";
    const at = input.lastRequeueAt();
    if (at === null) return "requeue";
    return input.now - Date.parse(at) < REQUEUE_GRACE_MS
        ? "none"
        : "release-refused";
}

/**
 * Whether a held PR's advisory lane red is the base's, left by a RED that has
 * since cleared (issue #7843): the lane tests the PR merged with the base,
 * and its run stays pinned to the merge it was cut from — under the RED,
 * broken — until a push re-runs it. Off the hold (`green` / `amber` /
 * `contained`), a failed lane run that STARTED before the newest verdict was
 * written is that stale red; one started after it ran on the cleared base, or
 * under the class, and is the PR's own. The newest verdict, not the one that
 * cleared the RED: a PR whose own red outlives a later GREEN costs one more
 * push, then fails after it.
 * Unknown times read as not stale: today's rules judge the PR.
 */
export function laneRedPredatesRelease(input: {
    /** `started_at` of the head's newest advisory lane run when it failed
     *  (`laneFailedAtJq`), else null. Read only off RED: it costs one API
     *  call. */
    laneFailedRunStartedAt: () => string | null;
    lineage: Pick<Lineage, "kind" | "verdict">;
}): boolean {
    const { lineage } = input;
    if (
        lineage.kind !== "green" &&
        lineage.kind !== "amber" &&
        lineage.kind !== "contained"
    )
        return false;
    const released = Date.parse(lineage.verdict?.at ?? "");
    if (Number.isNaN(released)) return false;
    const startedAt = input.laneFailedRunStartedAt();
    if (startedAt === null) return false;
    const started = Date.parse(startedAt);
    if (Number.isNaN(started)) return false;
    return started < released;
}

/** `gh api` path of a commit's check runs — the lane's, read by `pr-gate`
 *  and `pr-refresh` alike (issue #7843). */
export function checkRunsApiPath(repo: string, sha: string): string {
    return `repos/${repo}/commits/${sha}/check-runs?per_page=100`;
}

/** The head's NEWEST advisory lane run (a re-run supersedes), its
 *  `started_at` as a JSON string when it failed, else no output. */
export function laneFailedAtJq(): string {
    return `[.check_runs[] | select(.name == "${LANE_CHECK_NAME}")] | sort_by(.started_at // "") | last | select(. != null and .conclusion == "failure") | .started_at | tojson`;
}

/** `TRUSTED_AUTHORS` as the repository variable holds it: logins separated
 *  by commas or whitespace, `@` optional. Lowercased (logins are not case
 *  sensitive); an unset variable trusts nobody. */
export function parseTrustedAuthors(raw: string | undefined): string[] {
    return (raw ?? "")
        .split(/[\s,]+/)
        .map((s) => s.replace(/^@/, "").trim().toLowerCase())
        .filter(Boolean);
}

/** A queue PR Mergify opened in this repository (never a fork's lookalike). */
export function isMergifyQueuePr(
    pr: Pick<GatePr, "author" | "headRef" | "headRepo" | "baseRepo">
): boolean {
    return (
        pr.author.toLowerCase() === MERGIFY_LOGIN &&
        pr.headRef.startsWith(MERGIFY_QUEUE_BRANCH) &&
        pr.headRepo.toLowerCase() === pr.baseRepo.toLowerCase()
    );
}

/** `gh api --paginate` path and jq for every path a PR touches — a rename
 *  contributes its old name too (`previous_filename`). One query, read by
 *  `pr-gate` and by `land:ready`'s hand-off (issue #5952). */
export function prFilesApiPath(repo: string, pr: number): string {
    return `repos/${repo}/pulls/${pr}/files?per_page=100`;
}
export const PR_FILES_JQ =
    ".[] | (.filename, (.previous_filename // empty)) | tojson";

/** The touched paths that keep a PR out of the queue, sorted. */
export function protectedPaths(files: readonly string[]): string[] {
    return [
        ...new Set(
            files.filter(
                (f) =>
                    PROTECTED_PREFIXES.some((p) => f.startsWith(p)) ||
                    f === PROTECTED_FILE
            )
        ),
    ].sort();
}

/** A description cut to GitHub's 140 characters, never mid-way silently. */
export function clipDescription(s: string): string {
    return s.length <= DESCRIPTION_MAX
        ? s
        : `${s.slice(0, DESCRIPTION_MAX - 1)}…`;
}

export function trustedAuthorStatus(
    pr: GatePr,
    trusted: readonly string[]
): GateStatus {
    const status = (state: GateState, description: string): GateStatus => ({
        context: TRUSTED_AUTHOR_CONTEXT,
        state,
        description: clipDescription(description),
    });
    if (isMergifyQueuePr(pr))
        return status(
            "success",
            "Mergify queue PR — the gates were its queued PRs' entry conditions"
        );
    if (!trusted.includes(pr.author.toLowerCase()))
        return status(
            "failure",
            `@${pr.author} is not in TRUSTED_AUTHORS — the owner reviews and merges it`
        );
    if (pr.changedFiles !== undefined && pr.changedFiles > pr.files.length)
        return status(
            "failure",
            `file list truncated (${pr.files.length} of ${pr.changedFiles}) — cannot prove .github/ untouched; the owner merges it by hand`
        );
    const touched = protectedPaths(pr.files);
    if (touched.length > 0) {
        const more = touched.length > 1 ? ` (+${touched.length - 1} more)` : "";
        // A path may hold control characters (a forged workflow command).
        const first = [...touched[0]]
            .map((c) => (c.charCodeAt(0) < 0x20 || c === "\x7f" ? "?" : c))
            .join("");
        return status(
            "failure",
            `touches ${first}${more} — never queueable, the owner merges it by hand`
        );
    }
    return status("success", `@${pr.author} is a trusted author`);
}

/** What the RED rule says about one PR. */
export type HealthAdmission =
    | { admit: true; repairOf: number | null }
    | { admit: false };

/**
 * The queue's RED rule (issue #5637): off RED every PR is admitted; under RED
 * (`lineageBlocks`) only a PR closing one of the standing RED's declared
 * repair issues (`redLandGate`).
 */
export function healthAdmission(input: {
    red: boolean;
    prBody: string;
    repairIssues: readonly number[];
}): HealthAdmission {
    const gate = redLandGate(input);
    if (gate.kind !== "proceed") return { admit: false };
    if (gate.landing !== "repair") return { admit: true, repairOf: null };
    const closed = closingIssueRefs(input.prBody).find((n) =>
        input.repairIssues.includes(n)
    );
    return { admit: true, repairOf: closed ?? null };
}

const short = (sha: string | undefined) => (sha ?? "?").slice(0, 8);

/**
 * `base-health` for one PR. `lineage` is `readVerdictLineage`'s total
 * reading. An unreadable store is `pending`, never a green: the land-runner
 * re-reads every tick, but a status stands until the next event, so a green
 * posted through a 502 would admit a PR onto a RED base for hours. The
 * scheduled sweep decides again. `repairIssues` is only consulted under RED.
 *
 * A Mergify queue PR (`isMergifyQueuePr`) is always green, so the RED hold
 * acts at entry, on the PR's own head (issue #5978): Mergify judges a queued
 * PR's conditions on its draft and requeues none it dequeued, and the
 * draft's body is Mergify's, so judging it would dequeue a declared repair
 * too.
 */
export function baseHealthStatus(input: {
    lineage: Lineage & { error?: string };
    pr: Pick<GatePr, "author" | "body" | "headRef" | "headRepo" | "baseRepo">;
    repairIssues: readonly number[];
}): GateStatus {
    const { lineage } = input;
    const status = (state: GateState, description: string): GateStatus => ({
        context: BASE_HEALTH_CONTEXT,
        state,
        description: clipDescription(description),
    });
    if (isMergifyQueuePr(input.pr))
        return status(
            "success",
            "Mergify queue PR — the gates were its queued PRs' entry conditions"
        );
    const red = lineageBlocks(lineage.kind);
    const admission = healthAdmission({
        red,
        prBody: input.pr.body,
        repairIssues: input.repairIssues,
    });
    const where = `@ ${short(lineage.verdict?.sha)}`;
    if (!red) {
        if (lineage.error)
            return status(
                "pending",
                "health verdict unreadable — held until a sweep reads it"
            );
        if (lineage.kind === "none")
            return status("success", "no health verdict on the base yet");
        if (lineage.kind === "contained")
            return status(
                "success",
                `health ${lineageLabel(lineage.kind)} ${where} — it stops the release, not the queue`
            );
        return status(
            "success",
            `health ${lineage.kind.toUpperCase()} ${where} — no RED stands`
        );
    }
    const kind = lineage.kind === "second-red" ? "second RED" : "RED";
    if (admission.admit)
        return status(
            "success",
            `health ${kind} ${where} — a declared repair: closes issue #${admission.repairOf}`
        );
    const known =
        input.repairIssues.length === 0
            ? "no repair issue declared"
            : `repairs: ${input.repairIssues.map((n) => `#${n}`).join(", ")}`;
    return status(
        "failure",
        `health ${kind} ${where} — not a declared repair (${known}); held until GREEN/AMBER`
    );
}

/**
 * `declared-repair` — posted only under a RED, green, on a PR closing a
 * declared repair issue: `.mergify.yml`'s priority rule reads it, so the
 * repair jumps the queue it unblocks (issue #7658). "Declared" is the one
 * set `land` and `repair-proof` read too: the standing RED's repair issues
 * plus every still-open one an earlier RED of the run recorded
 * (`pivotRepairIssues`). `base-health` green on it is what keeps a repair
 * out of `holdsBeforeRed` and in the queue.
 */
export const DECLARED_REPAIR_CONTEXT = "declared-repair";

/**
 * `declared-repair` for one PR (issue #7658): green under a RED (or second
 * RED) when the PR closes one of `repairIssues`, else null — nothing posted.
 * Never on a Mergify queue PR: its body is Mergify's. Mergify's priority
 * rule reads the green, so a declared repair takes the front of the queue it
 * unblocks; `declaredRepairUpdate` withdraws a green that no longer holds.
 */
export function declaredRepairStatus(input: {
    lineage: Lineage & { error?: string };
    pr: Pick<GatePr, "author" | "body" | "headRef" | "headRepo" | "baseRepo">;
    repairIssues: readonly number[];
}): GateStatus | null {
    if (isMergifyQueuePr(input.pr)) return null;
    // A Contained RED holds nothing, and its repair still jumps the queue: the
    // repair is what ends the episode (ADR 0163 §6).
    const red = lineageRedStands(input.lineage.kind);
    if (!red) return null;
    const admission = healthAdmission({
        red,
        prBody: input.pr.body,
        repairIssues: input.repairIssues,
    });
    if (!admission.admit || admission.repairOf === null) return null;
    return {
        context: DECLARED_REPAIR_CONTEXT,
        state: "success",
        description: clipDescription(
            `closes repair issue #${admission.repairOf} of the RED @ ${short(input.lineage.verdict?.sha)} — queue priority`
        ),
    };
}

/**
 * What to post as `declared-repair` (issue #7658): the green when the PR is a
 * declared repair, a `failure` withdrawing a green the head still carries
 * once it is not (the RED cleared, the body dropped its closing line, a new
 * RED declared other issues) — so a stale green never keeps a priority —
 * and nothing otherwise: an ordinary PR never wears the context.
 */
export function declaredRepairUpdate(input: {
    next: GateStatus | null;
    prior: GateState | undefined;
}): GateStatus | null {
    if (input.next !== null) return input.next;
    if (input.prior !== "success") return null;
    return {
        context: DECLARED_REPAIR_CONTEXT,
        state: "failure",
        description:
            "no longer a declared repair of a standing RED — no queue priority",
    };
}

// ─────────────────────────────────────────────────────────────────────────
// A PR's own red under a base RED (issue #6652)
// ─────────────────────────────────────────────────────────────────────────

/** The check run `pr-check.yml`'s lane job posts. */
export const LANE_CHECK_NAME = "check:lane (advisory)";

/**
 * Whose red a PR's failing lane is, set against the standing RED's failing
 * test files (the verdict's `tests`, from the health evidence):
 *  - `own` — both sets are known and disjoint: the RED cannot be the cause;
 *  - `overlap` — they share a file: the RED may be the cause, the hold stays;
 *  - `unknown` — either set is empty (a lane that failed on a step, not a
 *    test; a RED that names no test): nothing proves the PR's red is its own.
 * Fails closed: only `own` leaves the hold.
 */
export type RedOwnership = "own" | "overlap" | "unknown";

/** An Actions job log prefixes every line with an ISO timestamp, which the
 *  FAIL-line pattern (anchored at the line start) would never match. */
export function stripLogTimestamps(log: string): string {
    return log.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/gm, "");
}

export function redOwnership(
    laneFiles: readonly string[],
    redFiles: readonly string[]
): RedOwnership {
    if (laneFiles.length === 0 || redFiles.length === 0) return "unknown";
    const red = new Set(redFiles);
    return laneFiles.some((f) => red.has(f)) ? "overlap" : "own";
}

/**
 * Whether a re-gate labels a held PR `land-failed` now (issue #6652): the
 * base is RED (`base-health` failure), the PR is in the queue
 * (`ready-to-land`, not already `land-failed`), its own advisory lane is red
 * and the failing files are disjoint from the RED's. `.mergify.yml` stands
 * down under a RED (the lane tests the PR merged with the base), so without
 * this the PR waits for the GREEN to learn its own red.
 */
export function ownRedAction(input: {
    labels: readonly string[];
    baseHealth: GateState | undefined;
    laneFailed: () => boolean;
    ownership: () => RedOwnership;
}): boolean {
    const { labels } = input;
    return (
        input.baseHealth === "failure" &&
        labels.includes(READY_LABEL) &&
        !labels.includes(FAILED_LABEL) &&
        input.laneFailed() &&
        input.ownership() === "own"
    );
}
