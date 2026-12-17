import { describe, expect, it } from "vitest";
import { matchScoreOf, seatMatchScoreSentence } from "../seat-match-score";

const players = [
    { id: "a", score: 1 },
    { id: "b", score: 0 },
];
const bo3 = { bestOf: 3 as const, currentGameNumber: 2, players };

describe("matchScoreOf (issue #13135)", () => {
    it("is absent for Bo1, no Match and a Match still loading", () => {
        expect(matchScoreOf({ ...bo3, bestOf: 1 as never })).toBeUndefined();
        expect(matchScoreOf(null)).toBeUndefined();
        expect(matchScoreOf(undefined)).toBeUndefined();
    });
    it("carries each seat's score and the game number", () => {
        expect(matchScoreOf(bo3 as never)).toEqual({
            gameNumber: 2,
            scores: { a: 1, b: 0 },
        });
    });
    it("takes the game number from currentGameNumber, not the scores", () => {
        const drawn = {
            ...bo3,
            currentGameNumber: 2,
            players: [
                { id: "a", score: 0 },
                { id: "b", score: 0 },
            ],
        };
        const s = matchScoreOf(drawn as never)!;
        expect(seatMatchScoreSentence(s, "a")).toBe(
            "0 games won, first to 2 (game 2)"
        );
    });
});

describe("seatMatchScoreSentence", () => {
    it("reads the singular and the plural", () => {
        const s = matchScoreOf(bo3 as never)!;
        expect(seatMatchScoreSentence(s, "a")).toBe(
            "1 game won, first to 2 (game 2)"
        );
        expect(seatMatchScoreSentence(s, "b")).toBe(
            "0 games won, first to 2 (game 2)"
        );
    });
});
