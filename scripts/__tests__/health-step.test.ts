import { describe, it, expect } from "vitest";
import {
    HEALTH_ONLY_GUARDS,
    HEALTH_GUARD_STEPS,
    MAINTENANCE_SCRIPTS,
    PR_RECEIPT_GUARDS,
} from "../lib/health-step";

/**
 * The guard tiers (issue #5458): a guard sits in one tier, and the tiers
 * never overlap. The step runner these tests once drove went with the old
 * health run (issue #12440).
 */
describe("HEALTH_GUARD_STEPS — only the steps that prove the tree (issue #5458)", () => {
    it("runs no check:ui step: the full walk is by hand, a PR-receipt guard (issue #6143)", () => {
        expect(
            HEALTH_GUARD_STEPS.map((e) => e.split(/\s+/)[0]).filter(
                (n) => n === "check:ui"
            )
        ).toEqual([]);
        expect(HEALTH_ONLY_GUARDS).not.toHaveProperty("check:ui");
        expect(PR_RECEIPT_GUARDS).toHaveProperty("check:ui");
    });

    it("leaves check:convex-heap to the maintenance tier, never gated", () => {
        expect(HEALTH_GUARD_STEPS).not.toContain("check:convex-heap");
        expect(HEALTH_ONLY_GUARDS).not.toHaveProperty("check:convex-heap");
        expect(MAINTENANCE_SCRIPTS).toHaveProperty("check:convex-heap");
    });

    it("never runs a maintenance script, nor a health-only guard as maintenance", () => {
        for (const name of Object.keys(MAINTENANCE_SCRIPTS)) {
            expect(
                HEALTH_GUARD_STEPS.map((e) => e.split(/\s+/)[0])
            ).not.toContain(name);
            expect(HEALTH_ONLY_GUARDS).not.toHaveProperty(name);
        }
    });
});
