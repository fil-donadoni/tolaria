/**
 * Scheduled Health owns the guards the Batch Gate does not admit (ADR 0191
 * §2, issue #12436): a ratchet that drifts opens a health issue, a type error
 * in a test file reds health, never the gate.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHEAP_GUARDS } from "../check-lane";
import { GUARD_TABLE } from "../lib/gate-plan";
import { HEALTH_GUARD_STEPS } from "../lib/health-step";
import { parseHealthLog, runFailures } from "../lib/health-issues";

const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
    scripts: Record<string, string>;
};

describe("HEALTH_GUARD_STEPS", () => {
    it("names only package scripts", () => {
        for (const step of HEALTH_GUARD_STEPS)
            expect(pkg.scripts[step], step).toBeTypeOf("string");
    });

    it("holds every script guard of the old lane the gate does not admit", () => {
        const inGate = new Set(GUARD_TABLE.map((g) => g.id));
        const lane = CHEAP_GUARDS.filter(
            (g) => !g.diffOnly && g.id.startsWith("check:")
        ).map((g) => g.id);
        const owed = [
            ...lane,
            "check:index",
            "check:stubs",
            "check:oracle",
            "check:bundle",
            "cr:lint",
        ].filter((id) => !inGate.has(id));
        for (const id of owed) expect(HEALTH_GUARD_STEPS, id).toContain(id);
    });

    it("type-checks the whole tree, test files included", () => {
        expect(HEALTH_GUARD_STEPS).toContain("check:ts");
        expect(GUARD_TABLE.map((g) => g.id)).not.toContain("check:ts");
    });
});

describe("a drifted ratchet in the health log", () => {
    it("reads as a failed step family, which health:report turns into an issue", () => {
        const log = [
            "===== worktree:init (exit 0) =====",
            "ok",
            "===== bun run check:gaps (exit 1) =====",
            "count drifted: 41 > 40",
            "===== bun run cr:lint (exit 0) =====",
            "fine",
        ].join("\n");
        const run = runFailures(parseHealthLog(log));
        expect(run.steps.map((s) => s.step)).toEqual(["check:gaps"]);
        expect(run.judged).toContain("cr:lint");
    });
});
