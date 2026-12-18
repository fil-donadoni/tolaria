// A position's turn as a player says it (issue #12383): the active seat's own
// turn number and whether it is on the play — never the engine's global
// count, which reads "Turn 10" on the second player's fifth turn.
import { describe, expect, it } from "vitest";
import {
    readPositionTurn,
    seatOnThePlay,
    specPositionTurn,
    turnLabel,
} from "../position-turn";

describe("readPositionTurn", () => {
    it("reads the second player's fifth turn as turn 5, on the draw", () => {
        expect(
            readPositionTurn({
                turn: 10,
                activeTurnsTaken: 5,
                otherTurnsTaken: 5,
            })
        ).toEqual({ activeSeatTurn: 5, activeOnThePlay: false });
    });

    it("reads the starting player's fifth turn as turn 5, on the play", () => {
        expect(
            readPositionTurn({
                turn: 9,
                activeTurnsTaken: 5,
                otherTurnsTaken: 4,
            })
        ).toEqual({ activeSeatTurn: 5, activeOnThePlay: true });
    });

    it("counts an extra turn in the seat's own number", () => {
        // Turns 1 and 3 the starting player's, turn 2 the other's, turn 4 an
        // extra turn of the starting player.
        expect(
            readPositionTurn({
                turn: 4,
                activeTurnsTaken: 3,
                otherTurnsTaken: 1,
            })
        ).toEqual({ activeSeatTurn: 3, activeOnThePlay: true });
    });

    it("reads play/draw from the recorded starting player over the counts (CR 103.1)", () => {
        // Turns 1 and 4 the starting player's; turns 2, 3 (an extra turn,
        // CR 500.7) and 5 the other seat's: the counts favour the second
        // player, who is still on the draw.
        expect(
            readPositionTurn({
                turn: 5,
                activeTurnsTaken: 3,
                otherTurnsTaken: 2,
                activeIsStartingPlayer: false,
            })
        ).toEqual({ activeSeatTurn: 3, activeOnThePlay: false });
        expect(
            readPositionTurn({ turn: 5, activeIsStartingPlayer: false })
        ).toEqual({ activeSeatTurn: 3, activeOnThePlay: false });
    });

    it("derives both by alternation when no counts are known", () => {
        expect(readPositionTurn({ turn: 10 })).toEqual({
            activeSeatTurn: 5,
            activeOnThePlay: false,
        });
        expect(readPositionTurn({ turn: 5 })).toEqual({
            activeSeatTurn: 3,
            activeOnThePlay: true,
        });
    });

    it("ignores counts that do not add up to the engine turn", () => {
        // A spec rebuilt without recorded counts keeps the builder's 1 and 0.
        expect(
            readPositionTurn({
                turn: 10,
                activeTurnsTaken: 1,
                otherTurnsTaken: 0,
            })
        ).toEqual({ activeSeatTurn: 5, activeOnThePlay: false });
    });
});

describe("specPositionTurn", () => {
    it("reads the spec's active seat, `me` by default", () => {
        const spec = { turn: 10, turnsTaken: { me: 5, opp: 5 } };
        const reading = specPositionTurn({ ...spec, activePlayer: "opp" });
        expect(reading).toEqual({ activeSeatTurn: 5, activeOnThePlay: false });
        expect(turnLabel(reading!)).toBe("Turn 5");
        expect(
            specPositionTurn({ turn: 7, turnsTaken: { me: 3, opp: 4 } })
        ).toEqual({ activeSeatTurn: 3, activeOnThePlay: false });
    });

    it("reads the spec's starting player when it records one (CR 103.1)", () => {
        // `me` started; `opp` took an extra turn and leads on turns taken.
        expect(
            specPositionTurn({
                turn: 5,
                turnsTaken: { me: 2, opp: 3 },
                activePlayer: "opp",
                startingPlayer: "me",
            })
        ).toEqual({ activeSeatTurn: 3, activeOnThePlay: false });
    });

    it("is undefined when the spec names no turn", () => {
        expect(specPositionTurn({})).toBeUndefined();
    });
});

describe("seatOnThePlay", () => {
    it("is the active seat's reading for the active seat, the opposite otherwise", () => {
        const reading = { activeSeatTurn: 5, activeOnThePlay: false };
        expect(seatOnThePlay(reading, true)).toBe(false);
        expect(seatOnThePlay(reading, false)).toBe(true);
    });
});
