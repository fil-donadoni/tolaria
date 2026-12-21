/**
 * The gate the merge queue requires (ADR 0156 §3, §8; issue #5637),
 * posted by `.github/workflows/pr-gate.yml` as commit statuses on a PR's
 * head, from the BASE's code. Pure — `scripts/pr-gate.ts` is the I/O.
 *
 *  - `trusted-author` — green when the PR's author is in `TRUSTED_AUTHORS`;
 *    red when the PR touches `.github/` or `.mergify.yml` (never queueable,
 *    the owner merges those by hand, so no pass loosens its own gates).
 *    Mergify's own queue PRs are exempt: the gates were the queued PRs'
 *    entry conditions.
 *
 * Since the cut (ADR 0191 §3, issue #12645) `trusted-author` is the only
 * status posted: `base-health`, the RED hold and the declared-repair status
 * were deleted with the old pipeline (issue #12440).
 */
import { HELD_LABEL, READY_LABEL } from "./land-labels";

/** GitHub's limit on a commit status description. */
const DESCRIPTION_MAX = 140;

export const TRUSTED_AUTHOR_CONTEXT = "trusted-author";

/** What a re-gate does to a PR's labels since the cut (ADR 0191 §3, issue
 *  #12645): `scripts/pr-gate.ts` posts `trusted-author` only, and a
 *  `queue:held` left by the pre-cut hold is removed — nothing holds a PR now.
 *  Pure. */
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
