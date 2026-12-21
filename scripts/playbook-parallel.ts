#!/usr/bin/env bun
// `bun run playbook:parallel` — Parallel Scenarios as Playbook entries
// (issue #13803, PRD issue #13792): each rule file's Scenario Specs, written
// from the Rule of Engagement of a `must` or Must-not blade entry, built,
// lowered, put to the judge (`verdicts:judge`'s prompt and model) and
// admitted only when the judge picks the expected move. Writes the admitted
// entries, of the `parallel` source kind, to a file outside the checkout;
// they enter the store through `playbook:export --store`. How to run it:
// `docs/guides/playbook-synthetic.md` § Parallel Scenarios.
//
// Two halves, as `verdicts:judge`: the engine half builds the positions
// inside the blade vitest config
// (`convex/gre/ai/blade/__tests__/playbook-parallel.spec.ts`); this half asks
// the judge (`lib/playbook-parallel.ts`) and reports.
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
    parallelSourceOf,
    type ParallelBuild,
} from "../convex/gre/ai/playbook/types";
import { JUDGE_PROMPT_VERSION } from "../convex/gre/ai/verdicts/judgePosition";
import { playbookJsonLines } from "../convex/gre/ai/playbook/contract";
import { isInsideCheckout } from "./lib/playbook-export";
import { playbookCatalogueVersion } from "./lib/playbook-catalogue-version";
import {
    formatPlaybookParallel,
    judgeParallel,
    parsePlaybookParallelArgs,
} from "./lib/playbook-parallel";
import { claudeCliModel } from "./lib/verdict-judge-model";

const ENGINE_SPEC = "convex/gre/ai/blade/__tests__/playbook-parallel.spec.ts";
const MAX_BUFFER = 256 * 1024 * 1024;

function headSha(root: string): string {
    const r = spawnSync("git", ["rev-parse", "HEAD"], {
        cwd: root,
        encoding: "utf8",
    });
    return r.status === 0 ? r.stdout.trim() : "unknown";
}

async function main(): Promise<void> {
    const root = process.cwd();
    const args = parsePlaybookParallelArgs(process.argv.slice(2));
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const out = resolve(
        args.out ?? join(tmpdir(), `playbook-parallel-${stamp}.jsonl`)
    );
    if (isInsideCheckout(root, out)) {
        throw new Error(
            `${out} is inside the checkout: the Playbook is not published with the code (ADR 0187)`
        );
    }
    const rules = args.rules.map((f) => resolve(f));
    for (const f of rules) {
        if (!existsSync(f)) throw new Error(`no rule file at ${f}`);
    }
    const dir = mkdtempSync(join(tmpdir(), "playbook-parallel-"));
    const builtPath = join(dir, "built.json");
    const source = parallelSourceOf({
        model: args.model,
        effort: args.effort,
        promptVersion: JUDGE_PROMPT_VERSION,
    }).id;
    const res = spawnSync(
        "bunx",
        ["vitest", "run", "--config", "vitest.blade.config.ts", ENGINE_SPEC],
        {
            cwd: root,
            encoding: "utf8",
            maxBuffer: MAX_BUFFER,
            env: {
                ...process.env,
                PLAYBOOK_PARALLEL_RULES: rules.join(","),
                PLAYBOOK_PARALLEL_BUILT: builtPath,
                PLAYBOOK_PARALLEL_SOURCE_ID: source,
                PLAYBOOK_CATALOGUE_VERSION: playbookCatalogueVersion(root),
            },
        }
    );
    if (res.status !== 0 || !existsSync(builtPath)) {
        const logPath = join(dir, "engine-half.log");
        writeFileSync(logPath, `${res.stdout ?? ""}${res.stderr ?? ""}`);
        throw new Error(
            `the engine half failed (exit ${res.status}) — full log ${logPath}`
        );
    }
    const built = JSON.parse(readFileSync(builtPath, "utf8")) as ParallelBuild;
    rmSync(dir, { recursive: true, force: true });
    const admission = await judgeParallel(built, claudeCliModel, {
        model: args.model,
        effort: args.effort,
        concurrency: args.concurrency,
        builtAt: headSha(root),
        onAnswer: (_answer, done, total) =>
            process.stderr.write(`\r  judged ${done}/${total}`),
    });
    process.stderr.write("\n");
    writeFileSync(out, playbookJsonLines(admission.entries));
    console.log(formatPlaybookParallel(admission, out));
}

main().catch((error: unknown) => {
    console.error(
        `playbook:parallel: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
});
