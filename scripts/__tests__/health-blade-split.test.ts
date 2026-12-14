import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BLADE_SHARDS } from "../../convex/gre/ai/blade/shard";
import {
    HEALTH_BLADE_JOBS,
    bladeSpecFiles,
    healthBladeFiles,
} from "../lib/health-blade-split";

// Scheduled Health's blade jobs (issue #12635): vitest's `--shard` splits by
// file, not by cost, so the heavy `blade.shard-N.spec.ts` files landed on two
// of four runners. Each blade job now runs the files `healthBladeFiles` names:
// every spec file exactly once, the heavy ones spread evenly.

const REPO = join(__dirname, "..", "..");
const SPECS = bladeSpecFiles(REPO);
const JOBS = Array.from({ length: HEALTH_BLADE_JOBS }, (_, i) => i + 1);
const isShard = (f: string) => /\/blade\.shard-\d+\.spec\.ts$/.test(f);

describe("Scheduled Health's blade split (issue #12635)", () => {
    it("reads the real spec files, shards included", () => {
        expect(SPECS.filter(isShard)).toHaveLength(BLADE_SHARDS);
        expect(SPECS.length).toBeGreaterThan(BLADE_SHARDS);
    });

    it("assigns every blade spec file to exactly one job", () => {
        const assigned = JOBS.flatMap((job) => healthBladeFiles(SPECS, job));
        expect([...assigned].sort()).toEqual([...SPECS].sort());
        expect(new Set(assigned).size).toBe(assigned.length);
    });

    it("spreads the heavy shard files evenly over the jobs", () => {
        const perJob = JOBS.map(
            (job) => healthBladeFiles(SPECS, job).filter(isShard).length
        );
        expect(Math.min(...perJob)).toBeGreaterThan(0);
        expect(Math.max(...perJob)).toBe(
            Math.ceil(BLADE_SHARDS / HEALTH_BLADE_JOBS)
        );
    });

    it("names files no vitest filter confuses: no path holds another", () => {
        // vitest matches a CLI filter as a substring of the file's path.
        for (const a of SPECS)
            for (const b of SPECS)
                if (a !== b) expect(b.includes(a), `${a} in ${b}`).toBe(false);
    });

    it("refuses a job outside 1..HEALTH_BLADE_JOBS", () => {
        expect(() => healthBladeFiles(SPECS, 0)).toThrow();
        expect(() => healthBladeFiles(SPECS, HEALTH_BLADE_JOBS + 1)).toThrow();
        expect(() => healthBladeFiles(SPECS, 1.5)).toThrow();
    });
});
