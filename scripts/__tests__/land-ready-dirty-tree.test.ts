import { describe, expect, it } from "vitest";
import { DERIVED_PATHS, LOCKFILE_PATH } from "../lib/derive-sync";
import { dirtyTreeVerdict } from "../land-ready";

/**
 * Issue #11700 — `land:ready` cleans up its own leftovers. A run killed mid
 * pre-queue check never reached the `finally` restoring the Derived Paths
 * `derive:regenerate` rewrote (PR #11512: four hash-only diffs), and the next
 * run refused with "working tree is dirty", pointing at the PR's own work.
 */
describe("dirtyTreeVerdict — Derived Paths only are restored, anything else refuses", () => {
    const catalogue = DERIVED_PATHS.find((p) => p !== LOCKFILE_PATH)!;

    it("a clean tree is clean", () => {
        expect(dirtyTreeVerdict("")).toEqual({ kind: "clean" });
    });

    it("restores a dirty set made only of Derived Paths (modified, staged or both)", () => {
        // Porcelain columns: the leading space of an unstaged modification is
        // load-bearing (`parsePorcelainPaths`).
        const porcelain = ` M ${LOCKFILE_PATH}\nM  ${catalogue}\n`;
        expect(dirtyTreeVerdict(porcelain)).toEqual({
            kind: "derived-only",
            paths: [LOCKFILE_PATH, catalogue],
        });
    });

    it("refuses when any dirty path is outside the Derived Paths", () => {
        const porcelain = ` M ${LOCKFILE_PATH}\n M convex/gre/turn.ts\n`;
        expect(dirtyTreeVerdict(porcelain)).toEqual({
            kind: "refuse",
            foreign: ["convex/gre/turn.ts"],
        });
    });

    it("refuses an untracked Derived Path — there are no HEAD bytes to restore", () => {
        expect(dirtyTreeVerdict(`?? ${catalogue}\n`)).toEqual({
            kind: "refuse",
            foreign: [catalogue],
        });
    });
});
