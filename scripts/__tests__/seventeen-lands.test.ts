// 17Lands public dataset → Pick Ratings and draft exam, the pure half (issue
// #14752). Rows are written here; no dataset is read.
import { describe, expect, it } from "vitest";
import {
    handColumns,
    isTopPlayerRow,
    parseCsvLine,
    ratingsFromTallies,
    tallyGame,
    type CardTally,
} from "../lib/seventeen-lands";

const HEADER = parseCsvLine(
    'won,opening_hand_Bat,drawn_Bat,deck_Bat,"opening_hand_Mabel, Heir","drawn_Mabel, Heir","deck_Mabel, Heir",user_n_games_bucket,user_game_win_rate_bucket'
);

describe("parseCsvLine", () => {
    it("keeps the comma of a quoted card name", () => {
        expect(parseCsvLine('a,"Mabel, Heir",b')).toEqual([
            "a",
            "Mabel, Heir",
            "b",
        ]);
    });

    it("reads a doubled quote as one, and an empty last field", () => {
        expect(parseCsvLine('"say ""hi""",')).toEqual(['say "hi"', ""]);
    });
});

describe("isTopPlayerRow — read off the last two columns, before parsing", () => {
    it.each([
        ["x,100,0.6", true],
        ["x,1000,0.7000000000000001", true],
        ["x,50,0.9", false],
        ["x,500,0.58", false],
        ["x,100,", false],
        ["x,,0.7", false],
    ])("%s → %s", (line, expected) => {
        expect(isTopPlayerRow(line)).toBe(expected);
    });
});

describe("tallyGame — games in hand", () => {
    it("counts a card in the opening hand or drawn, once per copy, never one left in the deck", () => {
        const columns = handColumns(HEADER);
        const tallies = new Map<string, CardTally>();
        const add = (line: string) =>
            tallyGame(tallies, columns, HEADER, parseCsvLine(line));
        add("True,1,1,2,0,0,1,100,0.6");
        add("False,0,1,2,0,0,1,100,0.6");
        expect(tallies.get("Bat")).toEqual({ games: 3, wins: 2 });
        expect(tallies.has("Mabel, Heir")).toBe(false);
    });
});

describe("ratingsFromTallies", () => {
    const spread = new Map<string, CardTally>(
        [0.5, 0.55, 0.6, 0.65, 0.7].map((p, i) => [
            `card${i}`,
            { games: 10_000, wins: 10_000 * p },
        ])
    );

    it("orders cards by win rate, centred on the scale's middle", () => {
        const ratings = ratingsFromTallies(spread);
        const values = [0, 1, 2, 3, 4].map((i) => ratings.get(`card${i}`)!);
        expect([...values].sort((a, b) => a - b)).toEqual(values);
        expect(new Set(values).size).toBe(5);
        expect(values[2]).toBe(2.9);
    });

    it("pulls a card with few games towards the mean", () => {
        const ratings = ratingsFromTallies(
            new Map([
                ...spread,
                ["lucky", { games: 5, wins: 4 }],
                ["proven", { games: 10_000, wins: 7_500 }],
            ])
        );
        expect(ratings.get("lucky")!).toBeLessThan(ratings.get("proven")!);
        expect(ratings.get("lucky")!).toBeLessThan(ratings.get("card4")!);
    });

    it("stays inside the rating bounds, whatever the outlier", () => {
        const ratings = ratingsFromTallies(
            new Map([
                ...Array.from({ length: 60 }, (_, i): [string, CardTally] => [
                    `mid${i}`,
                    { games: 10_000, wins: 6_000 + (i % 3) * 50 },
                ]),
                ["bomb", { games: 10_000, wins: 9_500 }],
                ["trap", { games: 10_000, wins: 1_000 }],
            ])
        );
        expect(ratings.get("bomb")).toBe(5);
        expect(ratings.get("trap")).toBe(0.5);
    });

    it("rates equal cards the same instead of dividing by a zero spread", () => {
        const flat = new Map<string, CardTally>([
            ["a", { games: 1000, wins: 600 }],
            ["b", { games: 1000, wins: 600 }],
        ]);
        expect([...ratingsFromTallies(flat).values()]).toEqual([2.9, 2.9]);
    });
});
