// The admin Users page's reads (issue #15571), and the one write every signed-
// in client makes for it (`markSeen`). Every query runs `assertIsAdmin` FIRST
// (ADR 0033): they return emails, and the route gate is cosmetic.
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { assertIsAdmin, auth } from "./auth";
import { deriveGithubState } from "./bugReportIssueState";
import {
    PREFERENCE_MATCHES,
    PRESENCE_DAYS,
    summarizeMatches,
} from "./lib/userActivity";
import { matchOpponentKindValidator } from "./lib/userActivityTypes";
import { isEventConcluded } from "./limited/eventStatus";
import { limitedOriginKey } from "./limited/limitedOrigin";
import { computeStandings } from "./limited/standings";
import {
    EMPTY_ACTIVITY,
    findRecord,
    loadActivity,
    recordSeen,
} from "./userActivityStore";

/** The signed-in app is open (`presence-effect.tsx`, every few minutes). Reads
 *  two small rows; `recordSeen` writes only when it says something new. */
export const markSeen = mutation({
    args: { device: v.union(v.literal("phone"), v.literal("desktop")) },
    returns: v.null(),
    handler: async (ctx, args) => {
        // A session ending under the timer is no error.
        const userId = await auth.getUserId(ctx);
        if (!userId) return null;
        await recordSeen(ctx, userId, args.device, Date.now());
        return null;
    },
});

/** An admin is listed as an admin only, though every admin is a tester. */
function roleOf(user: Doc<"users">): "admin" | "tester" | "player" {
    if (user.isAdmin === true) return "admin";
    return user.isTester === true ? "tester" : "player";
}

function userRow(user: Doc<"users">, activity: Doc<"userActivity"> | null) {
    const a = activity ?? EMPTY_ACTIVITY;
    const played = (t: { win: number; loss: number; draw: number }) =>
        t.win + t.loss + t.draw;
    return {
        _id: user._id,
        nickname: user.nickname,
        email: user.email ?? null,
        avatar: user.avatar ?? null,
        role: roleOf(user),
        joinedAt: user._creationTime,
        lastSeenAt: a.lastSeenAt ?? null,
        lastMatchAt: a.lastMatchAt ?? null,
        matches: played(a.human) + played(a.bot) + a.solo,
        matchDays: a.matchDays,
        limitedPlayed: a.limitedPlayed,
        limitedCreated: a.limitedCreated,
        decks: a.decks,
        limitedDecks: a.limitedDecks,
        reports: a.reports,
        human: a.human,
        bot: a.bot,
        solo: a.solo,
    };
}

/** When counting Matches began: the oldest record, `null` before the first. */
async function countingSince(ctx: QueryCtx): Promise<number | null> {
    const oldest = await ctx.db.query("matchRecords").first();
    return oldest?.finishedAt ?? null;
}

/** Every account with its activity. Two full scans of small rows, which is
 *  what a few dozen accounts want and the page shows all of them; no deck,
 *  event, Game or report is read. */
export const listUsers = query({
    args: {},
    handler: async (ctx) => {
        await assertIsAdmin(ctx);
        const users = await ctx.db.query("users").collect();
        const activity = new Map(
            (await ctx.db.query("userActivity").collect()).map((a) => [
                a.userId,
                a,
            ])
        );
        return {
            users: users.map((u) => userRow(u, activity.get(u._id) ?? null)),
            countingSince: await countingSince(ctx),
        };
    },
});

export const getUser = query({
    args: { userId: v.string() },
    handler: async (ctx, args) => {
        await assertIsAdmin(ctx);
        // The id comes from the URL.
        const userId = ctx.db.normalizeId("users", args.userId);
        const user = userId ? await ctx.db.get(userId) : null;
        if (!user) return null;
        return {
            ...userRow(user, await loadActivity(ctx, user._id)),
            countingSince: await countingSince(ctx),
        };
    },
});

/** When the User is here and what they play: their newest presence rows, and a
 *  summary of their latest Matches. The page drops the rows older than its
 *  window (`presenceWindow`): a query that read the clock would never cache. */
export const getUserHabits = query({
    args: { userId: v.id("users") },
    handler: async (ctx, args) => {
        await assertIsAdmin(ctx);
        const days = await ctx.db
            .query("userDays")
            .withIndex("by_user_and_day", (q) => q.eq("userId", args.userId))
            .order("desc")
            .take(PRESENCE_DAYS);
        const matches = await ctx.db
            .query("matchRecords")
            .withIndex("by_user_and_finishedAt", (q) =>
                q.eq("userId", args.userId)
            )
            .order("desc")
            .take(PREFERENCE_MATCHES);
        return {
            days: days.map(({ day, hours, phone, desktop }) => ({
                day,
                hours,
                phone,
                desktop,
            })),
            summary: summarizeMatches(matches),
        };
    },
});

/** Opponents' current nicknames, each User read once. */
async function withOpponents(
    ctx: QueryCtx,
    records: readonly Doc<"matchRecords">[]
) {
    const names = new Map<Id<"users">, string | null>();
    for (const { opponentId } of records) {
        if (opponentId && !names.has(opponentId))
            names.set(
                opponentId,
                (await ctx.db.get(opponentId))?.nickname ?? null
            );
    }
    return records.map((r) => ({
        _id: r._id,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
        kind: r.kind,
        opponentId: r.opponentId ?? null,
        opponentName:
            r.kind === "bot"
                ? (r.botName ?? null)
                : r.opponentId
                  ? (names.get(r.opponentId) ?? null)
                  : null,
        botDifficulty: r.botDifficulty ?? null,
        format: r.format,
        bestOf: r.bestOf,
        result: r.result,
        gamesWon: r.gamesWon,
        gamesLost: r.gamesLost,
        ending: r.ending,
        lastTurn: r.lastTurn ?? null,
        tabletop: r.tabletop === true,
        deckName: r.deckName,
        limitedOrigin: r.limitedOrigin ?? null,
        reportIds: r.reportIds ?? [],
    }));
}

export const listUserMatches = query({
    args: {
        userId: v.id("users"),
        kind: v.optional(matchOpponentKindValidator),
        paginationOpts: paginationOptsValidator,
    },
    handler: async (ctx, args) => {
        await assertIsAdmin(ctx);
        const { userId, kind } = args;
        const records = kind
            ? ctx.db
                  .query("matchRecords")
                  .withIndex("by_user_and_kind_and_finishedAt", (q) =>
                      q.eq("userId", userId).eq("kind", kind)
                  )
            : ctx.db
                  .query("matchRecords")
                  .withIndex("by_user_and_finishedAt", (q) =>
                      q.eq("userId", userId)
                  );
        const page = await records.order("desc").paginate(args.paginationOpts);
        return { ...page, page: await withOpponents(ctx, page.page) };
    },
});

/** One Match, as a link from a report opens it. */
export const getUserMatch = query({
    args: { userId: v.id("users"), recordId: v.string() },
    handler: async (ctx, args) => {
        await assertIsAdmin(ctx);
        const id = ctx.db.normalizeId("matchRecords", args.recordId);
        const record = id ? await ctx.db.get(id) : null;
        if (!record || record.userId !== args.userId) return null;
        return (await withOpponents(ctx, [record]))[0]!;
    },
});

/** The constructed decks the User has now, newest first. Read live, and whole:
 *  only when the tab is opened. */
export const listUserDecks = query({
    args: { userId: v.id("users") },
    handler: async (ctx, args) => {
        await assertIsAdmin(ctx);
        const decks = await ctx.db
            .query("userDecks")
            .withIndex("by_user", (q) => q.eq("userId", args.userId))
            .order("desc")
            .collect();
        return await Promise.all(
            decks
                .filter((deck) => deck.format !== "limited")
                .map(async (deck) => {
                    const last = await ctx.db
                        .query("matchRecords")
                        .withIndex("by_user_and_deckId_and_finishedAt", (q) =>
                            q.eq("userId", args.userId).eq("deckId", deck._id)
                        )
                        .order("desc")
                        .first();
                    return {
                        _id: deck._id,
                        name: deck.name,
                        format: deck.format,
                        colors: deck.colors,
                        cards: deck.cards.length,
                        sideboard: deck.sideboard?.length ?? 0,
                        createdAt: deck._creationTime,
                        lastPlayedAt: last?.finishedAt ?? null,
                    };
                })
        );
    },
});

export const getUserDeck = query({
    args: { userId: v.id("users"), deckId: v.string() },
    handler: async (ctx, args) => {
        await assertIsAdmin(ctx);
        const id = ctx.db.normalizeId("userDecks", args.deckId);
        const deck = id ? await ctx.db.get(id) : null;
        if (!deck || deck.userId !== args.userId || deck.format === "limited")
            return null;
        return {
            _id: deck._id,
            name: deck.name,
            format: deck.format,
            cards: deck.cards,
            sideboard: deck.sideboard ?? [],
        };
    },
});

function eventRow(event: Doc<"limitedEvents">, userId: Id<"users">) {
    const seat = event.seats.find((s) => s.userId === userId);
    const humans = event.seats.filter((s) => s.userId !== undefined).length;
    const standings = event.rounds?.length
        ? computeStandings(event.seats, event.rounds)
        : [];
    const place = standings.findIndex((r) => r.seatIndex === seat?.seatIndex);
    const row = standings[place];
    return {
        _id: event._id,
        startedAt: event.createdAt,
        origin: limitedOriginKey(event),
        created: event.createdBy === userId,
        seats: event.seatCount,
        humans,
        status: event.status,
        record: row
            ? {
                  win: row.matchWins,
                  loss: row.matchLosses,
                  draw: row.matchDraws,
              }
            : null,
        // A place is final only once the event is.
        place: row && isEventConcluded(event.status) ? place + 1 : null,
    };
}

/** The Limited Events the User holds a Seat in, newest first. */
export const listUserEvents = query({
    args: {
        userId: v.id("users"),
        paginationOpts: paginationOptsValidator,
    },
    handler: async (ctx, args) => {
        await assertIsAdmin(ctx);
        const page = await ctx.db
            .query("limitedEventMembers")
            .withIndex("by_user", (q) => q.eq("userId", args.userId))
            .order("desc")
            .paginate(args.paginationOpts);
        const events = await Promise.all(
            page.page.map((row) => ctx.db.get(row.eventId))
        );
        return {
            ...page,
            page: events
                .filter((event) => event !== null)
                .map((event) => eventRow(event, args.userId)),
        };
    },
});

/** The reports the User sent, newest first. A report row carries its board
 *  snapshot, so the page asks for few at a time and none of it travels. */
export const listUserReports = query({
    args: {
        userId: v.id("users"),
        paginationOpts: paginationOptsValidator,
    },
    handler: async (ctx, args) => {
        await assertIsAdmin(ctx);
        const page = await ctx.db
            .query("bugReports")
            .withIndex("by_userId", (q) => q.eq("userId", args.userId))
            .order("desc")
            .paginate(args.paginationOpts);
        return {
            ...page,
            page: await Promise.all(
                page.page.map(async (row) => ({
                    _id: row._id,
                    filedAt: row._creationTime,
                    text: row.description.split("\n")[0]!.slice(0, 200),
                    githubState: deriveGithubState(row),
                    issueNumber: row.issueNumber ?? null,
                    hasSnapshot: row.state !== undefined,
                    hasAttachment: row.attachmentId !== undefined,
                    matchRecordId: row.matchId
                        ? ((await findRecord(ctx, row.matchId, args.userId))
                              ?._id ?? null)
                        : null,
                }))
            ),
        };
    },
});
