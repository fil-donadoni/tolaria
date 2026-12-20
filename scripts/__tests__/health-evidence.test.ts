import { describe, expect, it } from "vitest";
import { failingTestNames, failLines } from "../lib/health-evidence";

/**
 * Reading a vitest FAIL line (issue #5589). Base tips `bb54e006f` /
 * `00aebfc40` went red at `test` with an EMPTY failing-file list: vitest
 * prints its project label ` node-tooling ` on a coloured background when
 * colour is on, `|node-tooling|` only when it is off, and the parser knew
 * one form.
 */

const FILE = "scripts/__tests__/walk-off-mutex.test.ts";

/** A FAIL line exactly as vitest 4 prints it with colour on
 *  (`formatProjectName`: black on a background, then a space). */
const colouredFail = (project: string, file: string, name: string) =>
    `\u001b[41m\u001b[1m FAIL \u001b[22m\u001b[49m \u001b[30m\u001b[46m ${project} \u001b[49m\u001b[39m ${file}\u001b[2m > \u001b[22m${name}`;

const COLOURED_RUN = [
    "$ bun scripts/gate.ts heavy 'vitest run --project node-engine --project node-tooling --project dom'",
    "\u001b[31m⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯\u001b[39m",
    "",
    colouredFail("node-tooling", FILE, "the walk > gates"),
    "\u001b[31mAssertionError: expected 'advisory' to be 'green'\u001b[39m",
    "",
    colouredFail("node-tooling", FILE, "the walk > a red walk is red"),
    "\u001b[31mAssertionError: expected 'green' to be 'red'\u001b[39m",
    "",
    "\u001b[2m Test Files \u001b[22m \u001b[1m\u001b[31m1 failed\u001b[39m\u001b[22m | 1796 passed",
].join("\n");

describe("the FAIL line, both label forms (the incident)", () => {
    it("names the file, project and test of a COLOURED run", () => {
        expect(failLines(COLOURED_RUN)).toEqual([
            { project: "node-tooling", file: FILE, name: "the walk > gates" },
            {
                project: "node-tooling",
                file: FILE,
                name: "the walk > a red walk is red",
            },
        ]);
        expect(failingTestNames(COLOURED_RUN)).toEqual([
            `${FILE} > the walk > a red walk is red`,
            `${FILE} > the walk > gates`,
        ]);
    });

    it("still reads the plain `|project|` form and an untagged line", () => {
        const out = [
            " FAIL  |dom| src/a.test.tsx > x",
            " FAIL  convex/b.test.ts > y",
        ].join("\n");
        expect(failLines(out)).toEqual([
            { project: "dom", file: "src/a.test.tsx", name: "x" },
            { file: "convex/b.test.ts", name: "y" },
        ]);
    });
});
