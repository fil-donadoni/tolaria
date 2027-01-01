// The pure half of the admin Users page (issue #15571).
import { describe, expect, it } from "vitest";
import {
    activityStatus,
    addMatchDay,
    DAY_MS,
    HOUR_MS,
    hourBit,
    presenceWindow,
    presentHours,
    recentMatchCount,
    summarizeMatches,
    utcDay,
    type MatchDay,
    type SummarizedMatch,
} from "../lib/userActivity";

const NOON = Date.UTC(2027, 0, 20, 12, 30);

describe("presence hours", () => {
    it("gives back the start of every hour it was marked with", () => {
        const midnight = Date.UTC(2027, 0, 20, 0, 5);
        const late = Date.UTC(2027, 0, 20, 23, 59);
        const row = {
            day: utcDay(NOON),
            hours: hourBit(midnight) | hourBit(NOON) | hourBit(late),
        };
        expect(presentHours(row)).toEqual([
            Date.UTC(2027, 0, 20, 0),
            Date.UTC(2027, 0, 20, 12),
            Date.UTC(2027, 0, 20, 23),
        ]);
    });
});

describe("the 30-day Match count", () => {
    it("leaves out presence older than its window", () => {
        const now = Date.UTC(2027, 0, 20);
        const day = utcDay(now);
        expect(
            presenceWindow([{ day }, { day: day - 89 }, { day: day - 90 }], now)
        ).toEqual([{ day }, { day: day - 89 }]);
    });

    it("adds to the day, and forgets days outside the window on both sides", () => {
        let days: MatchDay[] = [];
        days = addMatchDay(days, NOON - 29 * DAY_MS);
        days = addMatchDay(days, NOON);
        days = addMatchDay(days, NOON + HOUR_MS);
        expect(recentMatchCount(days, NOON)).toBe(3);
        // Read a day later with no write in between.
        expect(recentMatchCount(days, NOON + DAY_MS)).toBe(2);
        // The write drops what the window left behind.
        expect(addMatchDay(days, NOON + DAY_MS)).toEqual([
            { day: utcDay(NOON), matches: 2 },
            { day: utcDay(NOON) + 1, matches: 1 },
        ]);
    });
});

describe("activityStatus", () => {
    const old = NOON - 300 * DAY_MS;
    it.each([
        ["new", NOON - 14 * DAY_MS, null],
        ["new", NOON - DAY_MS, NOON],
        ["active", old, NOON - 7 * DAY_MS],
        ["fading", old, NOON - 7 * DAY_MS - 1],
        ["fading", old, NOON - 30 * DAY_MS],
        ["gone", old, NOON - 30 * DAY_MS - 1],
        ["gone", old, null],
    ] as const)("%s", (status, joinedAt, lastSeenAt) => {
        expect(activityStatus({ joinedAt, lastSeenAt }, NOON)).toBe(status);
    });
});

describe("summarizeMatches", () => {
    const match = (over: Partial<SummarizedMatch>): SummarizedMatch => ({
        kind: "human",
        format: "legacy",
        bestOf: 3,
        deckName: "Burn",
        ending: "played",
        result: "win",
        ...over,
    });

    it("ranks by count and tells whose concession or clock it was", () => {
        const summary = summarizeMatches([
            match({}),
            match({ ending: "conceded", result: "loss" }),
            match({ ending: "conceded", result: "loss" }),
            match({ ending: "conceded", result: "win" }),
            match({ ending: "timeout", result: "loss", deckName: "Elves" }),
            match({ kind: "bot", botDifficulty: "hard", bestOf: 1 }),
        ]);
        expect(summary.decks).toEqual([
            { key: "Burn", matches: 5 },
            { key: "Elves", matches: 1 },
        ]);
        expect(summary.endings).toEqual([
            { key: "conceded-self", matches: 2 },
            { key: "played", matches: 2 },
            { key: "conceded-opponent", matches: 1 },
            { key: "timeout-self", matches: 1 },
        ]);
        expect(summary.botDifficulties).toEqual([{ key: "hard", matches: 1 }]);
        expect(summary.limitedOrigins).toEqual([]);
    });

    it("leaves Tabletop out of the endings: conceding is how it ends", () => {
        const summary = summarizeMatches([
            match({ tabletop: true, ending: "conceded", result: "loss" }),
        ]);
        expect(summary.matches).toBe(1);
        expect(summary.endings).toEqual([]);
    });
});
