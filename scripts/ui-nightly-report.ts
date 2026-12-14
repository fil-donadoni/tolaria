#!/usr/bin/env bun
/**
 * `bun run ui:nightly-report` — the nightly UI walk's consequence (ADR 0191
 * §6, issue #12435), run by `.github/workflows/ui-nightly.yml` after
 * `check:ui --all --report=<walk.json> --shots=<dir>`:
 *
 *   1. the visual diff: every shot against the previous night's of the same
 *      surface × viewport, `<out>/index.html` and, for each changed cell,
 *      last night, tonight and the diff under `<out>/changed/`;
 *   2. the issues: one per surface family with a broken cell, through
 *      Scheduled Health's filer (`lib/health-issues.ts`) — a `still red`
 *      comment the next night, a close the night it walks green
 *      (`lib/ui-nightly.ts`);
 *   3. `<out>/state.json` — this night's sha and the last green one, which
 *      the next night reads from `--previous`.
 *
 * Usage:
 *   bun run ui:nightly-report --shots <dir> --out <dir> --sha <sha>
 *       [--walk <walk.json>] [--previous <dir>] [--at <iso>]
 *       [--dry-run [--offline]]
 *
 *   --walk       what `check:ui --report=` wrote; absent = the walk reached
 *                no verdict (the machine, not the tree): no issue is touched
 *   --previous   the previous night's `<out>` (its `shots/` and `state.json`)
 *   --dry-run    prints the tracker actions, writes none (the tracker is
 *                still read); `--offline` reads none either
 *
 * Exit 0 whether the walk was red or green — the issues are the consequence;
 * 1 on a failed tracker write or an unreadable input; 2 on bad arguments.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
    apply,
    ensureLabel,
    openHealthIssues,
    printDry,
    PROJECT_REPO,
} from "./health-report";
import { reportLine } from "./lib/health-issues";
import {
    compareShotDirs,
    planUiNightly,
    visualSummaryLines,
    writeVisualReport,
    type WalkReport,
} from "./lib/ui-nightly";

/** What a night leaves for the next one. */
interface NightState {
    sha: string;
    at: string;
    /** The last sha a night walked with no broken cell. */
    lastGreen: string | null;
}

function usage(message: string): never {
    console.error(`ui:nightly-report: ${message}`);
    console.error(
        "usage: bun run ui:nightly-report --shots <dir> --out <dir> --sha <sha> [--walk <walk.json>] [--previous <dir>] [--at <iso>] [--dry-run [--offline]]"
    );
    process.exit(2);
}

function readJson<T>(path: string): T | null {
    if (!existsSync(path)) return null;
    try {
        return JSON.parse(readFileSync(path, "utf8")) as T;
    } catch {
        return null;
    }
}

function main(): number {
    let values;
    try {
        ({ values } = parseArgs({
            options: {
                walk: { type: "string" },
                shots: { type: "string" },
                previous: { type: "string" },
                out: { type: "string" },
                sha: { type: "string" },
                at: { type: "string" },
                "dry-run": { type: "boolean", default: false },
                offline: { type: "boolean", default: false },
            },
            strict: true,
        }));
    } catch (err) {
        usage((err as Error).message);
    }
    if (!values.shots) usage("--shots is required");
    if (!values.out) usage("--out is required");
    const sha = values.sha ?? "";
    if (!/^[0-9a-f]{7,40}$/.test(sha)) usage("--sha takes a commit sha");
    const at = values.at ?? new Date().toISOString();
    if (Number.isNaN(Date.parse(at))) usage(`--at ${at} is not a time`);
    const dryRun = values["dry-run"] ?? false;
    const offline = values.offline ?? false;
    if (offline && !dryRun)
        usage("--offline needs --dry-run: a real run writes to the tracker");

    const shots = resolve(values.shots);
    const out = resolve(values.out);
    const previousDir = values.previous ? resolve(values.previous) : null;
    const previous = previousDir
        ? readJson<NightState>(join(previousDir, "state.json"))
        : null;
    const prevShots =
        previousDir && existsSync(join(previousDir, "shots"))
            ? join(previousDir, "shots")
            : null;

    // 1. The visual diff.
    mkdirSync(out, { recursive: true });
    const compares = compareShotDirs(prevShots, shots);
    const ctxVisual = {
        sha,
        previousSha: prevShots === null ? null : (previous?.sha ?? null),
    };
    writeVisualReport(
        out,
        compares,
        ctxVisual,
        prevShots ? { prev: prevShots, cur: shots } : undefined
    );
    const summary = visualSummaryLines(compares, ctxVisual);

    // 2. The issues — only on a walk that reached a verdict.
    let failed = 0;
    let lastGreen = previous?.lastGreen ?? null;
    const walk = values.walk
        ? readJson<WalkReport>(resolve(values.walk))
        : null;
    if (walk === null) {
        summary.push(
            "issues: untouched — the walk reached no verdict (the machine, not the tree)"
        );
    } else {
        // Green = every row PASS: an all-INFRA night proved nothing.
        if (
            walk.rows.length > 0 &&
            walk.rows.every((r) => r.verdict === "PASS") &&
            walk.assertFailures.length === 0
        )
            lastGreen = sha;
        const plan = planUiNightly({
            ctx: { sha, at, repo: PROJECT_REPO, lastGreen },
            report: walk,
            open: offline ? [] : openHealthIssues(dryRun),
        });
        if (dryRun) for (const a of plan.actions) printDry(a);
        else {
            if (plan.actions.some((a) => a.kind === "create")) ensureLabel();
            for (const a of plan.actions) {
                try {
                    summary.push(`issues: ${apply(a)}`);
                } catch (err) {
                    failed++;
                    summary.push(
                        `issues: ${a.kind} failed: ${(err as Error).message.split("\n")[0]}`
                    );
                }
            }
        }
        summary.push(
            reportLine(plan.report, Date.now()).replace(
                /^health:report/,
                "ui:nightly-report"
            )
        );
    }

    // 3. What the next night reads.
    const state: NightState = { sha, at, lastGreen };
    writeFileSync(
        join(out, "state.json"),
        `${JSON.stringify(state, null, 2)}\n`
    );
    writeFileSync(join(out, "summary.md"), `${summary.join("\n")}\n`);
    for (const line of summary) console.log(line);
    return failed > 0 ? 1 : 0;
}

if (import.meta.main) process.exit(main());
