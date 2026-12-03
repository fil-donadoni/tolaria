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
import { basename, dirname, extname, join, resolve } from "node:path";
import type {
    JudgePositionsFile,
    JudgeResultRead,
} from "../convex/gre/ai/verdicts/judgePosition";
import { parseJudgeArgs } from "./lib/verdict-judge-args";
import {
    armsOf,
    checkGuidanceNames,
    formatJudgeReport,
    guidanceBody,
    parseGuidanceMapFile,
    restrictToMap,
    runJudge,
    sha256,
    textsOfMap,
    type BrainRow,
    type GuidanceMap,
    type GuidanceText,
    type JudgeResultFile,
} from "./lib/verdict-judge";
import { claudeCliModel } from "./lib/verdict-judge-model";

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

/** A guidance file as the model reads it: named by its base name, its
 *  header block left out (`guidanceBody`). */
function readGuidance(path: string): GuidanceText {
    return {
        name: basename(path, extname(path)),
        text: guidanceBody(readFileSync(path, "utf8")),
    };
}

/** A `--guidance-map` file: the arm is named by the map's base name; each
 *  text is read once, however many positions read it. */
function readGuidanceMap(path: string): GuidanceMap {
    const entries = parseGuidanceMapFile(
        JSON.parse(readFileSync(path, "utf8"))
    );
    const texts = new Map<string, GuidanceText>();
    const byVerdict = new Map<string, GuidanceText>();
    for (const [id, rel] of Object.entries(entries)) {
        const file = resolve(dirname(path), rel);
        let text = texts.get(file);
        if (!text) {
            text = readGuidance(file);
            texts.set(file, text);
        }
        byVerdict.set(id, text);
    }
    return { name: basename(path, extname(path)), byVerdict };
}

async function main(): Promise<void> {
    const root = process.cwd();
    const args = parseJudgeArgs(process.argv.slice(2));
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
    const brainRows = args.brain
        ? ((
              JSON.parse(readFileSync(args.brain, "utf8")) as {
                  rows: BrainRow[];
              }
          ).rows ?? [])
        : undefined;

    const answers = await runJudge(positions, claudeCliModel, {
        model: args.model,
        effort: args.effort,
        passes: args.passes,
        guidance,
        guidanceMap,
        concurrency: args.concurrency,
        onAnswer: (a, done, total) => {
            if (done % 10 === 0 || done === total || a.error) {
                console.log(
                    `  ${done}/${total}${a.error ? ` — ${a.verdictId}: ${a.error.slice(0, 120)}` : ""}`
                );
            }
        },
    });
    const arms = armsOf(guidance, guidanceMap).map((a) => a.name);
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
    const out = resolve(
        args.out ?? join(tmpdir(), `verdicts-judge-${stamp}.json`)
    );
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
