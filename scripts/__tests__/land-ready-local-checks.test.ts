/**
 * `land:ready` refuses a branch that leaves a CR citation open (issue #13680):
 * the gate runs no `cr:lint`, so without this the base reds after the merge.
 */
import { describe, expect, it } from "vitest";
import { runLocalChecks } from "../land-ready";

describe("runLocalChecks", () => {
    it("is red when only the branch's citation lint is red", () => {
        const red = runLocalChecks((command) => !command.includes("cr:lint"));
        expect(red).toEqual(["bun run cr:lint --mine"]);
    });

    it("runs every check, so one run names every red", () => {
        expect(runLocalChecks(() => false)).toHaveLength(2);
    });
});
