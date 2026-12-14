#!/usr/bin/env bun
/**
 * `bun run batch:gate` — the Batch Gate of ADR 0191 §2 (issue #12427): plans
 * what the diff owes (`lib/gate-plan.ts`) and runs it. It sits BESIDE
 * `check:lane`, switched off at the cut (issue #12433); `gate.yml` calls it,
 * one `--job` per runner.
 *
 * Usage:
 *   bun run batch:gate                     # plan HEAD against the base, run it
 *   bun run batch:gate --plan              # print the plan, run NOTHING
 *   bun run batch:gate --json [--plan]     # the plan (and verdict) as JSON
 *   bun run batch:gate --base=<ref>        # another base
 *   bun run batch:gate --red-on-base=<file>
 *        # tests red on the base (JSON array or one per line,
 *        # `file > suite > test` or a whole `file`): failing, they are forgiven
 *   bun run batch:gate --pr-body=<file>
 *        # the PR body: each `Repairs: <test>` line plans that test and makes
 *        # it count even when red on the base
 *   bun run batch:gate --job=<types|tests|bot>
 *        # one of the gate workflow's parallel jobs (`jobSteps`); without it,
 *        # the whole plan in one process
 *
 * Refuses a dirty tree, like `check:lane`: the derived-state step rewrites
 * files, and they are put back to HEAD when the run ends — the gate commits
 * nothing (ADR 0191 §2).
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ORIGIN_BASE } from "./lib/branches";
import { readBotBudget, readBotTestCosts } from "./lib/bot-test-costs";
import {
    failuresOf,
    GATE_JOBS,
    gateSteps,
    jobSteps,
    judgeFailures,
    parseRedList,
    parseRepairs,
    planGate,
    plannedTestCount,
    type GateJob,
    type GatePlan,
    type GateProject,
    type GateStep,
} from "./lib/gate-plan";
import { readLaneSentinels } from "./lib/lane-sentinels";
import { botTests, generalTests, reachIndex } from "./lib/test-reach";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const GATE = resolve(ROOT, "scripts", "gate.ts");

function git(args: string[], cwd: string): string {
    const r = spawnSync("git", args, { cwd, encoding: "utf8" });
    if (r.status !== 0)
        fail(`git ${args.join(" ")} failed: ${r.stderr.trim()}`);
    return r.stdout;
}

function fail(message: string): never {
    console.error(`batch:gate: ${message}`);
    process.exit(1);
}

function diffPaths(base: string, cwd: string, deleted: boolean): string[] {
    const filter = deleted ? [] : ["--diff-filter=d"];
    return git(["diff", "-z", "--name-only", ...filter, `${base}...HEAD`], cwd)
        .split("\0")
        .filter((p) => p.length > 0);
}

interface Args {
    base: string;
    plan: boolean;
    json: boolean;
    redOnBase: string | null;
    prBody: string | null;
    job: GateJob | null;
}

function parseArgs(argv: string[]): Args {
    const out: Args = {
        base: ORIGIN_BASE,
        plan: false,
        json: false,
        redOnBase: null,
        prBody: null,
        job: null,
    };
    for (const a of argv) {
        if (a === "--plan") out.plan = true;
        else if (a === "--json") out.json = true;
        else if (a.startsWith("--base=")) out.base = a.slice("--base=".length);
        else if (a.startsWith("--red-on-base="))
            out.redOnBase = a.slice("--red-on-base=".length);
        else if (a.startsWith("--pr-body="))
            out.prBody = a.slice("--pr-body=".length);
        else if (a.startsWith("--job=")) {
            const job = a.slice("--job=".length);
            if (!(GATE_JOBS as readonly string[]).includes(job))
                fail(`unknown job \`${job}\` — one of ${GATE_JOBS.join(", ")}`);
            out.job = job as GateJob;
        } else
            fail(
                `unknown argument \`${a}\` — usage: bun run batch:gate [--plan] [--json] [--base=<ref>] [--red-on-base=<file>] [--pr-body=<file>] [--job=<${GATE_JOBS.join("|")}>]`
            );
    }
    return out;
}

/** Read the tree into the planner's inputs and plan the diff. */
export function planTree(
    root: string,
    changed: readonly string[],
    present: readonly string[],
    repairs: readonly string[]
): GatePlan {
    const tests = new Map<string, GateProject>([
        ...generalTests(root),
        ...botTests(root),
    ]);
    const index = reachIndex<GateProject>(root, tests);
    return planGate({
        changed,
        present,
        tests,
        importsOf: index.importsOf,
        sentinels: (readLaneSentinels(root)?.sentinels ?? []).map(
            (s) => s.file
        ),
        repairs,
        botCosts: readBotTestCosts(root),
        botBudget: readBotBudget(root),
    });
}

/** The plan, human-readable. */
export function renderPlan(
    plan: GatePlan,
    head: string,
    job: GateJob | null = null
): string {
    const out: string[] = [
        `batch:gate — HEAD ${head.slice(0, 12)}, ${plan.files.length} changed path(s)${plan.harness ? ", harness touched" : ""}`,
        `type-check: ${plan.typecheck.join(" ")}`,
        `guards: ${plan.guards.admitted.map((g) => `${g.id} (${g.costS} s)`).join(", ") || "none"}`,
    ];
    for (const r of plan.guards.refused)
        out.push(`  not run: ${r.id} — ${r.reason}`);
    out.push(`tests: ${plan.tests.length} file(s)`);
    for (const t of plan.tests)
        out.push(`  ${t.file} [${t.project}] (${t.why})`);
    if (plan.bot.owed) {
        out.push(
            `Bot job: owed — ${plan.bot.reason}; ${plan.bot.refit}, then ${plan.bot.tests.length} bot file(s)`
        );
        for (const t of plan.bot.tests)
            out.push(`  ${t.file} [${t.project}] (${t.why})`);
        for (const l of plan.bot.left)
            out.push(`  left: ${l.file} — ${l.reason}`);
    } else out.push(`Bot job: not owed — ${plan.bot.reason}`);
    if (plan.skipped.length > 0) {
        out.push(`left to Scheduled Health: ${plan.skipped.length} file(s)`);
        for (const s of plan.skipped) out.push(`  ${s.file} — ${s.reason}`);
    }
    for (const id of plan.unknownRepairs)
        out.push(`declared repair names no test file: ${id}`);
    out.push(`total test files: ${plannedTestCount(plan)}`);
    const steps = job === null ? gateSteps(plan) : jobSteps(plan, job);
    out.push(job === null ? "steps:" : `steps of job \`${job}\`:`);
    for (const s of steps) out.push(`  [${s.id}] ${s.command}`);
    if (steps.length === 0) out.push("  none owed");
    return out.join("\n");
}

interface StepResult {
    id: string;
    ok: boolean;
    ms: number;
    output: string;
    exit: number;
}

/** Run one step through `gate.ts light`, streaming and capturing. */
function runStep(step: GateStep, cwd: string, json: boolean): StepResult {
    const t0 = Date.now();
    const r = spawnSync("bun", [GATE, "light", step.command], {
        cwd,
        encoding: "utf8",
        maxBuffer: 512 * 1024 * 1024,
    });
    const output = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    (json ? process.stderr : process.stdout).write(output);
    const exit = r.status ?? 1;
    return { id: step.id, ok: exit === 0, ms: Date.now() - t0, output, exit };
}

/** Put every path the run rewrote back to HEAD: the gate commits nothing. */
function restoreTree(cwd: string): void {
    const dirty = git(["diff", "-z", "--name-only", "HEAD"], cwd)
        .split("\0")
        .filter((p) => p.length > 0);
    if (dirty.length > 0) git(["checkout", "HEAD", "--", ...dirty], cwd);
}

function main(): void {
    const cwd = process.cwd();
    const args = parseArgs(process.argv.slice(2));
    if (git(["status", "--porcelain"], cwd).trim() !== "")
        fail(
            "working tree is dirty — commit first, so the plan describes HEAD"
        );
    const head = git(["rev-parse", "HEAD"], cwd).trim();
    const body = args.prBody === null ? "" : readFileSync(args.prBody, "utf8");
    const repairs = parseRepairs(body);
    const redOnBase =
        args.redOnBase === null
            ? []
            : parseRedList(readFileSync(args.redOnBase, "utf8"));
    const plan = planTree(
        cwd,
        diffPaths(args.base, cwd, true),
        diffPaths(args.base, cwd, false),
        repairs
    );

    const steps =
        args.job === null ? gateSteps(plan) : jobSteps(plan, args.job);

    if (args.plan) {
        console.log(
            args.json
                ? JSON.stringify({ head, plan, steps }, null, 2)
                : renderPlan(plan, head, args.job)
        );
        return;
    }

    if (!args.json) console.log(renderPlan(plan, head, args.job));
    const results: StepResult[] = [];
    const failing: string[] = [];
    let unattributed: string | null = null;
    let stepRed: string | null = null;
    try {
        for (const step of steps) {
            const r = runStep(step, cwd, args.json);
            results.push(r);
            if (r.ok) continue;
            if (!step.tests) {
                stepRed = step.id;
                break;
            }
            const f = failuresOf(r.output, r.exit);
            failing.push(...f.failing);
            unattributed ??= f.unattributed;
        }
    } finally {
        restoreTree(cwd);
    }
    const verdict = judgeFailures({
        failing,
        redOnBase,
        repairs,
        unattributed,
    });
    const ok =
        stepRed === null && verdict.ok && plan.unknownRepairs.length === 0;
    const receipt = {
        head,
        ok,
        stepRed,
        steps: results.map(({ id, ok, ms }) => ({ id, ok, ms })),
        verdict,
    };
    if (args.json) console.log(JSON.stringify(receipt, null, 2));
    else {
        console.log("\nbatch:gate receipt");
        for (const s of receipt.steps)
            console.log(
                `  ${s.ok ? "PASS" : "FAIL"} ${s.id} (${(s.ms / 1000).toFixed(1)} s)`
            );
        if (stepRed) console.log(`  red: step ${stepRed}`);
        for (const id of plan.unknownRepairs)
            console.log(`  red: declared repair names no test file: ${id}`);
        for (const id of verdict.ignored)
            console.log(`  forgiven (red on the base): ${id}`);
        for (const id of verdict.counted) console.log(`  counted: ${id}`);
        if (verdict.unattributed)
            console.log(`  unattributed: ${verdict.unattributed}`);
        console.log(`batch:gate: ${ok ? "GREEN" : "RED"}`);
    }
    process.exit(ok ? 0 : 1);
}

if (import.meta.main) main();
