// `bot:reach:hand` (issue #15240) — the pure half. The play itself is
// `playBotReach`, tested where it lives.
import { describe, expect, it } from "vitest";
import {
    currentVerdicts,
    dealShards,
    definitionDataHash,
    parseHandWrittenReach,
    planHandWrittenReach,
    serializeHandWrittenReach,
    shardCount,
    type HandWrittenReachRow,
} from "../lib/hand-written-reach";

const row = (oracleId: string, defHash = "d"): HandWrittenReachRow => ({
    oracleId,
    name: oracleId,
    outcome: "played",
    defHash,
    dataHash: `data-${defHash}`,
    botHash: "b",
});

describe("planHandWrittenReach", () => {
    const scope = [
        { oracleId: "same", defHash: "d", dataHash: "data-d" },
        { oracleId: "edited", defHash: "new", dataHash: "data-new" },
        { oracleId: "added", defHash: "d", dataHash: "data-d" },
    ];
    const previous = [row("same"), row("edited"), row("retired")];

    it("plays only the added and the edited, and drops a card out of scope", () => {
        const plan = planHandWrittenReach(scope, previous);
        expect(plan.kept).toEqual([row("same")]);
        expect(plan.toPlay).toEqual(["edited", "added"]);
    });

    it("a replay plays the whole scope", () => {
        const plan = planHandWrittenReach(scope, previous, true);
        expect(plan.kept).toEqual([]);
        expect(plan.toPlay).toEqual(["same", "edited", "added"]);
    });
});

describe("planHandWrittenReach, a sweep that failed", () => {
    it("plays the card again though its definition is unchanged", () => {
        const failed: HandWrittenReachRow = {
            ...row("a"),
            outcome: "ignored",
            cause: "harness-error",
        };
        const scope = [{ oracleId: "a", defHash: "d", dataHash: "data-d" }];
        expect(planHandWrittenReach(scope, [failed]).toPlay).toEqual(["a"]);
    });
});

describe("currentVerdicts", () => {
    const ignored = (defHash: string) => ({
        oracleId: "a",
        outcome: "ignored",
        cause: "never-chosen",
        defHash,
    });
    const today = new Map([["a", "data-d"]]);

    it("drops a verdict played on an older definition", () => {
        expect(currentVerdicts([row("a", "old")], [], today).size).toBe(0);
        expect(currentVerdicts([row("a")], [], today).size).toBe(1);
    });

    it("takes a Target List's verdict only on the same definition", () => {
        const outcome = (defHash: string) =>
            currentVerdicts([row("a")], [ignored(defHash)], today).get("a")
                ?.outcome;
        expect(outcome("d")).toBe("ignored");
        expect(outcome("old")).toBe("played");
    });
});

describe("definitionDataHash", () => {
    it("moves with the data, never with a function's text", () => {
        const base = definitionDataHash({ cost: 1, resolve: () => 1 });
        expect(definitionDataHash({ cost: 1, resolve: () => 2 })).toBe(base);
        expect(definitionDataHash({ cost: 2, resolve: () => 1 })).not.toBe(
            base
        );
        expect(definitionDataHash({ cost: 1 })).not.toBe(base);
    });
});

describe("sharding", () => {
    it("deals every card exactly once and starts no empty process", () => {
        const items = ["a", "b", "c", "d", "e"];
        expect(dealShards(items, 2).flat().sort()).toEqual(items);
        expect(dealShards(["a"], 4)).toEqual([["a"]]);
    });

    it("leaves a loaded machine its cores", () => {
        expect(shardCount(8, 20)).toBe(2);
        expect(shardCount(8, 4.5)).toBe(3);
        expect(shardCount(16, 0)).toBe(5);
    });
});

describe("the artifact's shape", () => {
    it("is one line per row sorted by id, whatever order the shards finish in", () => {
        const text = serializeHandWrittenReach([row("b"), row("a")]);
        expect(text).toBe(serializeHandWrittenReach([row("a"), row("b")]));
        expect(text.trimEnd().split("\n")).toHaveLength(4);
        expect(parseHandWrittenReach(text).map((r) => r.oracleId)).toEqual([
            "a",
            "b",
        ]);
    });
});
