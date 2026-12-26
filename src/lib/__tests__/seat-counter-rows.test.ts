// The phone's counters sheet lists every LIVE counter on a seat with the
// sentence its desktop tooltip says (issue #13112) — the ring's count badge is
// this list's length.
import { describe, it, expect } from "vitest";
import { seatCounterRows } from "~/lib/seat-counter-rows";

const NOW = 1_000_000;

describe("seatCounterRows", () => {
    it("a seat with nothing live has no rows", () => {
        expect(
            seatCounterRows(
                { id: "p1", poisonCounters: 0, energyCounters: 0 },
                {},
                NOW
            )
        ).toEqual([]);
    });

    it("lists every live counter, in plaque order, with its tooltip sentence", () => {
        const rows = seatCounterRows(
            {
                id: "p1",
                poisonCounters: 1,
                speed: 4,
                energyCounters: 3,
                experienceCounters: 2,
            },
            {
                playerRestrictions: [
                    { playerId: "p1", kind: "cantGainLife", duration: "turn" },
                    { playerId: "p1", kind: "cantCastSpells" },
                    {
                        playerId: "p2",
                        kind: "cantCastSpells",
                        duration: "turn",
                    },
                ] as never,
                matchClock: {
                    players: [{ playerId: "p1", remainingMs: 125_000 }],
                } as never,
            },
            NOW
        );
        expect(rows).toEqual([
            { kind: "poison", sentence: "1 poison counter (lose at 10)" },
            {
                kind: "speed",
                sentence:
                    "Max speed (raised once on each of your turns when an opponent loses life)",
            },
            { kind: "energy", sentence: "3 energy counters" },
            { kind: "experience", sentence: "2 experience counters" },
            { kind: "lifeGainLock", sentence: "Can't gain life this turn" },
            {
                kind: "castLock",
                sentence: "Can't cast spells for the rest of the game",
            },
            { kind: "matchClock", sentence: "Match clock: 2:05 left" },
        ]);
    });

    it("rows the from-hand-only lock", () => {
        const rows = seatCounterRows(
            { id: "p1" },
            {
                playerRestrictions: [
                    { playerId: "p1", kind: "cantCastOutsideHand" },
                ] as never,
            },
            NOW
        );
        expect(rows).toEqual([
            {
                kind: "castLock",
                sentence: "Can't cast spells from anywhere other than hand",
            },
        ]);
    });

    it("another seat's restriction and clock never count", () => {
        expect(
            seatCounterRows(
                { id: "p1" },
                {
                    playerRestrictions: [
                        { playerId: "p2", kind: "cantGainLife" },
                    ] as never,
                    matchClock: {
                        players: [{ playerId: "p2", remainingMs: 1 }],
                    } as never,
                },
                NOW
            )
        ).toEqual([]);
    });
    it("a this-turn cast lock says so (CR 514.2)", () => {
        expect(
            seatCounterRows(
                { id: "p1" },
                {
                    playerRestrictions: [
                        {
                            playerId: "p1",
                            kind: "cantCastSpells",
                            duration: "turn",
                        },
                    ] as never,
                },
                NOW
            )
        ).toEqual([
            { kind: "castLock", sentence: "Can't cast spells this turn" },
        ]);
    });
});
