/**
 * The decision behind `bun run merge:manual <PR#>` (issue #6238): may a PR the
 * Mergify queue refuses be merged by hand NOW?
 *
 * Such a PR (one touching `.github/` or `.mergify.yml`) joins no batch: the
 * Batch Gate's run on its own head (`gate`, ADR 0191 §2) is the only gate its
 * tree ever gets. A hand merge that does not wait for that run, or that
 * merges a head the base has since moved past, lands a tree no gate has
 * seen. So the merge is admitted only when the latest `gate` run on the PR's
 * CURRENT head concluded `success` and that head already contains the base
 * tip (then the run's tree is the tree that lands).
 *
 * Pure; `scripts/merge-manual.ts` reads GitHub and merges through
 * `scripts/pr-merge.ts`.
 */
import { GATE_CHECK } from "../ci/workflow-structure";
import { MANUAL_LABEL } from "./land-labels";

/** The fields of one check run (`commits/{sha}/check-runs`) this reads. */
export interface CheckRunView {
    id: number;
    name: string;
    headSha: string;
    status: string;
    conclusion: string | null;
}

export interface ManualMergeInput {
    state: string;
    labels: readonly string[];
    headSha: string;
    /** Commits the base has that the head lacks (`compare/{base}...{head}`). */
    behindBy: number;
    checkRuns: readonly CheckRunView[];
}

export type ManualMergeVerdict =
    | { kind: "merge" }
    | { kind: "refuse"; reason: string };

/** The latest Batch Gate verdict (`gate`, the gate workflow's last job) on
 *  `headSha` — a re-run supersedes. */
export function latestGateRun(
    runs: readonly CheckRunView[],
    headSha: string
): CheckRunView | undefined {
    return runs
        .filter((r) => r.name === GATE_CHECK && r.headSha === headSha)
        .sort((a, b) => b.id - a.id)[0];
}

export function manualMergeVerdict(
    input: ManualMergeInput
): ManualMergeVerdict {
    const refuse = (reason: string): ManualMergeVerdict => ({
        kind: "refuse",
        reason,
    });
    if (input.state !== "OPEN") return refuse(`PR is ${input.state}`);
    if (!input.labels.includes(MANUAL_LABEL))
        return refuse(
            `not labelled \`${MANUAL_LABEL}\` — the Mergify queue lands it`
        );
    if (input.behindBy > 0)
        return refuse(
            `head is ${input.behindBy} commit(s) behind the base: rebase it, then wait for \`${GATE_CHECK}\` on the new head`
        );
    const lane = latestGateRun(input.checkRuns, input.headSha);
    if (!lane)
        return refuse(
            `no \`${GATE_CHECK}\` run on head ${input.headSha.slice(0, 12)}`
        );
    if (lane.status !== "completed")
        return refuse(
            `\`${GATE_CHECK}\` is still ${lane.status} on head ${input.headSha.slice(0, 12)} — wait for it`
        );
    if (lane.conclusion !== "success")
        return refuse(
            `\`${GATE_CHECK}\` concluded ${lane.conclusion ?? "nothing"} on head ${input.headSha.slice(0, 12)}`
        );
    return { kind: "merge" };
}

/**
 * Issue #8181 — `land:ready`'s counterpart of the verdict above: refuse to
 * hand off a head whose latest `gate` run already concluded `failure`.
 * Mergify's repair rule would turn the label into `land-failed` within a
 * minute and spend a resume pass on a red the check had already reported. A
 * run still going, no run (a head the `restoreDerivedState` commit just
 * moved), and any other conclusion do not refuse: the queue's
 * `check-success=gate` condition covers the first, nothing is known of the
 * second. Returns the refusal text, or null.
 */
export function gateRedRefusal(
    runs: readonly CheckRunView[],
    headSha: string
): string | null {
    const lane = latestGateRun(runs, headSha);
    if (!lane || lane.status !== "completed" || lane.conclusion !== "failure")
        return null;
    return `\`${GATE_CHECK}\` run ${lane.id} concluded failure on head ${headSha.slice(0, 12)} — read it with \`gh run view\` (check-run ${lane.id}), fix, push, re-run`;
}

/** What a session waiting on its PR head's gate is told (`bun run gate:wait`,
 *  ADR 0191 §5: a session waits for the gate on its PR head). */
export type GateWait =
    | { kind: "green"; run: number }
    | { kind: "red"; run: number; conclusion: string }
    /** No verdict yet: no `gate` run on the head, or one still going. */
    | { kind: "running" };

/**
 * The Batch Gate's verdict on `headSha`, from the head's check runs. Only a
 * completed `gate` run is a verdict: `success` is green; `failure`,
 * `timed_out` and anything else that is not a cancel is red. A cancelled run
 * was superseded by a newer one (the workflow's concurrency group), so it is
 * no verdict.
 */
export function gateWait(
    runs: readonly CheckRunView[],
    headSha: string
): GateWait {
    const gate = latestGateRun(runs, headSha);
    if (
        !gate ||
        gate.status !== "completed" ||
        gate.conclusion === "cancelled" ||
        gate.conclusion === "skipped"
    )
        return { kind: "running" };
    return gate.conclusion === "success"
        ? { kind: "green", run: gate.id }
        : {
              kind: "red",
              run: gate.id,
              conclusion: gate.conclusion ?? "nothing",
          };
}
