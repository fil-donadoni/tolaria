// The opening roll (issue #11681) only SHOWS a decision the server already
// made (CR 103.1): the numbers are derived from the match's identity.
import { describe, expect, it } from "vitest";
import { openingRoll } from "../opening-roll";

const IDS = Array.from({ length: 2000 }, (_, i) => `k57match${i}x`);

describe("openingRoll", () => {
    it("never ties, stays on a d20, and gives the chooser the higher number", () => {
        for (const id of IDS) {
            for (const chooser of ["a", "b"]) {
                const roll = openingRoll(id, chooser);
                expect(roll.winner).toBeGreaterThan(roll.loser);
                expect(roll.loser).toBeGreaterThanOrEqual(1);
                expect(roll.winner).toBeLessThanOrEqual(20);
                expect(roll.of(chooser)).toBe(roll.winner);
                expect(roll.of(chooser === "a" ? "b" : "a")).toBe(roll.loser);
            }
        }
    });

    it("is the same on every reload and for both players", () => {
        for (const id of IDS.slice(0, 50)) {
            const mine = openingRoll(id, "a");
            const theirs = openingRoll(id, "a");
            expect([mine.winner, mine.loser]).toEqual([
                theirs.winner,
                theirs.loser,
            ]);
        }
    });

    it("varies from match to match over the whole die", () => {
        const winners = new Set(IDS.map((id) => openingRoll(id, "a").winner));
        const losers = new Set(IDS.map((id) => openingRoll(id, "a").loser));
        // Every winning face 2–20 and every losing face 1–19 comes up.
        expect(winners.size).toBe(19);
        expect(losers.size).toBe(19);
    });
});
