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
// THE WHOLE STORE, GATED (ADR 0187 Amendment V). This export's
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
//
// THE SUITE. `--suite` writes, instead, every original `must`
// and Must-not entry — the held-out fifth included, no variant — the file
// the Playbook Policy is read on (`python -m policy.rules --suite`): no
// store Verdict, no `--store` file, no gate, no curve.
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
import {
    playbookEntriesOfFiles,
    unsettledVerdictsOfText,
    withoutUnsettled,
} from "../convex/gre/ai/playbook/entriesFile";
import { selectAdmittedDesignated } from "../convex/gre/ai/playbook/moderation";
import {
    sealedGamesOf,
    withoutSealedGames,
} from "../convex/gre/ai/playbook/sealedGames";
import {
    parseVerdictLock,
    VERDICT_LOCK_PATH,
} from "../convex/gre/ai/verdicts/lockSource";
import {
    formatPlaybookExport,
    formatPlaybookSuite,
    isInsideCheckout,
    parsePlaybookExportArgs,
    playbookCalibrationPathOf,
    type DesignatedExportCounts,
    type PlaybookExportSummary,
    type PlaybookSuiteSummary,
} from "./lib/playbook-export";
import { playbookCatalogueVersion } from "./lib/playbook-catalogue-version";
import { readRulingsDir } from "./lib/playbook-rulings";
import { machineVerdictStoreReader } from "./lib/verdict-store";

const ENGINE_SPEC = "convex/gre/ai/blade/__tests__/playbook-export.spec.ts";
const MAX_BUFFER = 256 * 1024 * 1024;

async function main(): Promise<void> {
    const root = process.cwd();
    const args = parsePlaybookExportArgs(process.argv.slice(2));
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const out = resolve(
        args.out ??
            join(
                tmpdir(),
                `playbook-${args.suite ? "suite" : "entries"}-${stamp}.jsonl`
            )
    );
    if (isInsideCheckout(root, out)) {
        throw new Error(
            `${out} is inside the checkout: the Playbook is not published with the code (ADR 0187)`
        );
    }
    if (args.suite) {
        exportSuite(root, out);
        return;
    }
    const calibrationOut = playbookCalibrationPathOf(out);
    const store = (args.store ?? []).map((f) => resolve(f));
    for (const f of store) {
        if (!existsSync(f)) throw new Error(`no store entries file at ${f}`);
    }
    const version = playbookCatalogueVersion(root);
    const dir = mkdtempSync(join(tmpdir(), "playbook-export-"));
    const summaryPath = join(dir, "summary.json");
    const reader = machineVerdictStoreReader();
    // Nothing but the owner's own Verdicts to export: no game to leave out,
    // and no reader key to ask for.
    const sealedGames =
        store.length === 0 && args.rulings === undefined
            ? new Set<string>()
            : await sealedGamesOf(
                  reader,
                  parseVerdictLock(
                      readFileSync(join(root, VERDICT_LOCK_PATH), "utf8")
                  ).sealedIds
              );
    const openStore =
        sealedGames.size === 0
            ? store
            : withoutSealedGamesFiles(store, sealedGames, dir);
    const storeFiles = args.unsettled
        ? withoutUnsettledFiles(openStore, args.unsettled, dir)
        : openStore;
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
        const { records, unreadable } = await readDesignatedDecisions(reader);
        const selection = selectAdmittedDesignated(
            records,
            rulings,
            sealedGames
        );
        const designatedPath = join(dir, "designated.jsonl");
        writeFileSync(
            designatedPath,
            selection.admitted.map((a) => JSON.stringify(a) + "\n").join("")
        );
        designatedEnv.PLAYBOOK_EXPORT_DESIGNATED = designatedPath;
        designated = {
            records: selection.records,
            exam: selection.exam,
            sealed: selection.sealed,
            unmoderated: selection.unmoderated,
            rejected: selection.rejected,
            admitted: selection.admitted.length,
            unreadable: unreadable.length,
        };
    }
    const res = runEngineHalf(root, {
        PLAYBOOK_EXPORT_SUITE: "",
        PLAYBOOK_EXPORT_OUT: out,
        PLAYBOOK_EXPORT_SUMMARY: summaryPath,
        PLAYBOOK_CATALOGUE_VERSION: version,
        PLAYBOOK_EXPORT_CALIBRATION: calibrationOut,
        PLAYBOOK_EXPORT_STORE: storeFiles.join(","),
        ...(args.variants !== undefined
            ? { PLAYBOOK_EXPORT_VARIANTS: args.variants }
            : {}),
        ...designatedEnv,
    });
    failUnlessSummary(res, dir, summaryPath);
    const summary = JSON.parse(
        readFileSync(summaryPath, "utf8")
    ) as PlaybookExportSummary;
    rmSync(dir, { recursive: true, force: true });
    console.log(formatPlaybookExport(summary, version, out, designated));
}

/** The `store` files with every entry of a sealed game left out (issue
 *  #13801), written to `dir`; prints how many left. */
function withoutSealedGamesFiles(
    store: readonly string[],
    games: ReadonlySet<string>,
    dir: string
): string[] {
    let left = 0;
    const out = store.map((name, i) => {
        const split = withoutSealedGames(
            playbookEntriesOfFiles([
                { name, text: readFileSync(name, "utf8") },
            ]),
            games
        );
        left += split.left.length;
        const path = join(dir, `open-${i}.jsonl`);
        writeFileSync(
            path,
            split.kept.map((e) => JSON.stringify(e) + "\n").join("")
        );
        return path;
    });
    console.log(`  sealed games ${games.size}: ${left} store entries left out`);
    return out;
}

/** The `store` files with every synthetic entry on a position of the
 *  Unsettled sets left out (issue #13799), written to `dir`; prints how
 *  many left. */
function withoutUnsettledFiles(
    store: readonly string[],
    unsettledFiles: readonly string[],
    dir: string
): string[] {
    const unsettled = unsettledFiles.flatMap((f) => {
        const path = resolve(f);
        if (!existsSync(path)) throw new Error(`no Unsettled set at ${path}`);
        return unsettledVerdictsOfText(readFileSync(path, "utf8"), path);
    });
    let left = 0;
    const out = store.map((name, i) => {
        const entries = playbookEntriesOfFiles([
            { name, text: readFileSync(name, "utf8") },
        ]);
        const split = withoutUnsettled(entries, unsettled);
        left += split.left.length;
        const path = join(dir, `store-${i}.jsonl`);
        writeFileSync(
            path,
            split.kept.map((e) => JSON.stringify(e) + "\n").join("")
        );
        return path;
    });
    console.log(
        `  Unsettled Verdicts ${unsettled.length}: ${left} store entries left out`
    );
    return out;
}

/** The engine half, under the blade config, with `env` over this one's. */
function runEngineHalf(root: string, env: Record<string, string>) {
    return spawnSync(
        "bunx",
        ["vitest", "run", "--config", "vitest.blade.config.ts", ENGINE_SPEC],
        {
            cwd: root,
            encoding: "utf8",
            maxBuffer: MAX_BUFFER,
            env: { ...process.env, ...env },
        }
    );
}

/** Throw, keeping the engine half's log, unless it wrote its summary. */
function failUnlessSummary(
    res: ReturnType<typeof spawnSync>,
    dir: string,
    summaryPath: string
): void {
    if (res.status === 0 && existsSync(summaryPath)) return;
    const logPath = join(dir, "engine-half.log");
    writeFileSync(logPath, `${res.stdout ?? ""}${res.stderr ?? ""}`);
    throw new Error(
        `the engine half failed (exit ${res.status}) — full log ${logPath}`
    );
}

/** `--suite`: every original `must` and Must-not entry to `out`. */
function exportSuite(root: string, out: string): void {
    const version = playbookCatalogueVersion(root);
    const dir = mkdtempSync(join(tmpdir(), "playbook-suite-"));
    const summaryPath = join(dir, "summary.json");
    const res = runEngineHalf(root, {
        PLAYBOOK_EXPORT_SUITE: "1",
        PLAYBOOK_EXPORT_OUT: out,
        PLAYBOOK_EXPORT_SUMMARY: summaryPath,
        PLAYBOOK_CATALOGUE_VERSION: version,
    });
    failUnlessSummary(res, dir, summaryPath);
    const summary = JSON.parse(
        readFileSync(summaryPath, "utf8")
    ) as PlaybookSuiteSummary;
    rmSync(dir, { recursive: true, force: true });
    console.log(formatPlaybookSuite(summary, version, out));
}

main().catch((error: unknown) => {
    console.error(
        `playbook:export: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
});
