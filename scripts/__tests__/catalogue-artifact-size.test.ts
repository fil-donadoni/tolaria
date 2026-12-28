import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { brotliCompressSync } from "node:zlib";
import { PACKED_CORPUS_PATH } from "../lib/packed-corpus";
import { SEARCH_INDEX_PATH } from "../lib/search-index";

/**
 * Size budget for the SERVED catalogue assets (issue #3053, ADR 0113 §3;
 * subjects changed by issue #4861, ADR 0113 Amendment IV).
 *
 * Its ancestor (`oracle-pool-size.test.ts`, issue #2702) budgeted the
 * compiled pool as a BUNDLE cost; issue #3053 moved the rows into a fetched
 * artifact, `catalogue-<hash>.json`, budgeted here as the whole corpus every
 * client held in its heap. Issue #4861 changed WHAT a client downloads:
 *
 *   - a page that renders a game (and the Bot worker) fetches the PACKED
 *     corpus, `data/catalogue/packed-corpus.json` — the server's own file —
 *     and decodes a block on first request: its heap is the packed bytes plus
 *     the cards of the game, not the corpus;
 *   - the deck builder also fetches the SEARCH INDEX,
 *     `data/catalogue/search-index.json`, one row per catalogue card.
 *
 * `catalogue-<hash>.json` is no longer budgeted here: no client fetched it
 * after issue #4861, and issue #5124 stopped committing it.
 *
 * THE TRADE, measured 2026-10-06 at 4,360 compiled rows: the packed corpus is
 * 929,316 B raw / 573,005 B Brotli against the retired artifact's 2,838,356 B
 * / 311,433 B — 8-row blocks deflated one by one lose the cross-row context
 * Brotli would find (the base64 itself costs nothing: Brotli recovers it), so
 * a cold game load downloads ~260 KB more, in exchange for not parsing (nor
 * holding) the corpus. The search index is 1,624,112 B / 292,881 B, deck
 * builder only. Re-measured by issue #5124 at 4,450 rows (603,679 B Brotli)
 * and KEPT: ADR 0113 Amendment IV § The client, as built.
 *
 * WHAT CROSSING MEANS: these are DISCLOSURE triggers at ~2.6x today, not
 * walls. Crossing one means the download has roughly tripled since it was
 * last measured: re-measure (`bun run measure:client-heap` for the heap,
 * the browser for the fetch), restate the numbers above, and set the ceiling
 * from that measurement — never raise it to get a green run.
 */
const REPO_ROOT = resolve(__dirname, "..", "..");

/**
 * How long one Brotli assertion may take.
 *
 * NOT a slow test tolerated — a measurement whose cost is the point.
 * `brotliCompressSync` at its default quality 11 is what a CDN serves these
 * with, so dropping the quality would make the number stop describing the
 * download. Measured 2026-09-07 on a 1.46 MB asset, machine idle: ~1.8 s;
 * `check:all` runs the heavy tier at `ncpu - 1` workers and this file then
 * loses its core for most of the compression (it timed out at vitest's 5 s
 * default in `health:main`, run 017afb33). So the ceiling is the measurement
 * plus contention headroom, not a default nobody chose.
 */
const BROTLI_TIMEOUT_MS = 60_000;

interface ServedAsset {
    readonly path: string;
    readonly who: string;
    readonly rawBudgetBytes: number;
    readonly brotliBudgetBytes: number;
}

const SERVED: readonly ServedAsset[] = [
    /**
     * Crossed and re-measured by issue #10351 at 9,313 compiled rows (sha
     * e1a56e1ed): 2,387,109 B raw / 1,516,659 B Brotli against the 929,316 B
     * / 573,005 B the first ceilings were set from. Since issue #5616 (ADR
     * 0113 Amendment VI) no client fetches this file whole: `vite build` cuts
     * it into per-Set shards and a game fetches its Manifest's (the Manifest
     * budget is `smoke:browser`'s); the file is the server's bundled
     * corpus and the shards' one source. `measure:client-heap` at the same
     * sha: 5.3 MiB of catalogue per game context at 9,313 rows, 13.5 MiB at
     * 35,000, under its 15 MiB budget. The ceilings keep the original ~2.6x
     * disclosure factor over the new measurement.
     */
    {
        path: PACKED_CORPUS_PATH,
        who: "the server's bundled corpus, source of every client shard",
        // ~2.6x the 2,387,109 B measured above.
        rawBudgetBytes: 6_200_000,
        // ~2.6x the 1,516,659 B measured above.
        brotliBudgetBytes: 3_900_000,
    },
    {
        path: SEARCH_INDEX_PATH,
        who: "the deck builder",
        // Raw ceiling crossed, both re-measured by issue #15008 at 14,562 rows (sha
        // 2bb2bdc65): 4,454,174 B raw / 683,216 B Brotli against the
        // 1,624,112 B / 292,881 B the first ceilings were set from. Deck
        // builder only. Ceilings keep the ~2.7x disclosure factor over it.
        // ~2.7x the 4,454,174 B measured above.
        rawBudgetBytes: 12_000_000,
        // ~2.7x the 683,216 B measured above.
        brotliBudgetBytes: 1_850_000,
    },
];

describe("Catalogue artifact generation wiring (issue #3053)", () => {
    const pkg = JSON.parse(
        readFileSync(resolve(REPO_ROOT, "package.json"), "utf8")
    ) as { scripts: Record<string, string> };

    it("exposes catalogue:pack and catalogue:check, backed by a real file", () => {
        expect(pkg.scripts["catalogue:pack"]).toContain(
            "catalogue-artifact.ts"
        );
        expect(pkg.scripts["catalogue:check"]).toContain("--check");
        expect(
            existsSync(resolve(REPO_ROOT, "scripts/catalogue-artifact.ts"))
        ).toBe(true);
    });

    it.each(SERVED)(
        "ships $path itself (committed, not generated per deploy)",
        ({ path }) => {
            expect(existsSync(resolve(REPO_ROOT, path))).toBe(true);
        }
    );
});

describe("Served catalogue asset size budgets (issue #4861, ADR 0113 Amendment IV)", () => {
    it.each(SERVED)(
        "$path stays under its raw budget — past it, re-measure and restate, don't raise the number",
        ({ path, who, rawBudgetBytes }) => {
            const size = statSync(resolve(REPO_ROOT, path)).size;
            console.log(
                `${path} (${who}): ${(size / 1024).toFixed(1)} KB raw (budget: ${(
                    rawBudgetBytes / 1024
                ).toFixed(0)} KB)`
            );
            expect(size).toBeLessThanOrEqual(rawBudgetBytes);
        }
    );

    it.each(SERVED)(
        "$path stays under its Brotli budget — the bytes a cold load really fetches",
        ({ path, who, brotliBudgetBytes }) => {
            const compressed = brotliCompressSync(
                readFileSync(resolve(REPO_ROOT, path))
            );
            console.log(
                `${path} (${who}): ${(compressed.length / 1024).toFixed(1)} KB Brotli (budget: ${(
                    brotliBudgetBytes / 1024
                ).toFixed(0)} KB)`
            );
            expect(compressed.length).toBeLessThanOrEqual(brotliBudgetBytes);
        },
        BROTLI_TIMEOUT_MS
    );
});
