#!/usr/bin/env bun
// `bun run pr:checks <name|all>` — the refusals a PR answers before it merges,
// as PR checks (ADR 0156 Amendment I).
//
// One reading, two callers: `.github/workflows/pr-check.yml` runs one job per
// check (`docs/guides/github-pipeline.md`), `land:ready` runs them all before
// it queues a PR.
//
//   ui-receipt          the `check:ui` receipt, re-derived from the diff's scope
//   scenario            the `## Preset scenario` block (ADR 0044)
//   retired-rows        the `## Retired rows` line (ADR 0114 §1)
//   robustness-baseline a PR that closes a baseline row's owner leaves the row
//   draft-audit         the `draft:audit:` receipt, re-derived (issue #8895)
//   repair-proof        a declared repair of the standing RED re-runs the
//                       verdict's failing tests green (issue #5462)
//
// Inputs: the PR body in `PR_BODY` (a workflow passes it through `env:`, never
// interpolated into a shell line; on a re-run the live body, `jobPrBody`), or
// `--pr <N>` read with `gh`. The diff is
// `origin/<base>...HEAD` of the working tree — on a runner, the merge ref.
// Exit 0 = every named check passed, 1 = at least one refused (one line each).

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROBUSTNESS_BASELINE } from "../convex/gre/ai/blade/robustnessBaseline";
import { onHostedRunner } from "./lib/hosted-runner";
import { ORIGIN_BASE } from "./lib/branches";
import { gh } from "./lib/gh";
import {
    closingIssueRefs,
    redLandGate,
    type LandingKind,
} from "./lib/red-land-gate";
import {
    lineageRedStands,
    readVerdictLineage,
    verdictStore,
    type Lineage,
    type VerdictStore,
} from "./lib/health-verdict-store";
import { robustnessBaselineRefusal } from "./lib/robustness-baseline-refusal";
import { pivotRepairIssues } from "./lib/health-pivot";
import {
    SKIN_RECEIPT_REFUSAL,
    safeDraftAuditRefusal,
    safeRetirementRefusal,
    safeScenarioRefusal,
    safeSkinReceiptInvalid,
} from "./lib/pr-refusals";
import {
    fileReadsFittedWeights,
    repairProofOf,
    repairProofRun,
    type RepairProof,
} from "./lib/repair-proof";

export const PR_CHECK_NAMES = [
    "ui-receipt",
    "scenario",
    "retired-rows",
    "robustness-baseline",
    "repair-proof",
    "draft-audit",
] as const;
export type PrCheckName = (typeof PR_CHECK_NAMES)[number];

/** The checks a session no longer owes since the cut (ADR 0191 §5, issue
 *  #12433): no verified receipt of any kind, no preset scenario, and no RED
 *  whose repair must be proven. They stay runnable by name until issue
 *  #12440 deletes them. */
export const RETIRED_AT_THE_CUT: readonly PrCheckName[] = [
    "ui-receipt",
    "scenario",
    "repair-proof",
];

/** What `land:ready` still refuses on: the guards issue #12436 has yet to
 *  place (gate, Scheduled Health, or deleted). */
export const LAND_CHECK_NAMES: readonly PrCheckName[] = PR_CHECK_NAMES.filter(
    (n) => !RETIRED_AT_THE_CUT.includes(n)
);

/** What a check needs besides the tree: the PR body and, for the repair
 *  proof, the two impure reads and the test runner (injected in tests). */
export interface PrCheckContext {
    cwd: string;
    prBody: string;
    baseline?: typeof ROBUSTNESS_BASELINE;
    lineage?: () => Lineage & { error?: string };
    repairIssues?: () => number[];
    /** One exit code per test file, in order. */
    runTests?: (tests: readonly string[], cwd: string) => readonly number[];
    /** Whether this runs on a GitHub-hosted runner (no reader key here). */
    hosted?: () => boolean;
    /** Whether a test file's verdict rests on the weights fitted from the
     *  private pack (`fileReadsFittedWeights`). */
    readsFittedWeights?: (file: string, cwd: string) => boolean;
}

/** A check's answer: null = pass, a string = the refusal, `note` = passed but
 *  could not decide (printed, never silent). */
export interface PrCheckResult {
    refusal: string | null;
    note?: string;
}

/** The repair proof (issue #5639, `lib/repair-proof.ts`): a PR that
 *  closes a `/health-fix` issue of the standing RED must make at least one of
 *  the verdict's failing test files pass — its share of a RED that may have
 *  several culprits (issue #7448); the rest stay red in a note, and the RED
 *  clears only when health sees every one green. Breaking a test that was
 *  green is the lane's to catch. Not a repair, or no RED standing → passes.
 *  An unreadable verdict store passes WITH a note — the check cannot decide. */
export function repairProofCheck(ctx: PrCheckContext): PrCheckResult {
    const lineage = (ctx.lineage ?? defaultLineage(ctx.cwd))();
    if (lineage.error)
        return {
            refusal: null,
            note: `repair proof: the health verdict store could not be read (${lineage.error}) — not provable here`,
        };
    const red = lineageRedStands(lineage.kind);
    const gate = redLandGate({
        red,
        prBody: ctx.prBody,
        repairIssues: red
            ? (ctx.repairIssues ?? (() => pivotRepairIssues(ctx.cwd)))()
            : [],
    });
    const kind: LandingKind | undefined =
        gate.kind === "proceed" ? gate.landing : undefined;
    const proof: RepairProof | undefined = repairProofOf(lineage, kind);
    if (!proof) return { refusal: null };
    const tests = proof.tests.filter((t) => existsSync(resolve(ctx.cwd, t)));
    if (tests.length === 0)
        return {
            refusal: null,
            note: `repair proof: no failing test the RED verdict names exists here — unproved, the RED stands until health`,
        };
    // Hosted, no reader key (issue #6563): a test over the weights fitted
    // from the private pack cannot be proved here, and a skip must not read
    // as green — so it is not run at all, and named in the note. `land:ready`, or a keyed
    // self-hosted run, stays the authority on it.
    const hosted = (ctx.hosted ?? onHostedRunner)();
    const readsWeights = ctx.readsFittedWeights ?? fileReadsFittedWeights;
    const unprovable = hosted
        ? tests.filter((t) => readsWeights(t, ctx.cwd))
        : [];
    const provable = tests.filter((t) => !unprovable.includes(t));
    const unprovableNote =
        unprovable.length > 0
            ? `repair proof: ${unprovable.join(", ")} read the weights fitted from the private Verdict pack, and this check holds no reader key — not provable here; land:ready and health run them`
            : undefined;
    if (provable.length === 0) return { refusal: null, note: unprovableNote };
    const status = (ctx.runTests ?? repairProofRun)(provable, ctx.cwd);
    const stillRed = provable.filter((_, i) => status[i] !== 0);
    if (stillRed.length === provable.length)
        return {
            refusal: `repair of RED @ ${proof.redSha.slice(0, 8)}: its failing tests still fail on this PR (${provable.join(", ")}) — a repair that leaves them red repairs nothing`,
        };
    const shareNote =
        stillRed.length > 0
            ? `repair proof: green on its share (${provable.filter((t) => !stillRed.includes(t)).join(", ")}); still red: ${stillRed.join(", ")} — another culprit's, the RED stands until health sees them green`
            : undefined;
    const note = [shareNote, unprovableNote].filter(Boolean).join("\n");
    return { refusal: null, ...(note ? { note } : {}) };
}

function defaultLineage(cwd: string): () => Lineage & { error?: string } {
    return () => readVerdictLineage((): VerdictStore => verdictStore(cwd));
}

/** One check by name. Pure but for the git/gh/vitest reads each reaches. */
export function runPrCheck(
    name: PrCheckName,
    ctx: PrCheckContext
): PrCheckResult {
    switch (name) {
        case "ui-receipt":
            return {
                refusal: safeSkinReceiptInvalid(ctx.cwd, ctx.prBody)
                    ? SKIN_RECEIPT_REFUSAL
                    : null,
            };
        case "scenario":
            return { refusal: safeScenarioRefusal(ctx.cwd, ctx.prBody) };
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
        case "repair-proof":
            return repairProofCheck(ctx);
    }
}

function parseNames(args: string[]): PrCheckName[] | string {
    const named = args.filter((a) => !a.startsWith("--") && !/^\d+$/.test(a));
    if (named.length === 0 || named.includes("all")) return [...PR_CHECK_NAMES];
    const bad = named.filter(
        (n) => !(PR_CHECK_NAMES as readonly string[]).includes(n)
    );
    return bad.length > 0
        ? `unknown check ${bad.join(", ")} — one of ${PR_CHECK_NAMES.join(", ")}, all`
        : (named as PrCheckName[]);
}

/**
 * The body a job judges (issue #8291). A re-run replays its event's payload, so
 * `PR_BODY` is the body as it was when the run was CREATED, and re-running the
 * cancelled half of a push plus a body edit would judge the body from before
 * the edit: a false red, on a highest-suite check, is a false `land-failed`. So
 * from the second attempt on the live body wins. Unreadable → the payload's,
 * said: a first attempt judges that one too.
 */
export function jobPrBody(
    env: Record<string, string | undefined>,
    deps: {
        readEvent: (path: string) => string;
        readBody: (repo: string, pr: number) => string;
        warn: (line: string) => void;
    }
): string {
    const payload = env.PR_BODY ?? "";
    if (Number(env.GITHUB_RUN_ATTEMPT ?? "1") <= 1) return payload;
    try {
        const event = JSON.parse(
            deps.readEvent(env.GITHUB_EVENT_PATH ?? "")
        ) as {
            pull_request: { number: number };
        };
        return deps.readBody(
            env.GITHUB_REPOSITORY ?? "",
            event.pull_request.number
        );
    } catch (e) {
        deps.warn(
            `pr:checks: re-run judging the event's PR body, the live one is unreadable (${(e as Error).message.split("\n")[0]})`
        );
        return payload;
    }
}

function prBodyOf(args: string[]): string {
    const i = args.indexOf("--pr");
    if (i >= 0 && args[i + 1])
        return (
            JSON.parse(gh(["pr", "view", args[i + 1], "--json", "body"])) as {
                body: string;
            }
        ).body;
    return jobPrBody(process.env, {
        readEvent: (path) => readFileSync(path, "utf8"),
        // REST, not `gh pr view`: this job's token has no `pull-requests`
        // scope, and a public repository's PR needs none over REST.
        readBody: (repo, pr) =>
            (
                JSON.parse(gh(["api", `repos/${repo}/pulls/${pr}`])) as {
                    body: string | null;
                }
            ).body ?? "",
        warn: (line) => console.warn(line),
    });
}

function main(): number {
    const args = process.argv.slice(2);
    const names = parseNames(args);
    if (typeof names === "string") {
        console.error(`pr:checks: ${names}`);
        return 2;
    }
    const ctx: PrCheckContext = {
        cwd: process.cwd(),
        prBody: prBodyOf(args),
    };
    let failed = 0;
    for (const name of names) {
        const r = runPrCheck(name, ctx);
        if (r.note) console.warn(`pr:checks ${name}: NOTE — ${r.note}`);
        if (r.refusal) {
            failed++;
            console.error(`pr:checks ${name}: REFUSED — ${r.refusal}`);
        } else console.log(`pr:checks ${name}: ok (base ${ORIGIN_BASE})`);
    }
    return failed === 0 ? 0 : 1;
}

if (import.meta.main) process.exit(main());
