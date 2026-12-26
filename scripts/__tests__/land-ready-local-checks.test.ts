/**
 * `land:ready` refuses a branch that leaves a CR citation open (issue #13680):
 * the gate runs no `cr:lint`, so without this the base reds after the merge.
 */
import { describe, expect, it } from "vitest";
import {
    runLocalChecks,
    smokeSweepOwed,
    smokeSweepSites,
    smokeSweepWarning,
} from "../land-ready";

describe("runLocalChecks", () => {
    it("is red when only the branch's citation lint is red", () => {
        const red = runLocalChecks((command) => !command.includes("cr:lint"));
        expect(red).toEqual(["bun run cr:lint --mine"]);
    });

    it("runs every check, so one run names every red", () => {
        expect(runLocalChecks(() => false)).toHaveLength(2);
    });
});

describe("smoke sweep warning (issue #14704)", () => {
    const SITE = "Arc Mage (62982dab-4c27-45b3-9740-38fec3df7226)";
    const red = {
        ok: false,
        output: `+   "${SITE}",\n-   "Old (00000000-0000-0000-0000-000000000000)",`,
    };

    it("is owed by a card-set or generator diff only", () => {
        expect(smokeSweepOwed(["convex/cards/sets/x/a.ts"])).toBe(true);
        expect(
            smokeSweepOwed(["convex/gre/effects/scenarioGenerator.ts"])
        ).toBe(true);
        expect(smokeSweepOwed(["docs/a.md", "scripts/land-ready.ts"])).toBe(
            false
        );
    });

    it("does not run the sweep outside those paths", () => {
        let ran = false;
        const w = smokeSweepWarning(["docs/a.md"], () => ((ran = true), red));
        expect(w).toBeNull();
        expect(ran).toBe(false);
    });

    it("names every site of a red sweep, new and stale together", () => {
        const w = smokeSweepWarning(["convex/cards/sets/x/a.ts"], () => red);
        expect(w).toContain(SITE);
        expect(w).toContain("Old (00000000-0000-0000-0000-000000000000)");
        expect(smokeSweepSites(red.output)).toHaveLength(2);
    });

    it("is silent on a green sweep", () => {
        expect(
            smokeSweepWarning(["convex/cards/sets/x/a.ts"], () => ({
                ok: true,
                output: "",
            }))
        ).toBeNull();
    });
});
