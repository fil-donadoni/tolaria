#!/usr/bin/env bun
/**
 * `bun run health:report` — Scheduled Health's whole consequence (ADR 0191
 * §3, issue #12428): read a full-suite run's log, write to the tracker. One
 * issue per failure family (`lib/health-issues.ts`), a `still red` comment
 * while it persists, a close when it is green again. No revert, no bisect, no
 * hold. Mail is GitHub's own issue notification.
 *
 * It also writes the machine-readable list of tests red on the run's sha
 * (`--out`, default `.claude/telemetry/health/red-tests.json`) — what the gate
 * planner reads — and reads the previous one for the last green sha, the start
 * of the commit range an issue names.
 *
 * Usage:
 *   bun run health:report --log <path> [--sha <sha>] [--at <iso>]
 *       [--out <path>] [--last-green <sha>] [--dry-run [--offline]]
 *
 *   --sha         the gated sha; default: the log's file name when it is one
 *                 (`<sha12>.log`, the old health's naming)
 *   --last-green  overrides the previous red-tests file's `lastGreen`
 *   --dry-run     prints the actions and the report, writes nothing (the
 *                 tracker is still READ, so a dry run shows comment vs create;
 *                 an unreadable tracker counts as no open issue)
 *   --offline     with --dry-run: reads no tracker either — no open health
 *                 issue, every known red's issue taken as open
 *
 * Exit 0 whether the run was red or green — the issues are the consequence;
 * exit 1 on an unreadable log or a failed tracker write; exit 2 on bad
 * arguments.
 */

import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { setBoardPriority } from "./lib/board-priority";
import { gh } from "./lib/gh";
import {
    HEALTH_LABEL,
    KNOWN_REDS,
    parseHealthLog,
    parseMarker,
    planHealthReport,
    redTestsFile,
    reportLine,
    runFailures,
    type HealthAction,
    type OpenHealthIssue,
    type RedTestsFile,
    UI_WALK_STEP,
} from "./lib/health-issues";

const PROJECT_OWNER = process.env.TOLARIA_PROJECT_OWNER ?? "fil-donadoni";
const PROJECT_NUMBER = process.env.TOLARIA_PROJECT_NUMBER ?? "2";
export const PROJECT_REPO =
    process.env.TOLARIA_PROJECT_REPO ?? "fil-donadoni/tolaria";

const DEFAULT_OUT = join(".claude", "telemetry", "health", "red-tests.json");

function usage(message: string): never {
    console.error(`health:report: ${message}`);
    console.error(
        "usage: bun run health:report --log <path> [--sha <sha>] [--at <iso>] [--out <path>] [--last-green <sha>] [--dry-run [--offline]]"
    );
    process.exit(2);
}

function readPrevious(path: string): RedTestsFile | null {
    if (!existsSync(path)) return null;
    try {
        return JSON.parse(readFileSync(path, "utf8")) as RedTestsFile;
    } catch {
        return null;
    }
}

export function openHealthIssues(dryRun: boolean): OpenHealthIssue[] {
    let raw: string;
    try {
        raw = gh([
            "issue",
            "list",
            "--repo",
            PROJECT_REPO,
            "--state",
            "open",
            "--label",
            HEALTH_LABEL,
            "--limit",
            "200",
            "--json",
            "number,createdAt,body",
        ]);
    } catch (err) {
        if (!dryRun) throw err;
        console.error(
            `health:report: the tracker is unreadable (${(err as Error).message.split("\n")[0]}) — the dry run assumes no open health issue`
        );
        return [];
    }
    const out: OpenHealthIssue[] = [];
    for (const i of JSON.parse(raw) as {
        number: number;
        createdAt: string;
        body: string;
    }[]) {
        const marker = parseMarker(i.body);
        if (marker === null) {
            console.error(
                `health:report: issue #${i.number} wears \`${HEALTH_LABEL}\` and has no family marker — skipped`
            );
            continue;
        }
        out.push({ number: i.number, createdAt: i.createdAt, marker });
    }
    return out;
}

/** The known reds whose issue is still open: only those are exempt. */
function openKnownIssues(): Set<number> {
    const open = new Set<number>();
    for (const issue of new Set(KNOWN_REDS.map((k) => k.issue))) {
        try {
            const state = gh([
                "issue",
                "view",
                String(issue),
                "--repo",
                PROJECT_REPO,
                "--json",
                "state",
                "--jq",
                ".state",
            ]).trim();
            if (state === "OPEN") open.add(issue);
        } catch {
            // Unreadable: keep it exempt rather than file a duplicate of it.
            open.add(issue);
        }
    }
    return open;
}

function withBodyFile<T>(body: string, fn: (path: string) => T): T {
    const dir = mkdtempSync(join(tmpdir(), "health-report-"));
    try {
        const path = join(dir, "body.md");
        writeFileSync(path, body);
        return fn(path);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

export function ensureLabel(): void {
    gh([
        "label",
        "create",
        HEALTH_LABEL,
        "--repo",
        PROJECT_REPO,
        "--color",
        "B60205",
        "--description",
        "Filed by Scheduled Health: one failure family (health:report)",
        "--force",
    ]);
}

export function apply(a: HealthAction): string {
    if (a.kind === "create") {
        const url = withBodyFile(a.body, (path) =>
            gh([
                "issue",
                "create",
                "--repo",
                PROJECT_REPO,
                "--title",
                a.title,
                "--body-file",
                path,
                ...a.labels.flatMap((l) => ["--label", l]),
            ]).trim()
        );
        const n = Number(/\/issues\/(\d+)/.exec(url)?.[1]);
        if (!Number.isInteger(n))
            throw new Error(`gh issue create printed no issue url: ${url}`);
        try {
            setBoardPriority(n, a.band, {
                owner: PROJECT_OWNER,
                projectNumber: PROJECT_NUMBER,
                repo: PROJECT_REPO,
            });
        } catch (err) {
            // A later run finds the issue by its marker and never sets the
            // band again: name the issue so a human sets it.
            throw new Error(
                `created issue #${n} but could not set its board band ${a.band} — set it by hand: ${(err as Error).message.split("\n")[0]}`
            );
        }
        return `created issue #${n} (${a.band}) — ${a.title}`;
    }
    if (a.kind === "comment") {
        withBodyFile(a.comment, (path) =>
            gh([
                "issue",
                "comment",
                String(a.issue),
                "--repo",
                PROJECT_REPO,
                "--body-file",
                path,
            ])
        );
        withBodyFile(a.body, (path) =>
            gh([
                "issue",
                "edit",
                String(a.issue),
                "--repo",
                PROJECT_REPO,
                "--title",
                a.title,
                "--body-file",
                path,
            ])
        );
        return `still red: issue #${a.issue}`;
    }
    gh([
        "issue",
        "close",
        String(a.issue),
        "--repo",
        PROJECT_REPO,
        "--comment",
        a.comment,
    ]);
    return `green again: closed issue #${a.issue}`;
}

export function printDry(a: HealthAction): void {
    if (a.kind === "create") {
        console.log(`\n=== would CREATE: ${a.title}`);
        console.log(`labels: ${a.labels.join(", ")} · band: ${a.band}`);
        console.log(a.body);
    } else if (a.kind === "comment") {
        console.log(
            `\n=== would COMMENT on issue #${a.issue} (and move its marker to this sha)`
        );
        console.log(a.comment);
    } else {
        console.log(`\n=== would CLOSE issue #${a.issue}`);
        console.log(a.comment);
    }
}

function main(): void {
    let values;
    try {
        ({ values } = parseArgs({
            options: {
                log: { type: "string" },
                sha: { type: "string" },
                at: { type: "string" },
                out: { type: "string" },
                "last-green": { type: "string" },
                "dry-run": { type: "boolean", default: false },
                offline: { type: "boolean", default: false },
            },
            strict: true,
        }));
    } catch (err) {
        usage((err as Error).message);
    }
    if (!values.log) usage("--log is required");
    const logPath = resolve(values.log);
    const fromName = basename(logPath).replace(/\.log$/, "");
    const sha =
        values.sha ??
        (/^[0-9a-f]{7,40}$/.test(fromName) ? fromName : undefined);
    if (sha === undefined || !/^[0-9a-f]{7,40}$/.test(sha))
        usage("--sha is required when the log's name is not a sha");
    const at = values.at ?? new Date().toISOString();
    if (Number.isNaN(Date.parse(at))) usage(`--at ${at} is not a time`);
    const dryRun = values["dry-run"] ?? false;
    const offline = values.offline ?? false;
    if (offline && !dryRun)
        usage("--offline needs --dry-run: a real run writes to the tracker");
    const outPath = resolve(values.out ?? DEFAULT_OUT);

    let text: string;
    try {
        text = readFileSync(logPath, "utf8");
    } catch (err) {
        console.error(
            `health:report: cannot read ${logPath}: ${(err as Error).message}`
        );
        process.exit(1);
    }
    const steps = parseHealthLog(text);
    if (steps.length === 0) {
        console.error(
            `health:report: ${logPath} records no step (no \`===== … (exit N) =====\` header)`
        );
        process.exit(1);
    }
    const previous = readPrevious(outPath);
    const ctx = {
        sha,
        at,
        repo: PROJECT_REPO,
        lastGreen: values["last-green"] ?? previous?.lastGreen?.sha ?? null,
    };
    const failures = runFailures(steps);
    const plan = planHealthReport({
        ctx,
        failures,
        // The nightly UI walk's issues share the label and are its own
        // (`bun run ui:nightly-report`, issue #12435).
        open: offline
            ? []
            : openHealthIssues(dryRun).filter(
                  (i) => i.marker.step !== UI_WALK_STEP
              ),
        openKnown: offline
            ? new Set(KNOWN_REDS.map((k) => k.issue))
            : openKnownIssues(),
    });
    const file = redTestsFile({
        ctx,
        failures,
        known: plan.report.known,
        previous,
    });

    if (dryRun) {
        for (const a of plan.actions) printDry(a);
        console.log(
            `\nwould write ${outPath}: ${file.red.length} red test(s), ${file.redSteps.length} red step(s)`
        );
        console.log(reportLine(plan.report, Date.now()));
        return;
    }
    let failed = 0;
    if (plan.actions.some((a) => a.kind === "create")) ensureLabel();
    for (const a of plan.actions) {
        try {
            console.log(`health:report: ${apply(a)}`);
        } catch (err) {
            failed++;
            console.error(
                `health:report: ${a.kind} failed: ${(err as Error).message.split("\n")[0]}`
            );
        }
    }
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(file, null, 2)}\n`);
    console.log(reportLine(plan.report, Date.now()));
    if (failed > 0) process.exit(1);
}

if (import.meta.main) main();
