#!/usr/bin/env bun
// `bun run pr:body-check --body-file <path>` — every line a PR body owes,
// decided BEFORE the PR exists (issue #10394). `deny-guard.sh` § 9 runs it on
// `gh pr create` / `gh pr edit --body-file`, so a body that would be refused
// never becomes a PR. It names EVERY missing line at once, with the line to
// paste.
//
// Since the cut (ADR 0191 §5) a PR is SHORT: it owes no receipt
// of any kind — no `proof-receipt`, no `check:ui` receipt, no preset scenario.
// What is left:
//
//   docs      the `Docs: <files>` / `Docs: none (<why>)` line (CLAUDE.md
//             § Development cycle)
//   convex-io the `Convex I/O:` line, when the diff reaches Convex data (ADR
//             0188)
//   lowering  the `Lowering:` line, when the diff adds a state field or a
//             stack-object key (ADR 0189)
//   review    the `review: <level> · <model> · blocking N · minor M` line
//             of a code diff
//   retired-rows / draft-audit / robustness-baseline — the `pr-checks` ones,
//             until the guard table places each one
//
// The diff is `origin/<base>...HEAD` of the working tree (run it in the
// branch's worktree).
//
// Exit 0 = the body owes nothing more, 2 = refused (one line per missing
// piece), anything else = could not decide (the hook fails open on it).

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
    changedPaths,
    classifyLane,
    contentClasses,
    type Lane,
} from "./check-lane";
import { ORIGIN_BASE } from "./lib/branches";
import {
    addedLinesByPath,
    convexDataReach,
    type ConvexDiff,
} from "./lib/convex-io";
import {
    LOWERING_DISPOSITIONS_PATH,
    newStateKeys,
} from "./lib/lowering-ratchet";
import { dispositionRevisions } from "./lib/lowering-revisions";
import { safeReviewLineRefusal } from "./lib/review-line";
import { pureRevertOf } from "./lib/revert-restores";
import { runPrCheck, type PrCheckContext, type PrCheckName } from "./pr-checks";

/** The `Docs:` line CLAUDE.md step 10 asks of every PR. */
const DOCS_LINE_RE = /^Docs: \S/m;

/** The ADR 0188 line, owed only by a diff that reaches Convex data. */
const CONVEX_IO_LINE_RE = /^Convex I\/O: \S/m;

/** The ADR 0189 line, owed only by a diff that adds a state field. */
const LOWERING_LINE_RE = /^Lowering: \S/m;

/** The `pr-checks` refusals that read only the body and the diff. */
export const BODY_PR_CHECKS: readonly PrCheckName[] = [
    "retired-rows",
    "draft-audit",
    "robustness-baseline",
];

export interface BodyCheckInput {
    lane: Lane;
    prBody: string;
    /** `pr-checks` refusals, by name (null = pass). */
    prChecks: Partial<Record<PrCheckName, string | null>>;
    /** The review line refused (`safeReviewLineRefusal`; null = passes). */
    reviewRefusal?: string | null;
    /** What `convexDataReach` judges. */
    convexDiff: ConvexDiff;
    /** The state fields and stack-object keys the diff adds (`newStateKeys`). */
    addedStateKeys: readonly string[];
}

export interface BodyCheckResult {
    refusals: string[];
    notes: string[];
}

/** The decision, pure over its inputs. */
export function bodyCheck(input: BodyCheckInput): BodyCheckResult {
    const refusals: string[] = [];
    const notes: string[] = [];
    if (!DOCS_LINE_RE.test(input.prBody))
        refusals.push(
            "docs — every PR states `Docs: <files>` or `Docs: none (<why>)` on its own line (CLAUDE.md § Development cycle)"
        );
    const reached = convexDataReach(input.convexDiff);
    if (reached !== null && !CONVEX_IO_LINE_RE.test(input.prBody))
        refusals.push(
            `convex-io — ${reached} reaches Convex data: add \`Convex I/O: <analysis>\` or \`Convex I/O: none (<why>)\` on its own line (ADR 0188, docs/agents/convex-io.md)`
        );
    if (input.addedStateKeys.length > 0 && !LOWERING_LINE_RE.test(input.prBody))
        refusals.push(
            `lowering — the diff adds ${input.addedStateKeys.join(", ")}: add \`Lowering: <field> — <spec field it lowers to, or why it is inert or out of scope>\` on its own line (ADR 0189)`
        );
    if (input.reviewRefusal) refusals.push(`review — ${input.reviewRefusal}`);
    for (const name of BODY_PR_CHECKS) {
        const r = input.prChecks[name];
        if (r) refusals.push(`${name} — ${r}`);
    }
    return { refusals, notes };
}

function bodyFileOf(args: string[]): string | null {
    const i = args.indexOf("--body-file");
    return i >= 0 && args[i + 1] ? args[i + 1] : null;
}

function git(cwd: string, args: string[]): string {
    const r = spawnSync("git", args, {
        cwd,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
    });
    if (r.status !== 0)
        throw new Error(
            `git ${args.join(" ")}: ${r.error?.message ?? r.stderr.trim()}`
        );
    return r.stdout;
}

/** The lines the branch adds under the two trees `convexDataReach` reads. */
function convexAddedLines(cwd: string): ConvexDiff["added"] {
    return addedLinesByPath(
        git(cwd, [
            "-c",
            "core.quotePath=false",
            "diff",
            "-U0",
            "--no-color",
            "--no-ext-diff",
            "--src-prefix=a/",
            "--dst-prefix=b/",
            `${ORIGIN_BASE}...HEAD`,
            "--",
            "convex",
            "src",
        ])
    );
}

/** The state fields and stack-object keys the branch adds. */
async function addedStateKeys(
    cwd: string,
    changed: readonly string[]
): Promise<string[]> {
    if (!changed.includes(LOWERING_DISPOSITIONS_PATH)) return [];
    const { before, after } = await dispositionRevisions(cwd, ORIGIN_BASE);
    return newStateKeys(before, after);
}

/** The robustness baseline of the BRANCH's tree: the hook runs this script
 *  from the primary checkout, whose module copy is the base's. */
async function branchBaseline(
    cwd: string
): Promise<PrCheckContext["baseline"]> {
    const file = resolve(cwd, "convex/gre/ai/blade/robustnessBaseline.ts");
    if (!existsSync(file)) return undefined;
    return (
        (await import(file)) as {
            ROBUSTNESS_BASELINE: PrCheckContext["baseline"];
        }
    ).ROBUSTNESS_BASELINE;
}

async function main(): Promise<number> {
    const file = bodyFileOf(process.argv.slice(2));
    if (file === null) {
        console.error("usage: bun run pr:body-check --body-file <path>");
        return 1;
    }
    const cwd = process.cwd();
    const prBody = readFileSync(file, "utf8");
    const all = changedPaths(ORIGIN_BASE, cwd, true);
    const present = changedPaths(ORIGIN_BASE, cwd, false);
    // The lane exactly as `land:ready` plans it (`preQueueGate`).
    const plan = classifyLane(
        all,
        present,
        undefined,
        contentClasses(all, ORIGIN_BASE, cwd),
        undefined,
        undefined,
        undefined,
        pureRevertOf(ORIGIN_BASE, cwd)
    );
    const baseline = await branchBaseline(cwd);
    const prChecks: Partial<Record<PrCheckName, string | null>> = {};
    for (const name of BODY_PR_CHECKS)
        prChecks[name] = runPrCheck(name, {
            cwd,
            prBody,
            ...(baseline ? { baseline } : {}),
        }).refusal;
    const { refusals, notes } = bodyCheck({
        lane: plan.lane,
        prBody,
        convexDiff: { paths: all, added: convexAddedLines(cwd) },
        addedStateKeys: await addedStateKeys(cwd, all),
        prChecks,
        reviewRefusal: safeReviewLineRefusal(cwd, prBody),
    });
    for (const n of notes) console.log(`pr:body-check: NOTE — ${n}`);
    if (refusals.length === 0) {
        console.log(
            `pr:body-check: ok (${plan.lane} lane, base ${ORIGIN_BASE})`
        );
        return 0;
    }
    console.error(
        `pr:body-check: the body (${plan.lane} lane) is missing ${refusals.length} owed line(s):`
    );
    for (const r of refusals) console.error(`  ✗ ${r}`);
    return 2;
}

if (import.meta.main) {
    main().then(
        (code) => process.exit(code),
        (e: unknown) => {
            console.error(
                `pr:body-check: could not decide — ${(e as Error).message}`
            );
            process.exit(1);
        }
    );
}
