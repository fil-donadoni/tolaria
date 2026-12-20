/**
 * The refusals a PR's body and diff answer before it merges (issue #5639,
 * #5956), through `pr-checks`: the retirement acknowledgement and the
 * draft-audit receipt. `land:ready` runs them before it queues the PR.
 */
import { spawnSync } from "node:child_process";
import { changedPaths } from "../check-lane";
import { ORIGIN_BASE } from "./branches";
import {
    draftAuditRefusal,
    owesDraftAuditReceipt,
} from "./draft-audit-receipt";
import { changedRetiredRows, retirementRefusal } from "./retirement-ack";

function git(args: string[], cwd: string): string {
    const r = spawnSync("git", args, { cwd, encoding: "utf8" });
    if (r.status !== 0)
        throw new Error(`git ${args[0]} failed: ${r.stderr.trim()}`);
    return r.stdout.trim();
}

/**
 * The retirement-marker refusal (issue #3049, ADR 0114 §1), computed
 * tolerantly: a git failure must not crash the check.
 *
 * WHY THIS IS A GATE. A retired card's lockfile row is the only copy of its
 * behaviour — the hand-written module is gone, and nobody reads a file that no
 * longer exists. `check:oracle` proves the row is what the compiler produces
 * and that the marker is not a lie; neither it nor Guard C asks whether a human
 * LOOKED at a marked row changing, which is the one thing that cannot be
 * derived offline. So the PR body carries it.
 *
 * `-U0` and `origin/main...HEAD` match `changedPaths`: the lockfile's one-row-
 * per-line serializer is what makes a line-oriented scan exact.
 */
export function safeRetirementRefusal(
    cwd: string,
    prBody: string
): string | null {
    let diff = "";
    try {
        diff = git(
            [
                "diff",
                "-U0",
                `${ORIGIN_BASE}...HEAD`,
                "--",
                "data/oracle-compiled.json",
            ],
            cwd
        );
    } catch (err) {
        console.warn(
            `pr-refusals: could not diff the lockfile to check retirement markers (${(err as Error).message}) — proceeding as if it touches none`
        );
        return null;
    }
    return retirementRefusal(changedRetiredRows(diff), prBody);
}

/** The receipt line the audit prints for `scope` on this tree. A child
 *  process, never an import: the audit's module closure must stay out of this
 *  file's (`fileReadsFittedWeights`, issue #8895 review). */
export function deriveDraftAuditLine(scope: string, cwd = "."): string {
    const r = spawnSync(
        "bun",
        ["scripts/draft-audit.ts", "--scope", scope, "--quiet"],
        { cwd, encoding: "utf8", maxBuffer: 1 << 24 }
    );
    const line = r.stdout
        .split(/\r?\n/)
        .find((l) => l.startsWith("draft:audit: "));
    return line ?? "";
}

/**
 * The `draft:audit:` receipt refusal (issue #8895), tolerant like the others:
 * a diff that cannot be classified degrades to "owes nothing" and says so; the
 * audit itself (about 20 s, `PR_RECEIPT_GUARDS`) runs only for an owing diff.
 */
export function safeDraftAuditRefusal(
    cwd: string,
    prBody: string,
    derive: (scope: string) => string = (scope) =>
        deriveDraftAuditLine(scope, cwd)
): string | null {
    let owes = false;
    try {
        owes = owesDraftAuditReceipt(changedPaths(ORIGIN_BASE, cwd, true));
    } catch (err) {
        console.warn(
            `pr-refusals: could not classify the landing diff to check the draft:audit receipt (${(err as Error).message}) — proceeding as if it owes none`
        );
    }
    return draftAuditRefusal(owes, prBody, derive);
}
