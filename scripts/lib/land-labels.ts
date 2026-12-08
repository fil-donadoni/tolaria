/**
 * The hand-off's PR labels (issue #5469) — a LEAF module, no imports:
 * `lib/claim-verdict.ts` and two dozen other readers take them, so none of
 * them pulls the hand-off's decisions (`lib/queue-hand-off.ts`) or, through
 * them, `pr-gate`.
 */

/** The label a session puts on its PR to hand it to the merge queue. */
export const READY_LABEL = "ready-to-land";
/** The label put on a PR whose landing went red (the queue, `pr-refresh`). */
export const FAILED_LABEL = "land-failed";
/** The merge queue's hold marker (issue #6110): `.mergify.yml` puts it on a
 *  PR dequeued under a red `base-health`, so the repair-pick rule keeps
 *  standing down after the GREEN; `pr-gate` removes it when it requeues. */
export const HELD_LABEL = "queue:held";
/** The exception marker (issue #6213, was `queue:shadow`): a `ready-to-land`
 *  PR the Mergify queue refuses, which the owner merges by hand. `land:ready`
 *  adds it when the queue would not admit the PR (issue #5952); a queue PR
 *  carries no marker, and `pr-refresh` treats every
 *  `ready-to-land` PR without it as the queue's. */
export const MANUAL_LABEL = "merge:manual";
/** A UI PR whose `check:ui` walk is owed and not yet done (issue #9122):
 *  `/next-ticket` §5 puts it on a PR instead of walking in-session; the
 *  collector (`check:ui:batch`) walks every such PR in ONE batch and removes
 *  it. `land:ready` refuses a PR wearing it. */
export const UI_OWED_LABEL = "ui-owed";
/** Where a PR stands after a pass, read from its labels (issue #12064). */
export type LandQueueState = "ready" | "ui-owed" | "failed";

/** `land-failed` wins over a stale hand-off label left beside it: the failure
 *  is the newer fact. `null` = never handed off. */
export function landQueueState(
    labels: readonly unknown[]
): LandQueueState | null {
    if (labels.includes(FAILED_LABEL)) return "failed";
    if (labels.includes(READY_LABEL)) return "ready";
    if (labels.includes(UI_OWED_LABEL)) return "ui-owed";
    return null;
}

/** THE "handed off" predicate (issue #12064): the merge queue
 *  (`ready-to-land`) or the UI batch (`ui-owed`) holds the PR. `passOutcome`
 *  and `classifyClaim` both read it, so a pass and the dispatcher cannot
 *  disagree on whether there is anything left to do. */
export function isHandedOff(state: LandQueueState | null | undefined): boolean {
    return state === "ready" || state === "ui-owed";
}
/** The body line `docs:ship --no-merge` writes into the PR it opens (issue
 *  #11700): the PR is deliberately left out of the merge queue, so
 *  `queue:plan`'s `unqueued` list (`unqueuedDocsPrs`) exempts it. A body line,
 *  not a label: `gh pr create` fails on a label the repo does not have. */
export const DOCS_NO_MERGE_MARKER =
    "docs:ship --no-merge — left open for review, not handed to the merge queue.";

/** The argv of a docs PR's hand-off (issue #11700): `land:ready` through
 *  the detached, re-attachable `gate:run`, so killing `docs:ship` (or the
 *  tool call running it) does not kill the pre-queue check, and re-running
 *  the same command from the same worktree re-attaches to it. */
export function docsHandOffArgv(pr: number): string[] {
    return ["bun", "run", "gate:run", "land:ready", String(pr)];
}

/** `docsHandOffArgv` as the command a person types. */
export function docsHandOffCommand(pr: number): string {
    return docsHandOffArgv(pr).join(" ");
}
