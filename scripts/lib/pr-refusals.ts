/**
 * The refusals a PR's body and diff answer before it merges (issue #5639,
 * #5956): `pr-checks` runs one job per check on the PR, `land:ready` runs them
 * before it queues the PR. The preset scenario, the retirement
 * acknowledgement, the draft-audit receipt. Moved out of `land` when it
 * retired; the `check:ui` receipt went with its parser (ADR 0191 §6).
 */
import { spawnSync } from "node:child_process";
import { changedPaths } from "../check-lane";
import { ORIGIN_BASE } from "./branches";
import {
    draftAuditRefusal,
    owesDraftAuditReceipt,
} from "./draft-audit-receipt";
import { changedRetiredRows, retirementRefusal } from "./retirement-ack";
import {
    classifyScenarioSection,
    owesScenario,
    scenarioRefusal,
} from "./scenario-block";

function git(args: string[], cwd: string): string {
    const r = spawnSync("git", args, { cwd, encoding: "utf8" });
    if (r.status !== 0)
        throw new Error(`git ${args[0]} failed: ${r.stderr.trim()}`);
    return r.stdout.trim();
}

/**
 * The preset-scenario refusal (ADR 0044), computed tolerantly: a
 * diff-classification failure must not crash the check, so it degrades to
 * "allow" and says so.
 *
 * WHY THIS IS A GATE AT ALL. CLAUDE.md § Development cycle step 7 has always
 * required one scenario per new card/gameplay feature, and routed the insert
 * to "the orchestrator, post-merge". ADR 0110 retired the orchestrator and
 * `/next-ticket` never inherited the step, so the requirement survived only as
 * prose — and prose is not where invariants live (CLAUDE.md § Skills). Over
 * the 200 merged PRs before this landed, 42 carried a spec that was never
 * registered anywhere and 17 shipped a gameplay diff with no block and no
 * decline. Both halves are what this refusal and `seed:scenario` close.
 */
export function safeScenarioRefusal(
    cwd: string,
    prBody: string
): string | null {
    const verdict = classifyScenarioSection(prBody);
    let owes = false;
    try {
        owes = owesScenario(changedPaths(ORIGIN_BASE, cwd, true));
    } catch (err) {
        console.warn(
            `pr-refusals: could not classify the landing diff to check the preset scenario (${(err as Error).message}) — only a malformed block can refuse`
        );
    }
    return scenarioRefusal(verdict, owes);
}

/**
 * The retirement-marker refusal (issue #3049, ADR 0114 §1), computed the same
 * tolerant way the two above are: a git failure must not crash the check.
 *
 * WHY THIS IS A GATE. A retired card's lockfile row is the only copy of its
 * behaviour — the hand-written module is gone, and nobody reads a file that no
 * longer exists. `check:oracle` proves the row is what the compiler produces
 * and that the marker is not a lie; neither it nor Guard C asks whether a human
 * LOOKED at a marked row changing, which is the one thing that cannot be
 * derived offline. So the PR body carries it, exactly as it carries the preset
 * scenario and the `check:ui` receipt.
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
