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
//
// DESIGNATED PLAYERS (issue #11718). With `--rulings <dir>` this half reads
// the designated records from the Verdict Store's bucket (the machine's read
// key) and the moderation's rulings, and hands the engine half only the
// Playbook-side records a ruling admits (`selectAdmittedDesignated`); the
// engine half re-checks each before lowering it. Without `--rulings` no
// record is read: none reaches an export unmoderated.
//
// THE WHOLE STORE, GATED (issue #12172, ADR 0187 Amendment V). This export's
// entries and the `--store` files (the lowered Synthetic Verdicts) are one
// store. The separability gate refuses every entry the Generated Vector does
// not tell apart from one that says the opposite, whatever its source, and
// the output file holds every entry it admitted, the store files' included.
//
// THE CURVE (issue #12048, ADR 0187 Amendment III). Every export fits the
// admitted store's confidence → probability curve again, on its game
// questions — each asked back against the whole store with its unit left out;
// a must-tier entry is never asked — and writes it beside the entries
// (`<out>.calibration.json`). No exam Verdict is read.
//
// THE MUST TIER (ADR 0187 Amendment III point 5). Every `must` blade
// entry on the store side of its own cut is an entry of the `must-tier`
// source, with the variants around it the Brain still answers; one position
// in five stays out with its variants. `--variants none|<kind>[,…]` narrows
// the variants (each is a search at the entry's budget and seeds).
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
import { readDesignatedDecisions } from "../convex/gre/ai/playbook/designated";
import { selectAdmittedDesignated } from "../convex/gre/ai/playbook/moderation";
import {
    formatPlaybookExport,
    isInsideCheckout,
    parsePlaybookExportArgs,
    playbookCalibrationPathOf,
    type DesignatedExportCounts,
    type PlaybookExportSummary,
} from "./lib/playbook-export";
import { readRulingsDir } from "./lib/playbook-rulings";
import { machineVerdictStoreReader } from "./lib/verdict-store";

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

async function main(): Promise<void> {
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
    const calibrationOut = playbookCalibrationPathOf(out);
    const store = (args.store ?? []).map((f) => resolve(f));
    for (const f of store) {
        if (!existsSync(f)) throw new Error(`no store entries file at ${f}`);
    }
    const version = catalogueVersion(root);
    const dir = mkdtempSync(join(tmpdir(), "playbook-export-"));
    const summaryPath = join(dir, "summary.json");
    let designated: DesignatedExportCounts | undefined;
    const designatedEnv: Record<string, string> = {};
    if (args.rulings !== undefined) {
        const rulingsDir = resolve(args.rulings);
        if (!existsSync(rulingsDir)) {
            throw new Error(
                `no rulings directory at ${rulingsDir} (playbook:moderate --rulings)`
            );
        }
        const rulings = readRulingsDir(rulingsDir);
        const { records, unreadable } = await readDesignatedDecisions(
            machineVerdictStoreReader()
        );
        const selection = selectAdmittedDesignated(records, rulings);
        const designatedPath = join(dir, "designated.jsonl");
        writeFileSync(
            designatedPath,
            selection.admitted.map((a) => JSON.stringify(a) + "\n").join("")
        );
        designatedEnv.PLAYBOOK_EXPORT_DESIGNATED = designatedPath;
        designated = {
            records: selection.records,
            exam: selection.exam,
            unmoderated: selection.unmoderated,
            rejected: selection.rejected,
            admitted: selection.admitted.length,
            unreadable: unreadable.length,
        };
    }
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
                PLAYBOOK_EXPORT_CALIBRATION: calibrationOut,
                PLAYBOOK_EXPORT_STORE: store.join(","),
                ...(args.variants !== undefined
                    ? { PLAYBOOK_EXPORT_VARIANTS: args.variants }
                    : {}),
                ...designatedEnv,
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
    console.log(formatPlaybookExport(summary, version, out, designated));
}

main().catch((error: unknown) => {
    console.error(
        `playbook:export: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
});
