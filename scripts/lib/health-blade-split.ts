/**
 * Scheduled Health's blade split (issue #12635): which blade spec files each
 * `blade` job of `.github/workflows/scheduled-health.yml` runs.
 *
 * vitest's `--shard=i/N` splits by FILE, blind to cost: the `must` tier's
 * heavy `blade.shard-N.spec.ts` files (each a slice of full ISMCTS searches)
 * landed on two of four runners and held the run to 41 min while the other
 * two finished in 8. Here the split is by name instead: shard file N goes to
 * job `N % jobs + 1` (jobs count from 1), so the heavy files spread evenly,
 * and every other spec file (cheap, or skipped without its env) goes
 * round-robin in sorted order.
 * Every spec file runs in exactly one job (`health-blade-split.bot.test.ts`); the
 * workflow's matrix matching `HEALTH_BLADE_JOBS` is the structure guard's
 * rule `health-blade-split` (`scripts/ci/workflow-structure.ts`).
 */

import { readdirSync } from "node:fs";
import { join } from "node:path";

/** The `blade` jobs of Scheduled Health, matrix index 1..HEALTH_BLADE_JOBS. */
export const HEALTH_BLADE_JOBS = 6;

/** Where `vitest.blade.config.ts` includes its spec files from. */
export const BLADE_SPEC_DIR = "convex/gre/ai/blade/__tests__";

const SHARD_FILE = /\/blade\.shard-(\d+)\.spec\.ts$/;

/** Every `*.spec.ts` under `BLADE_SPEC_DIR`, repo-relative, sorted. */
export function bladeSpecFiles(repoRoot: string): string[] {
    return readdirSync(join(repoRoot, BLADE_SPEC_DIR), { recursive: true })
        .map(String)
        .filter((f) => f.endsWith(".spec.ts"))
        .map((f) => `${BLADE_SPEC_DIR}/${f.split("\\").join("/")}`)
        .sort();
}

/** The spec files blade job `job` (1-based) runs, in `specs`' order. */
export function healthBladeFiles(
    specs: readonly string[],
    job: number,
    jobs = HEALTH_BLADE_JOBS
): string[] {
    if (!Number.isInteger(job) || job < 1 || job > jobs)
        throw new Error(`blade job must be in 1..${jobs}, got ${job}`);
    const light = [...specs].filter((f) => !SHARD_FILE.test(f)).sort();
    return specs.filter((f) => {
        const shard = SHARD_FILE.exec(f);
        const slot = shard ? Number(shard[1]) : light.indexOf(f);
        return slot % jobs === job - 1;
    });
}
