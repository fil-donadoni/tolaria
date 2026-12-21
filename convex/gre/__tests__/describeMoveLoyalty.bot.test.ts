// CR 606.2 / 606.4 — a planeswalker's loyalty abilities are told apart by
// their loyalty cost, the way players say them ("Oko +2"): an activation label
// that names the card alone reads every one of them the same. Two abilities of
// one permanent sharing a cost (Chandra, Torch of Defiance's two +1s) are
// numbered in printed order.
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { readerMoveLabel } from "../ai/verdicts/readerLabel";
import { describeMove } from "../describeMove";
import { enumerateMoves, type Move } from "../moves";
import type { GameState } from "../state";

const id = (name: string) => getCardByName(name).id;

function activationsOf(
    state: GameState,
    sourceId: string
): Extract<Move, { kind: "activate-ability" }>[] {
    return enumerateMoves(state, "p1").filter(
        (m): m is Extract<Move, { kind: "activate-ability" }> =>
            m.kind === "activate-ability" && m.cardInstanceId === sourceId
    );
}

function boardWith(name: string, sourceId: string, loyalty: number): GameState {
    const walker = makeInstance(id(name), {
        id: sourceId,
        counters: { loyalty },
    });
    const bears = makeInstance(id("Grizzly Bears"), { id: "bears" });
    const elves = makeInstance(id("Llanowar Elves"), { id: "elves" });
    return makeState({
        players: [
            makePlayer("p1", { battlefield: [walker, bears] }),
            makePlayer("p2", { battlefield: [elves] }),
        ],
    });
}

describe("describeMove names a loyalty ability by its cost (CR 606.2)", () => {
    it("two abilities sharing a cost are numbered in printed order, targets kept", () => {
        const state = boardWith("Chandra, Torch of Defiance", "chandra", 4);
        const labels = activationsOf(state, "chandra").map((m) =>
            describeMove(m, state)
        );
        expect(labels).toEqual(
            expect.arrayContaining([
                "activate Chandra, Torch of Defiance +1 (1)",
                "activate Chandra, Torch of Defiance +1 (2)",
                "activate Chandra, Torch of Defiance −3 → Llanowar Elves",
            ])
        );
    });

    it("a planeswalker with distinct costs gets no numbering, targets kept", () => {
        const state = boardWith("Oko, Thief of Crowns", "oko", 4);
        const labels = activationsOf(state, "oko").map((m) =>
            describeMove(m, state)
        );
        expect(labels).toEqual(
            expect.arrayContaining([
                "activate Oko, Thief of Crowns +2",
                "activate Oko, Thief of Crowns +1 → Grizzly Bears",
            ])
        );
        expect(labels.some((l) => / \(\d\)/.test(l))).toBe(false);
    });

    it("a 0 ability reads 0", () => {
        const state = boardWith("Jace, the Mind Sculptor", "jace", 3);
        const labels = activationsOf(state, "jace").map((m) =>
            describeMove(m, state)
        );
        expect(labels).toContain("activate Jace, the Mind Sculptor 0");
    });

    it("the Judge's reader label names the same cost", () => {
        const state = boardWith("Chandra, Torch of Defiance", "chandra", 4);
        const labels = activationsOf(state, "chandra").map((m) =>
            readerMoveLabel(m, state)
        );
        expect(labels).toEqual(
            expect.arrayContaining([
                "activate Chandra, Torch of Defiance +1 (1)",
                "activate Chandra, Torch of Defiance +1 (2)",
                "activate Chandra, Torch of Defiance −3 → Llanowar Elves",
            ])
        );
    });
});
