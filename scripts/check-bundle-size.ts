#!/usr/bin/env bun
/**
 * `bun run check:bundle` — real `vite build`, THEN a size budget on the two
 * client chunks the card catalogue used to be imported into.
 *
 * HISTORY, because the budgets only make sense with it. Round-1 review of
 * issue #2702 measured an undisclosed, unguarded client cost: `src/main.tsx`
 * eagerly imports `@convex/cards/catalogue`, which imported
 * `data/oracle-compiled-pool.json` (the literal pool, retired server-side too
 * by issue #4168) at module load — paid on every cold load,
 * in BOTH the main app bundle (`card-catalogue` chunk, `vite.config.ts`'s
 * `manualChunks`) and the separate Web Worker bundle (`brain.worker`,
 * `src/lib/ai/brain-client.ts`), since a Worker gets its own module graph.
 * Measured at #2702 round 2's landing (gzip): card-catalogue 533,558 B,
 * brain.worker 682,833 B — +97 KB gzip each over the pre-#2702 baseline,
 * identical deltas because it was the SAME JSON duplicated into both graphs.
 *
 * Issue #3053 removed the import (ADR 0113 §2/§3). The client FETCHES the
 * merged, content-addressed artifact at the loading gate instead, so both
 * chunks are back to carrying code only. Re-measured immediately after that
 * change, on the same `vite build` this script runs (gzip, `zlib.gzipSync`
 * defaults): **card-catalogue 440,553 B, brain.worker 610,101 B** — the pool
 * gone from both, each chunk within a few KB of its pre-#2702 baseline plus
 * the app/bot code that has landed since.
 *
 * SO THESE BUDGETS NOW GUARD RE-ENTRY, not growth. ~10% headroom over the
 * measured post-#3053 numbers, which is deliberately tighter than the
 * ~15-20% the eager-import era carried: re-adding the pool to either graph is
 * +99 KB gzip and therefore a red on both rows, which is exactly the accident
 * worth catching — an innocent-looking `import` of a `convex/` module that
 * pulls `./compiledPool` back in past the Vite alias
 * (`scripts/__tests__/compiled-pool-client-seam.test.ts` guards the alias's
 * premise; this guards its EFFECT, in the bundler that ships).
 *
 * The SERVED artifact has its own budget —
 * `scripts/__tests__/catalogue-artifact-size.test.ts` — and the server bundle
 * a third (`bun run check:convex-bundle`, ADR 0113 § Amendment). Three
 * numbers, three different costs; none of them is a proxy for another any
 * more.
 *
 * `check:bundle` used to be a bare `vite build` with no assertion — nothing
 * caught the #2702 cost. This script keeps the exact same build (still fails
 * loudly on a build error, still the resolver-purity guard #2530 needs — see
 * `scripts/__tests__/client-bundle-lane.test.ts`) and adds the budget.
 */
import { execSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import {
    BRAIN_WORKER_CHUNK_PREFIX,
    SET_CHUNK_PREFIX,
    brainWorkerViolations,
    chunksInStaticCycle,
    entryAssets,
    lightSurfaceViolations,
    reachableChunks,
    setChunkViolations,
    compiledAssetViolations,
} from "./lib/asset-graph";
import {
    SET_CHUNK_BUDGET,
    countHandWrittenCards,
    scaledBudgetBytes,
    type ScaledBudget,
} from "./lib/bundle-budget";
import { uiSeamMarkerViolations } from "./lib/ui-seam-bundle";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const DIST_ASSETS = join(ROOT, "dist", "assets");

/** A budget row. A `sum` row bounds a corpus that grows (one chunk per
 *  Set, one definition per card), so its budget MUST scale with it: a fixed
 *  byte count there catches ordinary growth instead of the accident, and
 *  turned base tip `18ba7b7be854` RED (issue #9489). The type forbids the
 *  fixed form on a `sum` row. One rate for both directions did the same on
 *  a shrinking corpus (tip `7700f6300f9d`, issue #10048): `ScaledBudget`
 *  carries a growth allowance and a shrink rate. */
type Budget =
    | {
          /** Chunk filename prefix (hash suffix varies per build). */
          prefix: string;
          /** The one largest chunk carrying the prefix. */
          scope?: undefined;
          /** gzip bytes. Past this, either the chunk's own code has grown a
           *  lot, or card data has come back into a client graph. */
          gzipBudgetBytes: number;
      }
    | {
          prefix: string;
          /** Every chunk carrying the prefix, together (the per-Set chunks of
           *  issue #5615). */
          scope: "sum";
          /** Scaled by the hand-written card count (`scripts/lib/bundle-budget.ts`). */
          scaled: ScaledBudget;
      };

/** The gzip budget a row allows on this tree. */
function budgetBytes(budget: Budget): number {
    return budget.scope === "sum"
        ? scaledBudgetBytes(budget.scaled, countHandWrittenCards(ROOT))
        : budget.gzipBudgetBytes;
}

const BUDGETS: Budget[] = [
    // The Sets are one chunk each (`card-set-<code>`) and the row bounds
    // their SUM, a corpus that grows with every hand-written card: the
    // budget scales with the card count (`SET_CHUNK_BUDGET`, issue #9489),
    // and literal-pool re-entry still exceeds its headroom. It shrinks with
    // every card the Oracle migrations retire too, and the budget follows at
    // the smaller shed rate (issue #10048).
    { prefix: SET_CHUNK_PREFIX, scope: "sum", scaled: SET_CHUNK_BUDGET },
    // The Brain worker is an entry chunk of the page's build
    // (`scripts/lib/vite-brain-worker-chunk.ts`), so this row measures the
    // worker's OWN code, the shell: the engine, the catalogue glue and the Set
    // chunks it runs are chunks the game route already loaded
    // (`brainWorkerViolations` below reds any that is not). The shell also
    // forwards a Worker's errors and unhandled rejections to the page for
    // Sentry (`reportFromWorker`, `reportWorkerRejections`): a few hundred
    // bytes of wiring. The ceiling guards the shell growing back into a
    // bundle: a separate worker build is hundreds of KB and reds this row and
    // the violation check at once. Re-anchor it only for ordinary shell growth
    // (issue #15438).
    { prefix: BRAIN_WORKER_CHUNK_PREFIX, gzipBudgetBytes: 2_300 },
];

/** The chunks a budget row measures: every file carrying the prefix for a
 *  `sum` row; else the one largest — deterministic: if a rename ever produces
 *  more than one match, the largest is the one worth budgeting, never
 *  silently the first. */
function findChunks(budget: Budget): string[] {
    const files = readdirSync(DIST_ASSETS).filter(
        (f) => f.startsWith(budget.prefix) && f.endsWith(".js")
    );
    if (files.length === 0 || budget.scope === "sum") return files;
    files.sort(
        (a, b) =>
            statSync(join(DIST_ASSETS, b)).size -
            statSync(join(DIST_ASSETS, a)).size
    );
    return [files[0]!];
}

function main(): void {
    execSync("bunx vite build --logLevel warn", {
        cwd: ROOT,
        stdio: "inherit",
    });

    const failures: string[] = [];
    for (const budget of BUDGETS) {
        const files = findChunks(budget);
        if (files.length === 0) {
            failures.push(
                `${budget.prefix}*.js — no chunk found in dist/assets/. ` +
                    `Either the build changed how this entry is chunked (update ` +
                    `the prefix in scripts/check-bundle-size.ts), or the entry ` +
                    `that produces it was removed (drop the budget row).`
            );
            continue;
        }
        const allowed = budgetBytes(budget);
        const gzipBytes = files
            .map((f) => gzipSync(readFileSync(join(DIST_ASSETS, f))).length)
            .reduce((a, b) => a + b, 0);
        const file =
            budget.scope === "sum"
                ? `${budget.prefix}*.js (${files.length} chunks)`
                : files[0]!;
        const status = gzipBytes <= allowed ? "OK" : "OVER";
        console.log(
            `[check:bundle] ${file}: ${(gzipBytes / 1024).toFixed(1)} KB gzip ` +
                `(budget ${(allowed / 1024).toFixed(0)} KB) — ${status}`
        );
        if (gzipBytes > allowed) {
            failures.push(
                `${file}: ${gzipBytes} B gzip > budget ${allowed} B. ` +
                    `See this file's header for what lands in this chunk and why.`
            );
        }
    }

    // Issue #4854: the login page and the lobby load without the engine and
    // without the card catalogue. Asserted over the BUILT asset graph, because
    // the failure is a one-line import that type-checks and lints clean.
    const distDir = join(ROOT, "dist");
    const loginGzip = [...reachableChunks(distDir, entryAssets(distDir))]
        .map((c) => gzipSync(readFileSync(join(DIST_ASSETS, c))).length)
        .reduce((a, b) => a + b, 0);
    console.log(
        `[check:bundle] login page JS (entry + static graph): ${loginGzip} B gzip`
    );
    for (const chunk of chunksInStaticCycle(distDir)) {
        failures.push(
            `${chunk} is in a static import cycle — whichever side evaluates first reads the other's module state as undefined (issue #4854, issue #12054)`
        );
    }
    for (const v of lightSurfaceViolations(distDir)) {
        failures.push(`${v.surface}: ${v.chunk} — ${v.reason}`);
    }
    // Issue #5615: a game downloads only its own Sets. Every Set chunk sits
    // behind the loader's `import()`; none is in any chunk's static closure.
    for (const v of setChunkViolations(distDir)) {
        failures.push(`set chunks: ${v.chunk} — ${v.reason}`);
    }
    // Issue #5616: the compiled half — shards, never the whole corpus.
    for (const v of compiledAssetViolations(distDir)) {
        failures.push(`compiled assets: ${v.asset} — ${v.reason}`);
    }
    // Issue #5617: the Brain worker downloads nothing the game route did not.
    for (const v of brainWorkerViolations(distDir)) {
        failures.push(`brain worker: ${v.chunk} — ${v.reason}`);
    }

    // Issue #9271 (ADR 0180): the check:ui seam is ABSENT in production — its
    // routes are registered under `import.meta.env.DEV` only, so no emitted
    // asset may carry the namespace marker.
    const seamHits = uiSeamMarkerViolations(distDir);
    console.log(
        `[check:bundle] check:ui seam marker in production assets: ${seamHits.length} file(s)`
    );
    for (const v of seamHits) {
        failures.push(
            `ui seam: ${v.file} carries the seam namespace marker ${v.count}× — seam code reached a production bundle (ADR 0180: register it under import.meta.env.DEV only, never import convex/lib/uiSeamNamespace.ts from product code)`
        );
    }

    if (failures.length > 0) {
        console.error(
            "\n[check:bundle] failed (size budget or light-surface graph):\n"
        );
        for (const f of failures) console.error(`  - ${f}`);
        process.exit(1);
    }
}

main();
