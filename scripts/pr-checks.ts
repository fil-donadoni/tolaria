// The refusals a PR answers before it merges (ADR 0156 Amendment I), read
// from the PR body and the diff. `land:ready` runs them before it queues a PR
// (`LAND_CHECK_NAMES`); `pr:body-check` runs the same ones on a body file.
//
//   retired-rows        the `## Retired rows` line (ADR 0114 §1)
//   robustness-baseline a PR that closes a baseline row's owner leaves the row
//   draft-audit         the `draft:audit:` receipt, re-derived (issue #8895)
//
// The diff is `origin/<base>...HEAD` of the working tree.

import { ROBUSTNESS_BASELINE } from "../convex/gre/ai/blade/robustnessBaseline";
import { closingIssueRefs } from "./lib/closing-issue-refs";
import { robustnessBaselineRefusal } from "./lib/robustness-baseline-refusal";
import {
    safeDraftAuditRefusal,
    safeRetirementRefusal,
} from "./lib/pr-refusals";

export const PR_CHECK_NAMES = [
    "retired-rows",
    "robustness-baseline",
    "draft-audit",
] as const;
export type PrCheckName = (typeof PR_CHECK_NAMES)[number];

/** What `land:ready` refuses on: every check (issue #12436 places them). */
export const LAND_CHECK_NAMES: readonly PrCheckName[] = PR_CHECK_NAMES;

/** What a check needs besides the tree: the PR body (and, in tests, the
 *  robustness baseline). */
export interface PrCheckContext {
    cwd: string;
    prBody: string;
    baseline?: typeof ROBUSTNESS_BASELINE;
}

/** A check's answer: null = pass, a string = the refusal, `note` = passed but
 *  could not decide (printed, never silent). */
export interface PrCheckResult {
    refusal: string | null;
    note?: string;
}

/** One check by name. Pure but for the git reads each reaches. */
export function runPrCheck(
    name: PrCheckName,
    ctx: PrCheckContext
): PrCheckResult {
    switch (name) {
        case "retired-rows":
            return { refusal: safeRetirementRefusal(ctx.cwd, ctx.prBody) };
        case "draft-audit":
            return { refusal: safeDraftAuditRefusal(ctx.cwd, ctx.prBody) };
        case "robustness-baseline":
            return {
                refusal: robustnessBaselineRefusal(
                    ctx.baseline ?? ROBUSTNESS_BASELINE,
                    closingIssueRefs(ctx.prBody)
                ),
            };
    }
}
