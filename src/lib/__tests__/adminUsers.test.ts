// Filters, words and the presence grid of the admin Users page (issue #15571).
import { describe, expect, it } from "vitest";
import { DAY_MS, hourBit, utcDay } from "@convex/lib/userActivity";
import {
    matchEnding,
    presenceOf,
    visibleUsers,
    withActivity,
    type AdminUser,
    type AdminUserMatch,
} from "../adminUsers";
import { parseUsersSearch } from "../adminUsersSearch";

const NOW = new Date(2027, 0, 20, 21, 30).getTime();

function user(nickname: string, over: Partial<AdminUser> = {}) {
    return withActivity(
        {
            _id: nickname as AdminUser["_id"],
            nickname,
            email: null,
            avatar: null,
            role: "player",
            joinedAt: NOW - 300 * DAY_MS,
            lastSeenAt: null,
            lastMatchAt: null,
            matches: 0,
            matchDays: [],
            limitedPlayed: 0,
            limitedCreated: 0,
            decks: 0,
            limitedDecks: 0,
            reports: 0,
            human: { win: 0, loss: 0, draw: 0 },
            bot: { win: 0, loss: 0, draw: 0 },
            solo: 0,
            ...over,
        },
        NOW
    );
}

describe("visibleUsers", () => {
    const users = [
        user("Ada", { role: "admin", lastSeenAt: NOW, matches: 9 }),
        user("Bo", { email: "Bo@Example.com", role: "tester", matches: 10 }),
        user("Cy", { role: "tester", lastSeenAt: NOW - 20 * DAY_MS }),
    ];
    const names = (
        filters: Partial<Parameters<typeof visibleUsers>[1]>,
        sort: Parameters<typeof visibleUsers>[2] = {
            key: "nickname",
            direction: "asc",
        }
    ) =>
        visibleUsers(users, { text: "", ...filters }, sort).map(
            (u) => u.nickname
        );

    it("combines text, role and status", () => {
        expect(names({ text: " EXAMPLE " })).toEqual(["Bo"]);
        expect(names({ role: "tester" })).toEqual(["Bo", "Cy"]);
        expect(names({ role: "tester", status: "fading" })).toEqual(["Cy"]);
        expect(names({ role: "admin", status: "gone" })).toEqual([]);
    });

    it("sorts counts as numbers, never-seen as oldest, status by how far gone", () => {
        expect(names({}, { key: "matches", direction: "desc" })).toEqual([
            "Bo",
            "Ada",
            "Cy",
        ]);
        expect(names({}, { key: "lastSeenAt", direction: "desc" })).toEqual([
            "Ada",
            "Cy",
            "Bo",
        ]);
        expect(names({}, { key: "status", direction: "asc" })).toEqual([
            "Ada",
            "Cy",
            "Bo",
        ]);
    });
});

describe("presenceOf", () => {
    const here = (at: number) => ({
        day: utcDay(at),
        hours: hourBit(at),
        phone: false,
        desktop: true,
    });

    it("reads the UTC hours in local time and finds the busiest one", () => {
        const tuesday = new Date(2027, 0, 19, 21).getTime();
        const presence = presenceOf(
            [
                here(tuesday),
                here(tuesday - 7 * DAY_MS),
                here(new Date(2027, 0, 17, 9).getTime()),
                here(tuesday - 42 * DAY_MS),
            ],
            NOW
        );
        expect(presence.busiest).toEqual({ weekday: 1, hour: 21 });
        expect(presence.peak).toBe(3);
        expect(presence.grid[6]![9]).toBe(1);
        // The day 42 days before is on the grid, not in the last 30.
        expect(presence.activeDays).toBe(3);
    });

    it("counts at most 30 active days, today included", () => {
        const daily = Array.from({ length: 40 }, (_, i) =>
            here(new Date(2027, 0, 20 - i, 21).getTime())
        );
        expect(presenceOf(daily, NOW).activeDays).toBe(30);
    });

    it("has no busiest hour with no visit", () => {
        expect(presenceOf([], NOW).busiest).toBeNull();
    });
});

describe("matchEnding", () => {
    const end = (over: Partial<AdminUserMatch>) =>
        matchEnding({ lastTurn: null, ...over } as AdminUserMatch);

    it("says whose concession it was, and on which turn", () => {
        expect(end({ ending: "conceded", result: "loss", lastTurn: 4 })).toBe(
            "They conceded, turn 4"
        );
        expect(end({ ending: "timeout", result: "win" })).toBe(
            "Opponent ran out of time"
        );
        expect(end({ ending: "conceded", result: "none" })).toBe("Conceded");
    });
});

describe("parseUsersSearch", () => {
    it("drops what the page does not know", () => {
        expect(
            parseUsersSearch({
                view: "x",
                role: "owner",
                status: "fading",
                tab: "decks",
                user: 7,
                deck: "d1",
            })
        ).toEqual({
            view: undefined,
            role: undefined,
            status: "fading",
            user: undefined,
            tab: "decks",
            match: undefined,
            deck: "d1",
        });
    });
});
