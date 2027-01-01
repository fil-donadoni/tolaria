// The admin Users page's reads and the counters behind them (issue #15571).
// Each handler is the REGISTERED one; the counters are moved by the real
// mutations and then compared with a recount from the source rows.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import * as adminUsers from "../adminUsers";
import { createReportRow } from "../bugReports";
import { sweepAbandonedLimitedEvents } from "../crons";
import {
    cancelLimitedEvent,
    createLimitedEvent,
    joinLimitedEvent,
    leaveLimitedEvent,
} from "../limitedEvents";
import { DAY_MS, HOUR_MS, presentHours } from "../lib/userActivity";
import { recountUsers } from "../userActivityBackfill";
import { create as createDeck, remove as removeDeck } from "../userDecks";
import {
    makeInMemoryDb,
    type InMemoryDb,
    type InMemoryRow,
} from "./fixtures/inMemoryDb.fixture";

const T0 = Date.UTC(2027, 0, 20, 12, 10);

type Registered = {
    _handler: (ctx: MutationCtx, args: unknown) => Promise<unknown>;
};
const run = async <R>(
    fn: unknown,
    db: InMemoryDb,
    who: string | null,
    args: Record<string, unknown> = {}
): Promise<R> => (await (fn as Registered)._handler(as(db, who), args)) as R;

function as(db: InMemoryDb, who: string | null): MutationCtx {
    return {
        ...db.ctx,
        auth: {
            getUserIdentity: async () =>
                who === null ? null : { subject: `${who}|session` },
        },
        scheduler: { runAfter: async () => null },
    } as unknown as MutationCtx;
}

const USERS: InMemoryRow[] = [
    { _id: "ada", _creationTime: 1, nickname: "Ada", isAdmin: true },
    {
        _id: "bo",
        _creationTime: 2,
        nickname: "Bo",
        email: "bo@example.com",
        isTester: true,
    },
    { _id: "cy", _creationTime: 3, nickname: "Cy" },
];

const activityOf = (db: InMemoryDb, userId: string) =>
    (db.tables.userActivity ?? []).find((r) => r.userId === userId);

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
});
afterEach(() => {
    vi.useRealTimers();
});

describe("who may read it", () => {
    const queries = Object.entries(adminUsers).filter(
        ([name]) => name !== "markSeen"
    );

    it("covers every query of the module", () => {
        expect(queries.length).toBeGreaterThan(5);
    });

    it.each(queries)("%s refuses a tester and a visitor", async (_name, fn) => {
        const db = makeInMemoryDb({ users: USERS });
        const args = {
            userId: "bo",
            paginationOpts: { numItems: 10, cursor: null },
        };
        await expect(run(fn, db, "bo", args)).rejects.toThrow("admin only");
        await expect(run(fn, db, null, args)).rejects.toThrow("admin only");
    });
});

describe("listUsers", () => {
    it("lists an account with no activity at zero, and reads nothing heavy", async () => {
        const db = makeInMemoryDb({
            users: USERS,
            userActivity: [
                {
                    _id: "a1",
                    userId: "bo",
                    lastSeenAt: 5,
                    decks: 2,
                    limitedDecks: 1,
                    limitedPlayed: 3,
                    limitedCreated: 1,
                    reports: 4,
                    human: { win: 2, loss: 1, draw: 1 },
                    bot: { win: 5, loss: 0, draw: 0 },
                    solo: 6,
                    matchDays: [],
                },
            ],
        });
        const { users } = await run<{ users: Record<string, unknown>[] }>(
            adminUsers.listUsers,
            db,
            "ada"
        );
        expect(users.map((u) => [u.nickname, u.role, u.matches])).toEqual([
            ["Ada", "admin", 0],
            ["Bo", "tester", 15],
            ["Cy", "player", 0],
        ]);
        expect(users[2]).toMatchObject({
            email: null,
            lastSeenAt: null,
            lastMatchAt: null,
        });
        expect(new Set(db.reads.map((r) => r.table))).toEqual(
            new Set(["users", "userActivity", "matchRecords"])
        );
    });
});

describe("markSeen", () => {
    const seen = (db: InMemoryDb, device = "desktop") =>
        run(adminUsers.markSeen, db, "bo", { device });

    it("writes once inside the throttle window, and again after it", async () => {
        const db = makeInMemoryDb({ users: USERS });
        await seen(db);
        const first = db.writes.length;
        vi.setSystemTime(T0 + 5 * 60_000);
        await seen(db);
        expect(db.writes).toHaveLength(first);
        expect(activityOf(db, "bo")?.lastSeenAt).toBe(T0);
        vi.setSystemTime(T0 + 16 * 60_000);
        await seen(db);
        expect(activityOf(db, "bo")?.lastSeenAt).toBe(T0 + 16 * 60_000);
    });

    it("takes a report that comes in a moment early", async () => {
        const db = makeInMemoryDb({ users: USERS });
        await seen(db);
        const early = T0 + 15 * 60_000 - 500;
        vi.setSystemTime(early);
        await seen(db);
        expect(activityOf(db, "bo")?.lastSeenAt).toBe(early);
    });

    it("keeps every hour and device of the day, and a row per day", async () => {
        const db = makeInMemoryDb({ users: USERS });
        await seen(db);
        vi.setSystemTime(T0 + 3 * HOUR_MS);
        await seen(db, "phone");
        vi.setSystemTime(T0 + DAY_MS);
        await seen(db);
        const days = db.tables.userDays as unknown as {
            day: number;
            hours: number;
            phone: boolean;
            desktop: boolean;
        }[];
        expect(days).toHaveLength(2);
        expect(presentHours(days[0]!)).toEqual([
            Date.UTC(2027, 0, 20, 12),
            Date.UTC(2027, 0, 20, 15),
        ]);
        expect(days[0]).toMatchObject({ phone: true, desktop: true });
        expect(days[1]).toMatchObject({ phone: false, desktop: true });
    });

    it("is silent for a visitor", async () => {
        const db = makeInMemoryDb({ users: USERS });
        await run(adminUsers.markSeen, db, null, { device: "phone" });
        expect(db.writes).toEqual([]);
    });
});

/** The counters the mutations kept, and what a recount from the source rows
 *  says. */
async function keptAndRecounted(db: InMemoryDb) {
    const counters = () =>
        ["ada", "bo", "cy"].map((id) => {
            const a = activityOf(db, id);
            return [
                id,
                a?.decks ?? 0,
                a?.limitedPlayed ?? 0,
                a?.limitedCreated ?? 0,
                a?.reports ?? 0,
            ];
        });
    const kept = counters();
    await run(recountUsers, db, null);
    return { kept, recounted: counters() };
}

describe("counters equal a recount", () => {
    it("after decks come and go", async () => {
        const db = makeInMemoryDb({ users: USERS });
        const deck = { name: "Burn", format: "legacy", colors: [], cards: [] };
        const id = await run<string>(createDeck, db, "bo", deck);
        await run(createDeck, db, "bo", deck);
        await run(createDeck, db, "cy", deck);
        await run(removeDeck, db, "bo", { id });
        const { kept, recounted } = await keptAndRecounted(db);
        expect(kept).toEqual([
            ["ada", 0, 0, 0, 0],
            ["bo", 1, 0, 0, 0],
            ["cy", 1, 0, 0, 0],
        ]);
        expect(recounted).toEqual(kept);
    });

    it("a Limited deck counts apart from the constructed ones", async () => {
        const deck = { userId: "bo", name: "Pool", colors: [], cards: [] };
        const db = makeInMemoryDb({
            users: USERS,
            userDecks: [
                { ...deck, _id: "pool", format: "limited" },
                { ...deck, _id: "burn", format: "legacy" },
            ],
        });
        await run(recountUsers, db, null);
        expect(activityOf(db, "bo")).toMatchObject({
            decks: 1,
            limitedDecks: 1,
        });
        await run(removeDeck, db, "bo", { id: "pool" });
        expect(activityOf(db, "bo")).toMatchObject({
            decks: 1,
            limitedDecks: 0,
        });
    });

    it("after events are created, joined, left, cancelled and swept", async () => {
        const db = makeInMemoryDb({ users: USERS });
        const event = () =>
            run<Id<"limitedEvents">>(createLimitedEvent, db, "bo", {
                type: "sealed",
                seatCount: 3,
                packSource: "lea",
            });
        const kept1 = await event();
        const cancelled = await event();
        const swept = await event();
        for (const eventId of [kept1, cancelled, swept])
            await run(joinLimitedEvent, db, "cy", { eventId });
        await run(joinLimitedEvent, db, "ada", { eventId: kept1 });
        await run(leaveLimitedEvent, db, "ada", { eventId: kept1 });
        await run(cancelLimitedEvent, db, "bo", { eventId: cancelled });
        db.tables.limitedEvents.find((e) => e._id === swept)!.updatedAt =
            T0 - 8 * DAY_MS;
        // The fixture's index narrowing is by equality only, as here.
        await run(sweepAbandonedLimitedEvents, db, null);

        const { kept, recounted } = await keptAndRecounted(db);
        expect(kept).toEqual([
            ["ada", 0, 0, 0, 0],
            ["bo", 0, 1, 1, 0],
            ["cy", 0, 1, 0, 0],
        ]);
        expect(recounted).toEqual(kept);
    });

    it("after a report, which also names its Match when the sender sat there", async () => {
        const db = makeInMemoryDb({
            users: USERS,
            games: [
                {
                    _id: "g1",
                    matchId: "m1",
                    players: [{ id: "bo-p1" }, { id: "bo-p2" }],
                },
            ],
        });
        const report = {
            name: "x",
            email: "x@example.com",
            description: "Stuck",
            gameId: "g1",
        };
        await run(createReportRow, db, "bo", report);
        await run(createReportRow, db, "cy", report);
        expect(db.tables.bugReports.map((r) => [r.userId, r.matchId])).toEqual([
            ["bo", "m1"],
            ["cy", undefined],
        ]);
        const { kept, recounted } = await keptAndRecounted(db);
        expect(kept[1]).toEqual(["bo", 0, 0, 0, 1]);
        expect(recounted).toEqual(kept);
    });

    it("a removal before the backfill creates no row", async () => {
        const db = makeInMemoryDb({
            users: USERS,
            userDecks: [{ _id: "d1", userId: "bo", format: "legacy" }],
        });
        await run(removeDeck, db, "bo", { id: "d1" });
        expect(db.tables.userActivity ?? []).toEqual([]);
    });
});

describe("the backfill", () => {
    it("seeds last seen from the newest session and never moves a real one back", async () => {
        const db = makeInMemoryDb({
            users: USERS,
            authSessions: [{ _id: "s1", userId: "bo", _creationTime: 77 }],
        });
        await run(recountUsers, db, null);
        expect(activityOf(db, "bo")?.lastSeenAt).toBe(77);
        await run(adminUsers.markSeen, db, "bo", { device: "phone" });
        await run(recountUsers, db, null);
        expect(activityOf(db, "bo")?.lastSeenAt).toBe(T0);
        expect(db.tables.userActivity).toHaveLength(3);
    });
});

describe("the Decks tab", () => {
    const decks: InMemoryRow[] = [
        {
            _id: "d1",
            _creationTime: 5,
            userId: "bo",
            name: "Burn",
            format: "legacy",
            colors: ["R"],
            cards: [{ cardName: "Mountain" }],
        },
        {
            _id: "d2",
            _creationTime: 6,
            userId: "bo",
            name: "Draft deck",
            format: "limited",
            colors: [],
            cards: [],
        },
    ];

    it("lists constructed decks only, with the last Match each played", async () => {
        const db = makeInMemoryDb({
            users: USERS,
            userDecks: decks,
            matchRecords: [
                { _id: "r1", userId: "bo", deckId: "d1", finishedAt: 42 },
                { _id: "r2", userId: "cy", deckId: "d1", finishedAt: 99 },
            ],
        });
        expect(
            await run(adminUsers.listUserDecks, db, "ada", { userId: "bo" })
        ).toEqual([
            {
                _id: "d1",
                name: "Burn",
                format: "legacy",
                colors: ["R"],
                cards: 1,
                sideboard: 0,
                createdAt: 5,
                lastPlayedAt: 42,
            },
        ]);
    });

    it("opens a deck only as its owner's, and never a Limited one", async () => {
        const db = makeInMemoryDb({ users: USERS, userDecks: decks });
        const open = (userId: string, deckId: string) =>
            run<{ name: string } | null>(adminUsers.getUserDeck, db, "ada", {
                userId,
                deckId,
            });
        expect((await open("bo", "d1"))?.name).toBe("Burn");
        expect(await open("cy", "d1")).toBeNull();
        expect(await open("bo", "d2")).toBeNull();
    });
});

describe("what the tabs read", () => {
    const paginationOpts = { numItems: 10, cursor: null };
    const record = (over: InMemoryRow): InMemoryRow => ({
        userId: "bo",
        matchId: "m1",
        startedAt: T0 - HOUR_MS,
        finishedAt: T0,
        kind: "human",
        format: "legacy",
        bestOf: 3,
        result: "win",
        gamesWon: 2,
        gamesLost: 1,
        ending: "played",
        deckId: "d1",
        deckName: "Burn",
        ...over,
    });
    const page = async <R>(fn: unknown, db: InMemoryDb, args = {}) =>
        (
            await run<{ page: R[] }>(fn, db, "ada", {
                userId: "bo",
                paginationOpts,
                ...args,
            })
        ).page;

    it("Matches: one kind at a time, with the opponent's name of now", async () => {
        const db = makeInMemoryDb({
            users: USERS,
            matchRecords: [
                record({ _id: "r1", opponentId: "cy" }),
                record({ _id: "r2", kind: "bot", botName: "Karn" }),
                record({ _id: "r3", opponentId: "deleted" }),
                record({ _id: "r4", userId: "cy", opponentId: "bo" }),
            ],
        });
        const names = async (args = {}) =>
            (
                await page<{ _id: string; opponentName: string | null }>(
                    adminUsers.listUserMatches,
                    db,
                    args
                )
            )
                .map((m) => [m._id, m.opponentName])
                .sort();
        expect(await names()).toEqual([
            ["r1", "Cy"],
            ["r2", "Karn"],
            ["r3", null],
        ]);
        expect(await names({ kind: "bot" })).toEqual([["r2", "Karn"]]);
    });

    it("Overview: the User's own presence and preferences", async () => {
        const db = makeInMemoryDb({
            users: USERS,
            matchRecords: [
                record({ _id: "r1" }),
                record({ _id: "r2", userId: "cy" }),
            ],
            userDays: [
                {
                    _id: "x1",
                    userId: "bo",
                    day: 9,
                    hours: 1,
                    phone: true,
                    desktop: false,
                },
                {
                    _id: "x2",
                    userId: "cy",
                    day: 9,
                    hours: 2,
                    phone: true,
                    desktop: false,
                },
            ],
        });
        const habits = await run(adminUsers.getUserHabits, db, "ada", {
            userId: "bo",
        });
        expect(habits).toMatchObject({
            days: [{ day: 9, hours: 1, phone: true, desktop: false }],
            summary: { matches: 1, decks: [{ key: "Burn", matches: 1 }] },
        });
    });

    it("Limited: the record as it stands, a place only once it is over", async () => {
        const event = (_id: string, status: string) => ({
            _id,
            type: "draft",
            packSlots: ["inv"],
            createdBy: "cy",
            createdAt: T0,
            seatCount: 2,
            status,
            seats: [
                { seatIndex: 0, userId: "cy" },
                { seatIndex: 1, userId: "bo" },
            ],
            rounds: [
                {
                    roundNumber: 1,
                    startedAt: T0,
                    pairings: [
                        {
                            seatA: 0,
                            seatB: 1,
                            result: { winsA: 2, winsB: 1, source: "played" },
                        },
                    ],
                },
            ],
        });
        const db = makeInMemoryDb({
            users: USERS,
            limitedEvents: [event("e1", "playing"), event("e2", "finished")],
            limitedEventMembers: [
                { _id: "x3", userId: "bo", eventId: "e1" },
                { _id: "x4", userId: "bo", eventId: "e2" },
            ],
        });
        const rows = await page<{ _id: string }>(adminUsers.listUserEvents, db);
        const common = {
            origin: "draft:inv",
            created: false,
            humans: 2,
            record: { win: 0, loss: 1, draw: 0 },
        };
        expect(rows.find((r) => r._id === "e1")).toMatchObject({
            ...common,
            place: null,
        });
        expect(rows.find((r) => r._id === "e2")).toMatchObject({
            ...common,
            place: 2,
        });
    });

    it("Reports: each leads to its sender's record of the Match", async () => {
        const db = makeInMemoryDb({
            users: USERS,
            matchRecords: [
                record({ _id: "theirs", userId: "cy" }),
                record({ _id: "own" }),
            ],
            bugReports: [
                {
                    _id: "b1",
                    userId: "bo",
                    description: "Froze\nmore",
                    matchId: "m1",
                },
                { _id: "b2", userId: "bo", description: "No match" },
            ],
        });
        const rows = await page<{
            _id: string;
            text: string;
            matchRecordId: string | null;
        }>(adminUsers.listUserReports, db);
        expect(
            rows.map((r) => [r._id, r.text, r.matchRecordId]).sort()
        ).toEqual([
            ["b1", "Froze", "own"],
            ["b2", "No match", null],
        ]);
    });
});
