// The Priority mirror (issue #13737): every open descendant of an open
// top-level issue takes that issue's board Priority — cleared when it has
// none. Pure planning over an injected tree and board; the `gh` writes run
// against a recording client.

import { describe, expect, it } from "vitest";
import {
    mirrorPriorities,
    OPEN_ISSUE_LIMIT,
    planPriorityMirror,
    readOpenTree,
    rootOf,
    writeMirror,
    type MirrorDeps,
    type MirrorWrite,
    type TreeIssue,
} from "../lib/priority-mirror";

const TARGET = { owner: "o", projectNumber: "2", repo: "o/r" };

/** PRD 10 (P1) → wave tracker 11 → slices 12, 13; PRD 20 (no Priority) → 21;
 *  22 sits under the CLOSED (unlisted) issue 99; 30 is a lone top-level. */
const TREE: TreeIssue[] = [
    { number: 10, parent: null },
    { number: 11, parent: 10 },
    { number: 12, parent: 11 },
    { number: 13, parent: 11 },
    { number: 20, parent: null },
    { number: 21, parent: 20 },
    { number: 22, parent: 99 },
    { number: 30, parent: null },
];

describe("rootOf — the top-level OPEN ancestor", () => {
    const parents = new Map(TREE.map((i) => [i.number, i.parent] as const));

    it("walks every level up to the issue with no parent", () => {
        expect(rootOf(12, parents)).toBe(10);
        expect(rootOf(11, parents)).toBe(10);
        expect(rootOf(10, parents)).toBe(10);
    });

    it("has no root under a closed or unlisted ancestor, nor in a loop", () => {
        expect(rootOf(22, parents)).toBeNull();
        const loop = new Map<number, number | null>([
            [1, 2],
            [2, 1],
        ]);
        expect(rootOf(1, loop)).toBeNull();
    });
});

describe("planPriorityMirror — children take their root's Priority (issue #13737)", () => {
    it("sets every descendant, at any depth, to the root's value", () => {
        const writes = planPriorityMirror(TREE, { 10: "P1" });
        expect(writes.filter((w) => w.root === 10)).toEqual([
            { issue: 11, root: 10, from: null, to: "P1" },
            { issue: 12, root: 10, from: null, to: "P1" },
            { issue: 13, root: 10, from: null, to: "P1" },
        ]);
    });

    it("overwrites a child's own different value — demotions included", () => {
        const writes = planPriorityMirror(TREE, {
            10: "P2",
            11: "P0",
            12: "P2",
            13: "P3",
        });
        expect(writes).toEqual([
            { issue: 11, root: 10, from: "P0", to: "P2" },
            { issue: 13, root: 10, from: "P3", to: "P2" },
        ]);
    });

    it("clears a child whose root has no Priority — an exact mirror", () => {
        expect(planPriorityMirror(TREE, { 10: "P1", 21: "P0" })).toContainEqual(
            { issue: 21, root: 20, from: "P0", to: null }
        );
    });

    it("never writes a top-level issue, nor a child under a closed parent", () => {
        const writes = planPriorityMirror(TREE, { 22: "P1", 30: "P3" });
        const touched = writes.map((w) => w.issue);
        for (const n of [10, 20, 22, 30]) expect(touched).not.toContain(n);
    });

    it("is idempotent: a mirrored board plans nothing", () => {
        const board = { 10: "P1", 11: "P1", 12: "P1", 13: "P1" } as const;
        expect(planPriorityMirror(TREE, board)).toEqual([]);
    });
});

describe("writeMirror / readOpenTree — the gh calls", () => {
    it("adds the item then sets the value, or edits an existing item without adding", () => {
        const calls: string[][] = [];
        const run = (args: string[]) => (calls.push(args), "");
        writeMirror({ issue: 5, root: 1, from: null, to: "P1" }, TARGET, run);
        writeMirror({ issue: 6, root: 1, from: "P2", to: null }, TARGET, run);
        writeMirror({ issue: 7, root: 1, from: "P2", to: "P3" }, TARGET, run);
        expect(calls).toEqual([
            [
                "project",
                "item-add",
                "2",
                "--owner",
                "o",
                "--url",
                "https://github.com/o/r/issues/5",
            ],
            [
                "project",
                "item-edit",
                "2",
                "--owner",
                "o",
                "--url",
                "https://github.com/o/r/issues/5",
                "--field",
                "Priority",
                "--value",
                "P1",
            ],
            [
                "project",
                "item-edit",
                "2",
                "--owner",
                "o",
                "--url",
                "https://github.com/o/r/issues/6",
                "--field",
                "Priority",
                "--clear",
            ],
            // A value already on the board has its item: no `item-add`.
            [
                "project",
                "item-edit",
                "2",
                "--owner",
                "o",
                "--url",
                "https://github.com/o/r/issues/7",
                "--field",
                "Priority",
                "--value",
                "P3",
            ],
        ]);
    });

    it("reads the open tree, and refuses a full page — a partial tree would clear real values", () => {
        const rows = [
            { number: 1, parent: null },
            { number: 2, parent: { number: 1 } },
        ];
        expect(readOpenTree("o/r", () => JSON.stringify(rows))).toEqual([
            { number: 1, parent: null },
            { number: 2, parent: 1 },
        ]);
        const full = Array.from({ length: OPEN_ISSUE_LIMIT }, (_, i) => ({
            number: i + 1,
            parent: null,
        }));
        expect(() => readOpenTree("o/r", () => JSON.stringify(full))).toThrow(
            /may be truncated/
        );
    });
});

describe("mirrorPriorities — the pass, fail-closed (issue #13737)", () => {
    function deps(over: Partial<MirrorDeps> = {}) {
        const written: MirrorWrite[] = [];
        const d: MirrorDeps = {
            readTree: () => TREE,
            readBoard: () => ({ 10: "P1" }),
            write: (w) => void written.push(w),
            ...over,
        };
        return { d, written };
    }

    it("writes every planned value", () => {
        const { d, written } = deps();
        expect(
            mirrorPriorities({ dryRun: false, log: () => {}, deps: d })
        ).toBe(3);
        expect(written.map((w) => w.issue)).toEqual([11, 12, 13]);
    });

    it("a failed board read writes nothing — never reads a partial board as empty", () => {
        const { d, written } = deps({
            readBoard: () => {
                throw new Error(
                    "the board read stopped after 100 of 700 items"
                );
            },
        });
        expect(() =>
            mirrorPriorities({ dryRun: false, log: () => {}, deps: d })
        ).toThrow(/stopped after/);
        expect(written).toEqual([]);
    });

    it("a dry run writes nothing", () => {
        const { d, written } = deps();
        mirrorPriorities({ dryRun: true, log: () => {}, deps: d });
        expect(written).toEqual([]);
    });

    it("one failed write is logged and skipped; the pass ends in a throw naming the count", () => {
        const lines: string[] = [];
        const { d, written } = deps({
            write: (w) => {
                if (w.issue === 12) throw new Error("issue was transferred");
                written.push(w);
            },
        });
        expect(() =>
            mirrorPriorities({
                dryRun: false,
                log: (l) => lines.push(l),
                deps: d,
            })
        ).toThrow(/1 Priority write\(s\) failed/);
        expect(written.map((w) => w.issue)).toEqual([11, 13]);
        expect(lines).toContain(
            "priority   FAILED issue #12: issue was transferred"
        );
    });
});
