/**
 * Seeds a fresh worktree's per-tree build caches from the primary checkout
 * (issue #3776, ADR 0136 §9).
 *
 * WHY. The type-check is incremental by design and cold by accident:
 * `tsc -b` keeps one `.tsbuildinfo` per project under `node_modules/.tmp/`,
 * gitignored, so every `git worktree add` starts from nothing. Measured over a
 * fortnight: `tsc -b --noEmit` 56s over 365 runs (5.7h), the whole of it the
 * cold start. Measured on 2026-09-17 at load ~15–20 (TypeScript 5.9):
 * `tsc -b --noEmit` 113.8s cold → 66.0s seeded with a week-old primary file →
 * 0.2s warm. The linter keeps no cache to seed: Oxlint lints the whole tree
 * in about two seconds.
 *
 * The cache validates by CONTENT, so a stale seed is safe:
 *
 *   - `.tsbuildinfo` records a hash per source file and stores every path
 *     RELATIVE to itself, so the primary's file drops into the same relative
 *     location in any worktree and tsc re-checks exactly the files whose hash
 *     moved. A file from a different commit is not wrong, only less warm —
 *     PROVIDED tsc gets as far as the hashes: `tsc -b` first skips a project
 *     whose buildinfo is newer than its inputs, so the seed is stamped with
 *     the epoch (issue #5971).
 *
 * The vitest results cache (`node_modules/.vite/vitest/<hash>/results.json`)
 * is the second: it records each test file's last duration, keyed
 * by `<project>:<path RELATIVE to the root>`, so a byte copy hits in any
 * worktree. It is read ONLY by the sequencer (`scripts/lib/vitest-sequencer.ts`)
 * to start the longest project and file first — an order, never a selection,
 * so a stale seed costs wall time at worst, never a test.
 *
 * A cache is an optimisation, never an input: nothing here can fail the
 * bootstrap. A missing source is reported as a skip, and the caller wraps the
 * whole step so an unexpected error becomes a skip too.
 *
 * Node builtins only — `bootstrap-worktree.ts` imports this and must run in a
 * tree that has no `node_modules` yet (its own test pins that transitively).
 */
import {
    copyFileSync,
    existsSync,
    mkdirSync,
    readdirSync,
    utimesSync,
} from "node:fs";
import { dirname, join } from "node:path";

/** Where every `tsconfig.*.json` in this repo points its `tsBuildInfoFile`. */
export const TSBUILDINFO_DIR = "node_modules/.tmp";

/**
 * Vitest's cache root. One sub-directory per config, named by a hash of the
 * config's project name — copied whole-directory-by-directory rather than by a
 * hard-coded hash, so a config renaming itself cannot orphan the seed.
 */
export const VITEST_CACHE_DIR = "node_modules/.vite/vitest";

export interface SeedReport {
    /** One line per seeded artifact, for the bootstrap receipt. */
    done: string[];
    /** One line per artifact left alone, with the reason. */
    skipped: string[];
}

export interface SeedOptions {
    /** Absolute path of the primary checkout (the one that owns `.git/`). */
    primary: string;
    /** Absolute path of the worktree being bootstrapped. */
    cwd: string;
    /** Replace a cache that is already present. */
    force?: boolean;
}

/**
 * Seeds `node_modules/.tmp/*.tsbuildinfo` and the vitest results cache from
 * the primary checkout. Pure over the filesystem: no process state, no git.
 */
export function seedWorktreeCaches(opts: SeedOptions): SeedReport {
    const report: SeedReport = { done: [], skipped: [] };
    seedTsBuildInfo(opts, report);
    seedVitestResults(opts, report);
    return report;
}

function seedTsBuildInfo(opts: SeedOptions, report: SeedReport): void {
    const label = "tsbuildinfo seed";
    const srcDir = join(opts.primary, TSBUILDINFO_DIR);
    const files = existsSync(srcDir)
        ? readdirSync(srcDir)
              .filter((f) => f.endsWith(".tsbuildinfo"))
              .sort()
        : [];
    if (files.length === 0) {
        report.skipped.push(`${label} (primary has none — cold type-check)`);
        return;
    }
    const dstDir = join(opts.cwd, TSBUILDINFO_DIR);
    const copied: string[] = [];
    const present: string[] = [];
    for (const file of files) {
        const dst = join(dstDir, file);
        if (existsSync(dst) && !opts.force) {
            present.push(file);
            continue;
        }
        mkdirSync(dstDir, { recursive: true });
        copyFileSync(join(srcDir, file), dst);
        // The copy is stamped NOW, newer than every file `git worktree add`
        // just wrote, and `tsc -b` trusts timestamps before hashes: "up to
        // date because newest input is older than output" skipped every
        // project, so `check:ts` passed a type error at a RED tip (issue
        // #5971). Epoch mtime = always out of date by timestamp, so tsc
        // falls through to the per-file hashes this seed exists to reuse.
        utimesSync(dst, 0, 0);
        copied.push(file);
    }
    if (copied.length > 0) {
        report.done.push(
            `${label} (${copied.length} file${copied.length === 1 ? "" : "s"} from primary: ${copied.join(", ")})`
        );
    }
    if (present.length > 0) {
        report.skipped.push(
            `${label} (${present.length} present: ${present.join(", ")})`
        );
    }
}

function seedVitestResults(opts: SeedOptions, report: SeedReport): void {
    const label = "vitest results cache";
    const srcDir = join(opts.primary, VITEST_CACHE_DIR);
    const dirs = existsSync(srcDir)
        ? readdirSync(srcDir)
              .filter((d) => existsSync(join(srcDir, d, "results.json")))
              .sort()
        : [];
    if (dirs.length === 0) {
        report.skipped.push(`${label} (primary has none — name order)`);
        return;
    }
    let copied = 0;
    let present = 0;
    for (const dir of dirs) {
        const dst = join(opts.cwd, VITEST_CACHE_DIR, dir, "results.json");
        if (existsSync(dst) && !opts.force) {
            present++;
            continue;
        }
        mkdirSync(dirname(dst), { recursive: true });
        copyFileSync(join(srcDir, dir, "results.json"), dst);
        copied++;
    }
    if (copied > 0) {
        report.done.push(
            `${label} (${copied} file${copied === 1 ? "" : "s"} from primary)`
        );
    }
    if (present > 0) report.skipped.push(`${label} (${present} present)`);
}
