#!/usr/bin/env bun
// `bun run playbook:moderate` — an agent moderates every designated player's
// decision before it can become a Playbook entry (ADR 0187 Amendment II,
// issue #11718). How to run it: `docs/guides/playbook-export.md`
// § Moderating designated players' decisions.
//
// The records are captured in production and kept in the Verdict Store's
// bucket under `playbook-designated/`; this machine reads them with its read
// key and never writes the bucket. The rulings go to a directory of the
// owner's choosing outside the checkout (`--rulings`), one file per record,
// created once and never rewritten — a rejection is final.
//
//   plan    reads every record, keeps those no ruling names, renders them
//           (the engine half, in the blade vitest config) and prints the
//           count per source and the estimated spend — no model, no ruling
//   judge   rejects the records whose position did not rebuild, asks the
//           model about every other one and writes each ruling
//   report  admitted / rejected per source and per reason, and a private
//           reading sample of rejections
import { spawn } from "node:child_process";
import {
    existsSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { readDesignatedDecisions } from "../convex/gre/ai/playbook/designated";
import { isInsideCheckout } from "./lib/playbook-export";
import {
    formatModerationReport,
    mechanicalRulingOf,
    moderateRows,
    parseModerationReply,
    parsePlaybookModerateArgs,
    rejectionSample,
    unruledRecords,
    type MechanicalRecord,
    type RenderedRecord,
} from "./lib/playbook-moderate";
import { approvedGuidance, estimateSpendUsd } from "./lib/playbook-synthetic";
import { claudeCliCall } from "./lib/verdict-judge-model";
import { readRulingsDir, writeRulingOnce } from "./lib/playbook-rulings";
import { machineVerdictStoreReader } from "./lib/verdict-store";

const ENGINE_SPEC = "convex/gre/ai/blade/__tests__/playbook-moderate.spec.ts";

function readJsonLines<T>(path: string): T[] {
    if (!existsSync(path)) return [];
    return readFileSync(path, "utf8")
        .split("\n")
        .filter((l) => l.trim().length > 0)
        .map((l) => JSON.parse(l) as T);
}

function runEngine(
    root: string,
    env: Record<string, string>,
    logPath: string
): Promise<number> {
    return new Promise((done) => {
        const child = spawn(
            "bunx",
            [
                "vitest",
                "run",
                "--config",
                "vitest.blade.config.ts",
                ENGINE_SPEC,
            ],
            { cwd: root, env: { ...process.env, ...env } }
        );
        const chunks: Buffer[] = [];
        child.stdout.on("data", (c: Buffer) => chunks.push(c));
        child.stderr.on("data", (c: Buffer) => chunks.push(c));
        child.on("close", (code) => {
            writeFileSync(logPath, Buffer.concat(chunks));
            done(code ?? 1);
        });
    });
}

async function main(): Promise<void> {
    const root = process.cwd();
    const args = parsePlaybookModerateArgs(process.argv.slice(2));
    const run = resolve(args.run);
    const rulingsDir = resolve(args.rulings);
    for (const dir of [run, rulingsDir]) {
        if (isInsideCheckout(root, dir)) {
            throw new Error(
                `${dir} is inside the checkout: a player's decisions and their rulings are never published with the code (ADR 0187)`
            );
        }
    }
    mkdirSync(run, { recursive: true });
    mkdirSync(rulingsDir, { recursive: true });
    const recordsPath = join(run, "records.jsonl");
    const renderedPath = join(run, "rendered.jsonl");
    const mechanicalPath = `${renderedPath}.mechanical.jsonl`;

    if (args.command === "plan") {
        const { records, unreadable } = await readDesignatedDecisions(
            machineVerdictStoreReader()
        );
        const rulings = readRulingsDir(rulingsDir);
        const pending = unruledRecords(records, new Set(rulings.keys()));
        writeFileSync(
            recordsPath,
            pending.map((r) => JSON.stringify(r) + "\n").join("")
        );
        const code = await runEngine(
            root,
            {
                PLAYBOOK_MODERATE_RECORDS: recordsPath,
                PLAYBOOK_MODERATE_OUT: renderedPath,
            },
            join(run, "render.log")
        );
        if (code !== 0) {
            throw new Error(
                `the engine half failed — log ${join(run, "render.log")}`
            );
        }
        const rendered = readJsonLines<RenderedRecord>(renderedPath);
        const mechanical = readJsonLines<MechanicalRecord>(mechanicalPath);
        const perSource = new Map<string, number>();
        for (const r of pending) {
            perSource.set(r.source.id, (perSource.get(r.source.id) ?? 0) + 1);
        }
        const lines = [
            `playbook:moderate plan — ${records.length} records in the store, ${rulings.size} already ruled, ${pending.length} to moderate`,
            ...[...perSource]
                .sort(([a], [b]) => (a < b ? -1 : 1))
                .map(([s, n]) => `  ${s}: ${n}`),
            `  ${rendered.length} rendered for the model, ${mechanical.length} rejected without a question (position does not rebuild, or no choice)`,
            ...(unreadable.length > 0
                ? [
                      `  ${unreadable.length} object(s) unreadable, never moderated:`,
                      ...unreadable.map((u) => `    ${u.name}: ${u.error}`),
                  ]
                : []),
            `  estimated spend: $${estimateSpendUsd(rendered.length).toFixed(2)} at list price (one answer per record)`,
        ];
        writeFileSync(join(run, "plan.txt"), lines.join("\n") + "\n");
        console.log(lines.join("\n"));
        return;
    }

    if (args.command === "judge") {
        if (!args.guidance) {
            throw new Error("judge needs --guidance <Playbook checkout>");
        }
        const files: { path: string; text: string }[] = [];
        const abs = join(args.guidance, "guidelines");
        if (existsSync(abs)) {
            for (const f of readdirSync(abs).filter(
                (f) => f.endsWith(".md") && f !== "README.md"
            )) {
                files.push({
                    path: `guidelines/${f}`,
                    text: readFileSync(join(abs, f), "utf8"),
                });
            }
        }
        const guidance = approvedGuidance(files);
        const ruled = new Set(readRulingsDir(rulingsDir).keys());
        const now = () => new Date().toISOString();
        let written = 0;
        let kept = 0;
        for (const row of readJsonLines<MechanicalRecord>(mechanicalPath)) {
            if (ruled.has(row.record.id)) continue;
            if (writeRulingOnce(rulingsDir, mechanicalRulingOf(row, now()))) {
                written++;
            } else kept++;
        }
        const asked = readJsonLines<RenderedRecord>(renderedPath).filter(
            (r) => !ruled.has(r.record.id)
        );
        console.log(
            `playbook:moderate judge — ${written} rejected without a question; asking ${asked.length}, ${args.model} effort ${args.effort}; Guidelines: ${[...guidance.guidelines.keys()].join(", ") || "none"}`
        );
        let failed = 0;
        let cost = 0;
        await moderateRows(
            asked,
            (call) => claudeCliCall(call, parseModerationReply),
            {
                model: args.model,
                effort: args.effort,
                guidance,
                concurrency: args.concurrency,
                now,
                onOutcome: (o, done, total) => {
                    cost += o.usage?.costUsd ?? 0;
                    if (o.ruling) {
                        if (writeRulingOnce(rulingsDir, o.ruling)) written++;
                        else kept++;
                    } else failed++;
                    if (done % 25 === 0 || done === total || o.error) {
                        console.log(
                            `  ${done}/${total}${o.error ? ` — ${o.recordId}: ${o.error.slice(0, 120)}` : ""}`
                        );
                    }
                },
            }
        );
        console.log(
            `  ${written} rulings written, ${kept} already there (kept), ${failed} unanswered (asked again next run); list cost $${cost.toFixed(2)} → ${rulingsDir}`
        );
        return;
    }

    // report
    const rulings = [...readRulingsDir(rulingsDir).values()];
    const rendered = new Map(
        readJsonLines<RenderedRecord>(renderedPath).map((r) => [r.record.id, r])
    );
    const pending = readJsonLines<{ id: string }>(recordsPath);
    const ruledIds = new Set(rulings.map((r) => r.recordId));
    const report = formatModerationReport({
        rulings,
        unmoderated: pending.filter((r) => !ruledIds.has(r.id)).length,
    });
    writeFileSync(join(run, "report.txt"), report + "\n");
    console.log(report);
    const samplePath = join(run, "rejection-sample.md");
    writeFileSync(
        samplePath,
        rejectionSample(rulings, rendered, args.sample, args.seed)
    );
    console.log(`\nrejection sample (private, never committed): ${samplePath}`);
}

main().catch((error: unknown) => {
    console.error(
        `playbook:moderate: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
});
