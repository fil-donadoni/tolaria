// A designated player's decision as a record (ADR 0187 Decision 5, issue
// #11342): who is a source, what one decision stores, which side of the
// split it lands on, and how the drain stores it.

import { describe, expect, it } from "vitest";
import type { ScenarioSpec } from "../../../../debugScenarioSpec";
import { createMemoryVerdictStore } from "../../../../verdictStoreMemory";
import {
    DESIGNATED_DECISION_OBJECT_PREFIX,
    designatedDecisionOf,
    designatedDecisionObjectName,
    parseDesignatedAccounts,
    playbookCaptureStanding,
    storeDesignatedDecisions,
    type DesignatedDecision,
    type DesignatedDecisionInput,
} from "../designated";
import { playbookSideOfGame } from "../split";

const SPEC: ScenarioSpec = {
    cards: [{ name: "Mountain", owner: "me", zone: "hand" }],
    phase: "PRECOMBAT_MAIN",
    turn: 3,
};

const input = (over: Partial<DesignatedDecisionInput> = {}) => ({
    spec: SPEC,
    candidates: [
        { key: "play:a", description: "Play Mountain" },
        { key: "pass", description: "Pass priority" },
    ],
    playedIndex: 0,
    gameId: "game-1",
    seq: 12,
    ...over,
});

const SOURCE = "happy-otter-123:u1";

function built(
    over: Partial<DesignatedDecisionInput> = {}
): DesignatedDecision {
    const out = designatedDecisionOf(input(over), SOURCE, 1_700_000_000_000);
    if (!("decision" in out)) throw new Error(out.refused);
    return out.decision;
}

describe("who is a source", () => {
    it("reads the designated accounts as ids, by comma or whitespace", () => {
        expect([...parseDesignatedAccounts(" u1, u2\nu3 ")]).toEqual([
            "u1",
            "u2",
            "u3",
        ]);
        expect(parseDesignatedAccounts(undefined).size).toBe(0);
        expect(parseDesignatedAccounts("   ").size).toBe(0);
    });

    it("refuses a malformed list without echoing it", () => {
        expect(() => parseDesignatedAccounts("u1, someone@mail")).toThrow(
            /PLAYBOOK_DESIGNATED_ACCOUNTS is not a list of user ids/
        );
        try {
            parseDesignatedAccounts("someone@mail");
        } catch (error) {
            expect(String(error)).not.toContain("someone@mail");
        }
    });

    it("captures an account only when designated AND it accepted the notice", () => {
        const designated = new Set(["u1"]);
        expect(playbookCaptureStanding("u1", designated, "accepted")).toBe(
            "capturing"
        );
        expect(playbookCaptureStanding("u1", designated, null)).toBe(
            "notice-owed"
        );
        expect(playbookCaptureStanding("u1", designated, "declined")).toBe(
            "declined"
        );
        // Any other account contributes nothing, whatever it answered.
        for (const answer of ["accepted", "declined", null] as const) {
            expect(playbookCaptureStanding("u2", designated, answer)).toBe(
                "not-designated"
            );
        }
    });
});

describe("one decision, one record", () => {
    it("keeps every legal move, the one made, the game and the source", () => {
        const record = built();
        expect(record).toMatchObject({
            seat: "me",
            playedIndex: 0,
            gameId: "game-1",
            seq: 12,
            source: { id: SOURCE, kind: "designated-player" },
        });
        expect(record.candidates).toHaveLength(2);
        expect(record.id).toMatch(/^pd1-[0-9a-f]{64}$/);
    });

    it("lands on its game's side of the split, every decision of a game alike", () => {
        for (let g = 0; g < 20; g++) {
            const gameId = `game-${g}`;
            const sides = [1, 2, 3].map((seq) => built({ gameId, seq }).side);
            expect(new Set(sides)).toEqual(
                new Set([playbookSideOfGame(gameId)])
            );
        }
        const exam = Array.from({ length: 50 }, (_, g) =>
            playbookSideOfGame(`game-${g}`)
        ).filter((s) => s === "exam").length;
        expect(exam).toBeGreaterThan(0);
        expect(exam).toBeLessThan(50);
    });

    it("names a decision by its content: resent is one record, another seq or source another", () => {
        expect(built().id).toBe(built().id);
        expect(built({ seq: 13 }).id).not.toBe(built().id);
        const other = designatedDecisionOf(input(), "happy-otter-123:u2", 0);
        expect("decision" in other && other.decision.id).not.toBe(built().id);
    });

    it("refuses what states no decision or points outside its list", () => {
        const refused = (over: Partial<DesignatedDecisionInput>) =>
            "refused" in designatedDecisionOf(input(over), SOURCE, 0);
        expect(refused({ playedIndex: 2 })).toBe(true);
        expect(refused({ playedIndex: -1 })).toBe(true);
        expect(
            refused({
                candidates: [{ key: "pass", description: "Pass priority" }],
            })
        ).toBe(true);
        expect(
            refused({
                candidates: [
                    { key: "pass", description: "a" },
                    { key: "pass", description: "b" },
                ],
            })
        ).toBe(true);
        expect(refused({ gameId: "" })).toBe(true);
        expect(refused({ seq: 1.5 })).toBe(true);
    });
});

describe("the drain's store", () => {
    it("stores each record under its own name, outside the Verdict corpus, and reads it back", async () => {
        const store = createMemoryVerdictStore();
        const a = built();
        const b = built({ seq: 13 });
        const report = await storeDesignatedDecisions(store, [a, b]);
        expect(report).toEqual({ stored: [a.id, b.id], failed: [] });
        expect(await store.list(DESIGNATED_DECISION_OBJECT_PREFIX)).toEqual(
            [a, b].map((r) => designatedDecisionObjectName(r.id)).sort()
        );
        expect(await store.list("verdicts/")).toEqual([]);
        expect(await store.list("attestations/")).toEqual([]);
        // Stored again: the name is the content's, so it is still stored.
        expect(await storeDesignatedDecisions(store, [a])).toEqual({
            stored: [a.id],
            failed: [],
        });
    });

    it("leaves a record whose write fails for the next drain", async () => {
        const store = createMemoryVerdictStore();
        const a = built();
        const b = built({ seq: 13 });
        const failing = {
            ...store,
            put: async (name: string, bytes: Uint8Array, type: string) => {
                if (name === designatedDecisionObjectName(a.id)) {
                    throw new Error("503");
                }
                return store.put(name, bytes, type);
            },
        };
        const report = await storeDesignatedDecisions(failing, [a, b]);
        expect(report.stored).toEqual([b.id]);
        expect(report.failed).toEqual([{ decisionId: a.id, error: "503" }]);
    });
});
