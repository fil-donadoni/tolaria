#!/usr/bin/env bun
// `bun run verdicts:judge` — the Judge instrument (issue #11332, ADR 0187):
// every exam Verdict put to a language model, its move, its reasoning and
// whether it matches the player kept per answer, with agreement per Decision
// Class and overall, with and without each guidance text, and the Judge
// gate's admission rule applied per class. How to run it and what it costs:
// `docs/guides/verdicts-judge.md`.
//
// Two halves: the engine half renders the positions inside the blade vitest
// config (`convex/gre/ai/blade/__tests__/verdict-judge.spec.ts` — the engine
// reaches `lib.dom`, which a `scripts/` entry cannot import); the model half
// (`lib/verdict-judge.ts`) asks the model through its one seam
// (`lib/verdict-judge-model.ts`). Writes a result file; never the Verdict
// Lock, never a Synthetic Verdict.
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
import type {
    JudgePositionsFile,
    JudgeResultRead,
} from "../convex/gre/ai/verdicts/judgePosition";
import { parseJudgeArgs } from "./lib/verdict-judge-args";
import {
    armsOf,
    askedPositions,
    JUDGE_SYSTEM_PROMPT,
    checkGuidanceNames,
    formatJudgeReport,
    readGuidance,
    readGuidanceMap,
    restrictToMap,
    runJudge,
    sha256,
    textsOfMap,
    type BrainRow,
    type JudgeResultFile,
    type JudgeRunOptions,
} from "./lib/verdict-judge";
import { openJudgeCheckpoint } from "./lib/verdict-judge-checkpoint";
import {
    claudeCliModel,
    codexCliModel,
    JUDGE_ANSWER_SCHEMA,
} from "./lib/verdict-judge-model";

const ENGINE_SPEC = "convex/gre/ai/blade/__tests__/verdict-judge.spec.ts";
const MAX_BUFFER = 256 * 1024 * 1024;

function headSha(root: string): string {
    const r = spawnSync("git", ["rev-parse", "HEAD"], {
        cwd: root,
        encoding: "utf8",
    });
    return r.status === 0 ? r.stdout.trim() : "unknown";
}

/** The engine half, through the blade vitest config. A failed run keeps its
 *  directory and names the log. */
function buildPositions(
    root: string,
    env: Record<string, string>
): JudgePositionsFile {
    const dir = mkdtempSync(join(tmpdir(), "verdicts-judge-"));
    const outPath = join(dir, "positions.json");
    const res = spawnSync(
        "bunx",
        ["vitest", "run", "--config", "vitest.blade.config.ts", ENGINE_SPEC],
        {
            cwd: root,
            encoding: "utf8",
            maxBuffer: MAX_BUFFER,
            env: {
                ...process.env,
                ...env,
                VERDICT_JUDGE_POSITIONS_OUT: outPath,
                VERDICT_JUDGE_BUILT_AT: headSha(root),
            },
        }
    );
    if (res.status !== 0 || !existsSync(outPath)) {
        const logPath = join(dir, "engine-half.log");
        writeFileSync(logPath, `${res.stdout ?? ""}${res.stderr ?? ""}`);
        throw new Error(
            `the engine half failed (exit ${res.status}) — full log ${logPath}`
        );
    }
    const file = JSON.parse(
        readFileSync(outPath, "utf8")
    ) as JudgePositionsFile;
    rmSync(dir, { recursive: true, force: true });
    return file;
}

async function runCodexDetector(
    positions: JudgePositionsFile,
    options: JudgeRunOptions,
    executable: string,
    out: string
): Promise<void> {
    const { model, effort, passes, guidance, guidanceMap } = options;
    const checkpointPath = out + ".partial.jsonl";
    const checkpoint = openJudgeCheckpoint(
        checkpointPath,
        sha256(
            JSON.stringify({
                positions,
                model,
                effort,
                passes,
                system: JUDGE_SYSTEM_PROMPT,
                schema: JUDGE_ANSWER_SCHEMA,
                guidance,
                map: guidanceMap && {
                    name: guidanceMap.name,
                    entries: [...guidanceMap.byVerdict],
                },
            })
        )
    );
    let quotaReached = false;
    const answers = await runJudge(positions, codexCliModel(executable), {
        ...options,
        saved: checkpoint.rows,
        onQuota: (error) => {
            quotaReached = true;
            console.log(`Codex subscription limit. ${error.message}`);
        },
        onAnswer: (answer, done, total) => {
            checkpoint.save(answer);
            if (done % 10 === 0 || done === total)
                console.log(`  ${done}/${total}`);
        },
    });
    const usable = answers.filter(
        (answer) => !answer.error && answer.pick !== null
    );
    const arms = armsOf(guidance, guidanceMap).map((arm) => arm.name);
    const total =
        askedPositions(positions.positions).length * passes * arms.length;
    if (usable.length !== total) {
        console.log(
            `Saved ${usable.length}/${total} answers to ${checkpointPath}. Repeat the command to resume.`
        );
        if (!quotaReached) {
            const error = answers.find((answer) => answer.error)?.error;
            if (error)
                console.error(`First failed call: ${error.slice(0, 300)}`);
            process.exitCode = 1;
        }
        return;
    }
    writeFileSync(
        out,
        JSON.stringify(
            {
                kind: "codex-detector",
                model,
                effort,
                passes,
                arms,
                positions,
                answers: usable,
            },
            null,
            2
        ) + "\n",
        { mode: 0o600 }
    );
    console.log(`Saved ${usable.length} detector answers to ${out}`);
}

async function main(): Promise<void> {
    const root = process.cwd();
    const args = parseJudgeArgs(process.argv.slice(2));
    const binary =
        args.codexBin ?? process.env.VERDICT_JUDGE_CODEX_BIN ?? "codex";
    const executable =
        args.backend === "codex" && !args.buildOnly ? Bun.which(binary) : null;
    if (args.backend === "codex" && !args.buildOnly && !executable) {
        throw new Error(
            `Codex CLI not found (${binary}); set VERDICT_JUDGE_CODEX_BIN or --codex-bin to its path`
        );
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");

    const rendered: JudgePositionsFile = args.positions
        ? (JSON.parse(
              readFileSync(args.positions, "utf8")
          ) as JudgePositionsFile)
        : buildPositions(root, {
              ...(args.side === "all" ? { VERDICT_JUDGE_SIDE: "all" } : {}),
              ...(args.label ? { VERDICT_JUDGE_LABEL: args.label } : {}),
          });
    if (args.buildOnly) {
        const out = resolve(
            args.out ?? join(tmpdir(), `verdicts-judge-positions-${stamp}.json`)
        );
        writeFileSync(out, JSON.stringify(rendered, null, 2) + "\n");
        console.log(
            `verdicts:judge: ${rendered.positions.length} positions rendered (${rendered.errors.length} could not be built) → ${out}`
        );
        return;
    }

    const guidance = args.guidance.map(readGuidance);
    const guidanceMap = args.guidanceMap
        ? readGuidanceMap(args.guidanceMap)
        : undefined;
    checkGuidanceNames(guidance, guidanceMap);
    // A map's arm and the baseline are read on the same positions: the ones
    // the map names.
    const restricted = guidanceMap
        ? restrictToMap(rendered, guidanceMap)
        : undefined;
    const positions = restricted?.file ?? rendered;
    const out = resolve(
        args.out ?? join(tmpdir(), `verdicts-judge-${stamp}.json`)
    );
    const options: JudgeRunOptions = {
        model: args.model,
        effort: args.effort,
        passes: args.passes,
        guidance,
        guidanceMap,
        concurrency: args.concurrency,
    };
    if (executable) {
        await runCodexDetector(positions, options, executable, out);
        return;
    }
    const brainRows = args.brain
        ? ((
              JSON.parse(readFileSync(args.brain, "utf8")) as {
                  rows?: BrainRow[];
              }
          ).rows ?? [])
        : undefined;
    const answers = await runJudge(positions, claudeCliModel, {
        ...options,
        onAnswer: (a, done, total) => {
            if (done % 10 === 0 || done === total || a.error) {
                console.log(
                    `  ${done}/${total}${a.error ? ` — ${a.verdictId}: ${a.error.slice(0, 120)}` : ""}`
                );
            }
        },
    });
    const arms = armsOf(guidance, guidanceMap).map((arm) => arm.name);
    const report = formatJudgeReport({
        positions,
        answers,
        model: args.model,
        effort: args.effort,
        passes: args.passes,
        arms,
        brainRows,
        guidanceMap,
        leftOut: restricted?.leftOut,
    });
    const result: JudgeResultFile = {
        promptVersion: positions.promptVersion,
        builtAt: positions.builtAt,
        model: args.model,
        effort: args.effort,
        passes: args.passes,
        arms,
        textsRead: [
            ...guidance,
            ...(guidanceMap ? textsOfMap(guidanceMap) : []),
        ].map((g) => ({ name: g.name, sha256: sha256(g.text) })),
        ...(guidanceMap
            ? {
                  guidanceMap: {
                      name: guidanceMap.name,
                      byVerdict: Object.fromEntries(
                          [...guidanceMap.byVerdict].map(([id, t]) => [
                              id,
                              t.name,
                          ])
                      ),
                  },
              }
            : {}),
        positions: positions.positions,
        positionErrors: positions.errors,
        answers,
        report,
    };
    // The disagreement review reads this file: its shape is checked here.
    const read: JudgeResultRead = result satisfies JudgeResultRead;
    writeFileSync(out, JSON.stringify(read, null, 2) + "\n");
    console.log(`\n${report}\n\nresult file: ${out}`);
}

main().catch((error: unknown) => {
    console.error(
        `verdicts:judge: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
});
