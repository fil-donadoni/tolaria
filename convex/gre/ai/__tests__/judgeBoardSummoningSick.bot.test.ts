// CR 302.6 — control continuity is a fact of every permanent, not only of a
// creature: a land or an artifact can become one later in the turn (a manland,
// crew, any animate effect), and whether it can then attack depends on when it
// arrived. A printed board that marked creatures only hid it (issue #13714).
import { describe, expect, it } from "vitest";
import type { ScenarioSpec } from "../../../debugScenarioSpec";
import { seatPlayerId } from "../blade/matcher";
import { buildVerdictPosition } from "../verdicts/candidates";
import {
    renderJudgeBoard,
    visiblePermanentLines,
} from "../verdicts/judgeBoard";

const SPEC: ScenarioSpec = {
    cards: [
        { name: "Mishra's Factory", owner: "me" },
        { name: "Mishra's Factory", owner: "me", summoningSick: true },
        { name: "Smuggler's Copter", owner: "me", summoningSick: true },
        { name: "Grizzly Bears", owner: "opp", summoningSick: true },
    ],
    turn: 5,
    phase: "PRECOMBAT_MAIN",
    activePlayer: "me",
};

describe("the printed board's summoning-sick mark (CR 302.6)", () => {
    const state = buildVerdictPosition(SPEC);
    const seat = seatPlayerId(state, "me");

    it("marks every permanent that arrived this turn, a creature or not, and no other", () => {
        const board = renderJudgeBoard(state, seat);
        const marked = board
            .split("\n")
            .filter((line) => line.includes("(summoning sick)"))
            .map((line) => line.replace(/^\s*- | \(summoning sick\).*$/g, ""));
        expect(marked).toEqual([
            "Mishra's Factory",
            "Smuggler's Copter",
            "Grizzly Bears 2/2",
        ]);
        expect(board).toMatch(/- Mishra's Factory \[\d+\]/);
    });

    it("tells two copies of one land apart by it", () => {
        const factories = [
            ...visiblePermanentLines(state, seat).values(),
        ].filter((line) => line.startsWith("Mishra's Factory"));
        expect(new Set(factories).size).toBe(2);
    });
});
