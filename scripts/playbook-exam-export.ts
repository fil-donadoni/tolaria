#!/usr/bin/env bun
// `bun run playbook:exam-export` — the exam Verdicts in the shape of Playbook
// entries, for the Playbook Policy experiment (PRD issue #12502): each row
// carries the position's Generated Vector, each candidate's, the right
// index(es), the Verdict id and its Decision Class, the Brain's pick per seed
// and, with `--store`, the Playbook's likeness pick. How to run it:
// `docs/guides/playbook-synthetic.md` § The exam for the Playbook Policy.
//
// Two halves, as `playbook:export`: the engine half lowers and searches the
// Verdicts inside the blade vitest config
// (`convex/gre/ai/blade/__tests__/playbook-exam-export.spec.ts` — the engine
// reaches `lib.dom`, which a `scripts/` entry cannot import); this half names
// the catalogue version, picks the output path and reports. The Exam Side
// only: a store-side Verdict is refused (`playbookExamRowOf`). Writes the
// rows file only, never inside the checkout.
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
    formatPlaybookExamExport,
    parsePlaybookExamExportArgs,
    type PlaybookExamExportSummary,
} from "./lib/playbook-exam-export";
import { isInsideCheckout } from "./lib/playbook-export";

const ENGINE_SPEC =
    "convex/gre/ai/blade/__tests__/playbook-exam-export.spec.ts";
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
    const args = parsePlaybookExamExportArgs(process.argv.slice(2));
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const out = resolve(
        args.out ?? join(tmpdir(), `playbook-exam-${stamp}.jsonl`)
    );
    if (isInsideCheckout(root, out)) {
        throw new Error(
            `${out} is inside the checkout: the exam rows are the private experiment's input, never published with the code`
        );
    }
    const store = (args.store ?? []).map((f) => resolve(f));
    for (const f of store) {
        if (!existsSync(f)) throw new Error(`no store entries file at ${f}`);
    }
    const calibration =
        args.calibration !== undefined ? resolve(args.calibration) : undefined;
    if (calibration !== undefined && !existsSync(calibration)) {
        throw new Error(`no calibration file at ${calibration}`);
    }
    const version = catalogueVersion(root);
    const dir = mkdtempSync(join(tmpdir(), "playbook-exam-export-"));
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
                PLAYBOOK_EXAM_EXPORT_OUT: out,
                PLAYBOOK_EXAM_EXPORT_SUMMARY: summaryPath,
                PLAYBOOK_CATALOGUE_VERSION: version,
                PLAYBOOK_EXAM_EXPORT_STORE: store.join(","),
                ...(calibration !== undefined
                    ? { PLAYBOOK_EXAM_EXPORT_CALIBRATION: calibration }
                    : {}),
                ...(args.iterations !== undefined
                    ? {
                          PLAYBOOK_EXAM_EXPORT_ITERATIONS: String(
                              args.iterations
                          ),
                      }
                    : {}),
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
    ) as PlaybookExamExportSummary;
    rmSync(dir, { recursive: true, force: true });
    console.log(formatPlaybookExamExport(summary, version, out));
}

try {
    main();
} catch (error: unknown) {
    console.error(
        `playbook:exam-export: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
}
