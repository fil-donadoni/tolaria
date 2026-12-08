import { describe, expect, it } from "vitest";
import { lifePoints, turningPoints, type LifePoint } from "../life-series";

const points = (...pairs: [number, number][]): LifePoint[] =>
    pairs.map(([self, opponent], turn) => ({ turn, self, opponent }));

describe("lifePoints", () => {
    it("reads the viewer's seat and ends on the game-over totals", () => {
        expect(
            lifePoints([20, 20, 18, 20], { self: 1, opponent: 0 }, 2, {
                self: 20,
                opponent: 0,
            })
        ).toEqual([
            { turn: 0, self: 20, opponent: 20 },
            { turn: 1, self: 20, opponent: 18 },
            { turn: 2, self: 20, opponent: 0 },
        ]);
    });

    it("replaces an entry already recorded for the final turn", () => {
        expect(
            lifePoints([20, 20, 18, 20], { self: 0, opponent: 1 }, 1, {
                self: 15,
                opponent: 20,
            }).map((p) => p.self)
        ).toEqual([20, 15]);
    });

    it("is empty when the game recorded no series", () => {
        const final = { self: 20, opponent: 20 };
        const seats = { self: 0, opponent: 1 };
        expect(lifePoints(undefined, seats, 4, final)).toEqual([]);
        expect(lifePoints([], seats, 4, final)).toEqual([]);
    });
});

describe("turningPoints", () => {
    it("picks the largest swings of the life difference, in turn order", () => {
        const series = points(
            [20, 20],
            [20, 18], // swing 2
            [11, 18], // swing 9
            [11, 17], // swing 1
            [11, 5] // swing 12
        );
        expect(turningPoints(series, 2)).toEqual([
            { turn: 2, selfChange: -9, opponentChange: 0 },
            { turn: 4, selfChange: 0, opponentChange: -12 },
        ]);
    });

    it("ignores a turn that moved both totals alike or neither", () => {
        expect(turningPoints(points([20, 20], [20, 20], [15, 15]))).toEqual([]);
    });

    it("prefers the earlier of two equal swings", () => {
        const series = points([20, 20], [17, 20], [17, 17]);
        expect(turningPoints(series, 1).map((p) => p.turn)).toEqual([1]);
    });

    it("has nothing to mark on a single point", () => {
        expect(turningPoints(points([20, 20]))).toEqual([]);
    });
});
