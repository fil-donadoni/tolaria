// The corpus a checkout commits to (ADR 0128 §2, issue #3584): the blade
// registry's verdicts, then the verdicts the committed Verdict Lock names,
// read from the machine pack cache and verified against the lock.
//
// ONE reader for every consumer — the reproducibility guard
// (`weightFit.bot.test.ts`) and the blade runners (`fit:weights`, the verdict
// report, the coverage census). Before issue #3584 the runners read
// `data/verdicts/**` beside the lock, which was a second path able to feed a
// fit the guard never saw; that directory is gone, and this is what replaced
// it.
//
// THE SECOND DOT IN `.fixture.ts` IS LOAD-BEARING. This module reads the
// machine pack cache, so `node:fs` and the store reader's `node:crypto` reach
// it, and a Convex module may not import either. What keeps it out of the
// bundle is the basename: entry-point discovery skips any name with more than
// one dot (`node_modules/convex/dist/cjs/bundler/index.js`, mirrored in
// `scripts/lib/convex-bundle-size.ts`) — that, not the `__tests__` directory,
// is also why the `*.test.ts` / `*.spec.ts` files beside it are skipped. A
// single-dot name here is pushed as a Convex module and reds
// `check:convex-bundle`.
//
// It does not belong in `scripts/` either: it imports the blade registry, and
// a `scripts/` entry that does drags the blade graph into the scripts
// type-check program — the hazard `gre/ai/blade/verdictPromotion.ts` documents
// and `scripts/lib/verdict-promotion-run.ts` shells out to a spec to avoid.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
    loadLockedVerdicts,
    verdictCacheDir,
} from "../../../../scripts/lib/verdict-pack-cache";
import { corpusExcluded } from "../../../../scripts/lib/corpus-exclusion";
import { machineVerdictStoreReader } from "../../../../scripts/lib/verdict-store";
import type { VerdictStoreReader } from "../../../verdictStore";
import { BLADE_SCENARIOS } from "../blade/registry";
import type { BladeScenario } from "../blade/types";
import { VERDICT_LOCK_PATH, parseVerdictLock } from "../verdicts/lockSource";
import {
    verdictsFromRegistry,
    type RegistryVerdicts,
} from "../verdicts/registrySource";

export type CommittedCorpusSource = {
    root: string;
    cacheDir: string;
    store: () => VerdictStoreReader;
};

/** This checkout, this machine's cache, this machine's reader key. */
export const MACHINE_CORPUS_SOURCE: CommittedCorpusSource = {
    root: resolve(__dirname, "../../../.."),
    cacheDir: verdictCacheDir(),
    store: () => machineVerdictStoreReader(),
};

/** The registry's verdicts for `scenarios`, then the lock's. No lock, no
 *  locked verdicts — and no network call. */
export async function committedVerdictCorpus(
    scenarios: readonly BladeScenario[] = BLADE_SCENARIOS,
    source: CommittedCorpusSource = MACHINE_CORPUS_SOURCE
): Promise<RegistryVerdicts> {
    const registry = verdictsFromRegistry(scenarios);
    const lockFile = join(source.root, VERDICT_LOCK_PATH);
    if (!existsSync(lockFile)) return registry;
    const { verdicts } = await loadLockedVerdicts(
        parseVerdictLock(readFileSync(lockFile, "utf8")),
        { cacheDir: source.cacheDir, store: source.store }
    );
    return {
        verdicts: [...registry.verdicts, ...verdicts],
        gaps: registry.gaps,
    };
}

/** The budget of ONE test or hook that walks a verdict corpus cold at one
 *  weight vector — the registry's or the committed one, every verdict probed
 *  through `evalPairsOf` with nothing yet in the file's `EvalPairsMemo`
 *  (issue #11466). A unit costing more than one cold walk of the committed
 *  corpus is split, never given a multiple.
 *
 *  Measured 2026-12-02 at `dd4b818bb`, 681 committed verdicts (493 registry +
 *  188 locked), 2,606 matched candidates: a cold walk of the committed corpus
 *  is 23.5 s of CPU, of the registry 5–9 s; the reproducibility test (a walk
 *  plus the fit) 29.2 s of idle wall clock. The MacBook runs other runners'
 *  suites beside the health lane: with both corpus files in parallel at a
 *  load average of 35–45 on 8 cores, a cold walk ran past 180 s, a load
 *  factor of 8× or more. 300 s allows 10× over the idle 30 s. The probe is
 *  ~92% of a walk and a locked verdict costs ~0.1 s of it, so a hundred
 *  promotions add ~10 s idle; re-measure before raising this, never instead.
 *  The bot project's 60 s `testTimeout` stays the ceiling everywhere else. */
export const COLD_CORPUS_WALK_TIMEOUT_MS = 300_000;

/** The hosted advisory lane runs without the reader key (issue #5675): a
 *  test that reads the LOCKED corpus through the machine store skips there,
 *  by `describe.skipIf(CORPUS_EXCLUDED)`. Never set on a gating lane. */
export const CORPUS_EXCLUDED = corpusExcluded();
