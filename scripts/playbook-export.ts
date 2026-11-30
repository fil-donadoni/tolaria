#!/usr/bin/env bun
// `bun run playbook:export` — the Verdict Store's Playbook-side Verdicts as
// Playbook entries, to a local file the service tickets load (ADR 0187). How
// to run it: `docs/guides/playbook-export.md`.
//
// Two halves, as `verdicts:judge`: the engine half lowers the Verdicts inside
// the blade vitest config (`convex/gre/ai/blade/__tests__/playbook-export.spec.ts`
// — the engine reaches `lib.dom`, which a `scripts/` entry cannot import);
// this half names the catalogue version, picks the output path and reports.
// Writes the entries file only — never the Verdict Lock, never the checkout.
import { spawnSync } from "node:child_process";
import {
    existsSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
    formatPlaybookExport,
    isInsideCheckout,
    parsePlaybookExportArgs,
    type PlaybookExportSummary,
} from "./lib/playbook-export";

const ENGINE_SPEC = "convex/gre/ai/blade/__tests__/playbook-export.spec.ts";
const CATALOGUE_VERSION_FILE = "data/catalogue/source-hash.json";
const MAX_BUFFER = 256 * 1024 * 1024;

function catalogueVersion(root: string): string {
    const path = join(root, CATALOGUE_VERSION_FILE);
    if (!existsSync(path)) return "unknown";
    const { hash } = JSON.parse(readFileSync(path, "utf8")) as {
        hash?: string;
    };
    return typeof hash === "string" ? hash : "unknown";
}

function main(): void {
    const root = process.cwd();
    const args = parsePlaybookExportArgs(process.argv.slice(2));
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const out = resolve(
        args.out ?? join(tmpdir(), `playbook-entries-${stamp}.jsonl`)
    );
    if (isInsideCheckout(root, out)) {
        throw new Error(
            `${out} is inside the checkout: the Playbook is not published with the code (ADR 0187)`
        );
    }
    const version = catalogueVersion(root);
    const dir = mkdtempSync(join(tmpdir(), "playbook-export-"));
    const summaryPath = join(dir, "summary.json");
    const res = spawnSync(
        "bunx",
        ["vitest", "run", "--config", "vitest.blade.config.ts", ENGINE_SPEC],
        {
            cwd: root,
            encoding: "utf8",
            maxBuffer: MAX_BUFFER,
            env: {
                ...process.env,
                PLAYBOOK_EXPORT_OUT: out,
                PLAYBOOK_EXPORT_SUMMARY: summaryPath,
                PLAYBOOK_CATALOGUE_VERSION: version,
            },
        }
    );
    if (res.status !== 0 || !existsSync(summaryPath)) {
        const logPath = join(dir, "engine-half.log");
        writeFileSync(logPath, `${res.stdout ?? ""}${res.stderr ?? ""}`);
        throw new Error(
            `the engine half failed (exit ${res.status}) — full log ${logPath}`
        );
    }
    const summary = JSON.parse(
        readFileSync(summaryPath, "utf8")
    ) as PlaybookExportSummary;
    rmSync(dir, { recursive: true, force: true });
    console.log(formatPlaybookExport(summary, version, out));
}

try {
    main();
} catch (error: unknown) {
    console.error(
        `playbook:export: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
}
