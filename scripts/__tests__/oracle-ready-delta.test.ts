// `oracle:report --delta` arithmetic (issue #3823).
import { describe, expect, it } from "vitest";
import type { CardRow } from "../lib/oracle-lockfile";
import {
    definitionMoved,
    formatDefinitionMoved,
    formatReadySample,
    formatReadyDelta,
    readyDelta,
    sampleNewlyReady,
} from "../lib/oracle-ready-delta";

const row = (oracleId: string, state: CardRow["state"]): CardRow => ({
    oracleId,
    name: `card-${oracleId}`,
    state,
});

describe("readyDelta", () => {
    const before = [
        row("a", "ready"),
        row("b", "quarantine"),
        row("c", "quarantine"),
        row("d", "ready"),
    ];
    const after = [
        row("a", "ready"),
        row("b", "ready"),
        row("c", "quarantine"),
        row("d", "quarantine"),
    ];
    const sets = [
        { code: "AAA", oracleIds: new Set(["a", "b"]) },
        { code: "BBB", oracleIds: new Set(["c", "d"]) },
    ];

    it("counts gains and losses per set and across the corpus", () => {
        expect(readyDelta(before, after, sets)).toEqual([
            {
                scope: "AAA",
                before: 1,
                after: 2,
                gained: ["card-b"],
                lost: [],
            },
            {
                scope: "BBB",
                before: 1,
                after: 0,
                gained: [],
                lost: ["card-d"],
            },
            {
                scope: "corpus",
                before: 2,
                after: 2,
                gained: ["card-b"],
                lost: ["card-d"],
            },
        ]);
    });

    it("prints a signed delta per scope", () => {
        const text = formatReadyDelta(readyDelta(before, after, sets), "base");
        expect(text).toMatch(/^AAA\s+1\s+2\s+\+1\s+0$/m);
        expect(text).toMatch(/^BBB\s+1\s+0\s+-1\s+1$/m);
        expect(text).toMatch(/^corpus\s+2\s+2\s+0\s+1$/m);
    });
});

describe("definitionMoved (issue #14892)", () => {
    const withDef = (
        id: string,
        state: CardRow["state"],
        definition: Record<string, unknown>
    ) => ({ ...row(id, state), definition }) as unknown as CardRow;

    it("lists a card ready on both sides whose definition differs, with the changed keys", () => {
        const before = [
            withDef("moved", "ready", { a: 1, b: 2, c: 3 }),
            withDef("same", "ready", { a: 1 }),
            withDef("gone", "ready", { a: 1 }),
        ];
        const after = [
            withDef("moved", "ready", { a: 1, b: 9, d: 4 }),
            withDef("same", "ready", { a: 1 }),
            withDef("gone", "quarantine", { a: 2 }),
            withDef("fresh", "ready", { a: 1 }),
        ];
        expect(definitionMoved(before, after)).toEqual([
            { name: "card-moved", keys: ["b", "c", "d"] },
        ]);
    });

    it("prints a line when there are none", () => {
        expect(formatDefinitionMoved([])).toContain("definition moved: 0");
    });
});

describe("sampleNewlyReady (issue #14892)", () => {
    const names = Array.from({ length: 40 }, (_, i) => `c${i}`);

    it("same seed, same cards; another seed, another draw", () => {
        const a = sampleNewlyReady(names, 5, "abc123");
        expect(sampleNewlyReady(names, 5, "abc123")).toEqual(a);
        expect(a).toHaveLength(5);
        expect(sampleNewlyReady(names, 5, "def456")).not.toEqual(a);
    });

    it("fewer than N returns all", () => {
        expect(sampleNewlyReady(["b", "a"], 15, "x")).toEqual(["a", "b"]);
    });

    it("formats text and definition per card", () => {
        const out = formatReadySample([
            { name: "A", text: "Draw a card.", definition: { x: 1 } },
        ]);
        expect(out).toContain("Draw a card.");
        expect(out).toContain('"x": 1');
    });
});
