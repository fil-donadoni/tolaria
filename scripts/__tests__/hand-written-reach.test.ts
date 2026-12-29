// `bot:reach:hand` (issue #15240) — the pure half. The play itself is
// `playBotReach`, tested where it lives.
import { describe, expect, it } from "vitest";
import {
    dealShards,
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
    botHash: "b",
});

describe("planHandWrittenReach", () => {
    const scope = [
        { oracleId: "same", defHash: "d" },
        { oracleId: "edited", defHash: "new" },
        { oracleId: "added", defHash: "d" },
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
