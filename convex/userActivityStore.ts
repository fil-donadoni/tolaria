// The ONE module that writes `userActivity`, `userDays` and `matchRecords`
// (issue #15571), the rows behind the admin Users page. Every counter moves in
// the same mutation as what it counts, through `bumpActivity`; a finished
// Match is recorded by `recordFinishedMatch`, which all three finishing paths
// call (game over, forfeit and Match Clock, Tabletop concede).
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { toFormatId, resolveMatchFormat } from "./formatAdmission";
import type { GameState } from "./gre/state";
import { seatUserId } from "./lib/avatar";
import {
    addMatchDay,
    hourBit,
    SEEN_THROTTLE_MS,
    utcDay,
} from "./lib/userActivity";
import type {
    MatchEnding,
    MatchOpponentKind,
    MatchResult,
} from "./lib/userActivityTypes";
import { limitedOriginKey } from "./limited/limitedOriginKey";

export type ActivityCounts = Omit<
    Doc<"userActivity">,
    "_id" | "_creationTime" | "userId"
>;
/** The counters a mutation moves by one. */
export type ActivityCounter =
    | "decks"
    | "limitedDecks"
    | "limitedPlayed"
    | "limitedCreated"
    | "reports";

/** The client reports every `SEEN_THROTTLE_MS`; one that arrives a little
 *  early must not be skipped for a whole further turn. */
const SEEN_SLACK_MS = 60_000;

const NO_RESULTS = { win: 0, loss: 0, draw: 0 };

export const EMPTY_ACTIVITY: ActivityCounts = {
    decks: 0,
    limitedDecks: 0,
    limitedPlayed: 0,
    limitedCreated: 0,
    reports: 0,
    human: NO_RESULTS,
    bot: NO_RESULTS,
    solo: 0,
    matchDays: [],
};

export async function loadActivity(
    ctx: QueryCtx,
    userId: Id<"users">
): Promise<Doc<"userActivity"> | null> {
    return await ctx.db
        .query("userActivity")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .unique();
}

/** Writes `change(current)` onto the User's row, creating it at zero. */
export async function patchActivity(
    ctx: MutationCtx,
    userId: Id<"users">,
    change: (current: ActivityCounts) => Partial<ActivityCounts>
): Promise<void> {
    const row = await loadActivity(ctx, userId);
    if (row) {
        await ctx.db.patch(row._id, change(row));
        return;
    }
    await ctx.db.insert("userActivity", {
        userId,
        ...EMPTY_ACTIVITY,
        ...change(EMPTY_ACTIVITY),
    });
}

/** Moves one counter. Never below zero, and a removal never creates a row:
 *  before the backfill, what is being removed may never have been counted. */
export async function bumpActivity(
    ctx: MutationCtx,
    userId: Id<"users">,
    counter: ActivityCounter,
    by: 1 | -1
): Promise<void> {
    if (by < 0 && !(await loadActivity(ctx, userId))) return;
    await patchActivity(ctx, userId, (current) => ({
        [counter]: Math.max(0, current[counter] + by),
    }));
}

/** The counter a deck of this Format belongs to. */
export function deckCounter(format: string): ActivityCounter {
    return format === "limited" ? "limitedDecks" : "decks";
}

/** The app is open and signed in. Writes only when it says something new: a
 *  new hour, a new device, or a last-seen older than the throttle. */
export async function recordSeen(
    ctx: MutationCtx,
    userId: Id<"users">,
    device: "phone" | "desktop",
    now: number
): Promise<void> {
    const activity = await loadActivity(ctx, userId);
    if (
        activity?.lastSeenAt === undefined ||
        now - activity.lastSeenAt >= SEEN_THROTTLE_MS - SEEN_SLACK_MS
    )
        await patchActivity(ctx, userId, () => ({ lastSeenAt: now }));

    const day = utcDay(now);
    const row = await ctx.db
        .query("userDays")
        .withIndex("by_user_and_day", (q) =>
            q.eq("userId", userId).eq("day", day)
        )
        .unique();
    if (!row) {
        await ctx.db.insert("userDays", {
            userId,
            day,
            hours: hourBit(now),
            phone: device === "phone",
            desktop: device === "desktop",
        });
        return;
    }
    const hours = row.hours | hourBit(now);
    if (hours !== row.hours || !row[device])
        await ctx.db.patch(row._id, { hours, [device]: true });
}

/** How a Game's outcome reads on the record. A Match Clock expiry is stored as
 *  a concession with `timedOut` (issue #2308), so it is asked first. */
export function gameOverEnding(
    gameOver: NonNullable<GameState["gameOver"]>
): MatchEnding {
    if (gameOver.timedOut) return "timeout";
    if (gameOver.reason === "bot-fault") return "fault";
    return gameOver.reason === "concede" ? "conceded" : "played";
}

function opponentKind(match: Doc<"matches">): MatchOpponentKind {
    if (match.vsAi) return "bot";
    return match.solo ? "solo" : "human";
}

function resultFor(
    match: Doc<"matches">,
    kind: MatchOpponentKind,
    seatId: string
): MatchResult {
    if (kind === "solo") return "none";
    if (match.winner === undefined) return "draw";
    return match.winner === seatId ? "win" : "loss";
}

async function limitedOriginOf(
    ctx: MutationCtx,
    match: Doc<"matches">
): Promise<string | undefined> {
    const eventId =
        match.limitedEventId &&
        ctx.db.normalizeId("limitedEvents", match.limitedEventId);
    const event = eventId ? await ctx.db.get(eventId) : null;
    return event ? limitedOriginKey(event) : undefined;
}

async function reportsOf(
    ctx: MutationCtx,
    matchId: Id<"matches">,
    userId: Id<"users">
): Promise<Id<"bugReports">[] | undefined> {
    // Nearly always empty: reports are rare and capped per hour.
    const reports = await ctx.db
        .query("bugReports")
        .withIndex("by_matchId", (q) => q.eq("matchId", matchId))
        .collect();
    const own = reports.filter((r) => r.userId === userId).map((r) => r._id);
    return own.length > 0 ? own : undefined;
}

/** The User's record of one Match, if it has finished. */
export async function findRecord(
    ctx: QueryCtx,
    matchId: Id<"matches">,
    userId: Id<"users">
): Promise<Doc<"matchRecords"> | null> {
    return await ctx.db
        .query("matchRecords")
        .withIndex("by_match_and_user", (q) =>
            q.eq("matchId", matchId).eq("userId", userId)
        )
        .unique();
}

export interface MatchEnd {
    ending: MatchEnding;
    lastTurn?: number;
    tabletop?: boolean;
    now: number;
}

/**
 * Records a Match that has just finished, once per User seated in it: one row
 * for a solo or vs-Bot Match (the User's own seat is the first), two for a
 * two-player one. `match` is the row WITH its finishing patch applied. A Match
 * that is not finished records nothing, and a second call for the same Match
 * and User writes nothing, so every finishing path may call it.
 */
export async function recordFinishedMatch(
    ctx: MutationCtx,
    match: Doc<"matches">,
    end: MatchEnd
): Promise<void> {
    if (match.status !== "finished") return;
    const kind = opponentKind(match);
    const seats = kind === "human" ? match.players : match.players.slice(0, 1);
    const limitedOrigin = await limitedOriginOf(ctx, match);
    for (const seat of seats) {
        const userId = ctx.db.normalizeId("users", seatUserId(seat.id));
        if (!userId || (await findRecord(ctx, match._id, userId))) continue;
        const other = match.players.find((p) => p.id !== seat.id);
        const result = resultFor(match, kind, seat.id);
        await ctx.db.insert("matchRecords", {
            userId,
            matchId: match._id,
            startedAt: match.createdAt,
            finishedAt: end.now,
            kind,
            opponentId:
                (kind === "human" &&
                    other &&
                    ctx.db.normalizeId("users", other.id)) ||
                undefined,
            botName: kind === "bot" ? other?.name : undefined,
            botDifficulty:
                kind === "bot"
                    ? (match.botDifficulty ?? match.lobbyBotDifficulty)
                    : undefined,
            format:
                resolveMatchFormat(
                    match.matchFormat,
                    match.players[0]?.deck.format
                ) ?? toFormatId(seat.deck.format),
            bestOf: match.bestOf,
            result,
            gamesWon: seat.score,
            gamesLost: other?.score ?? 0,
            ending: end.ending,
            lastTurn: end.lastTurn,
            tabletop: end.tabletop ? true : undefined,
            deckId: seat.deck.id,
            deckName: seat.deck.name,
            limitedEventId: match.limitedEventId,
            limitedOrigin,
            reportIds: await reportsOf(ctx, match._id, userId),
        });
        await patchActivity(ctx, userId, (current) => ({
            lastMatchAt: end.now,
            matchDays: addMatchDay(current.matchDays, end.now),
            ...(kind === "solo" || result === "none"
                ? { solo: current.solo + 1 }
                : {
                      [kind]: {
                          ...current[kind],
                          [result]: current[kind][result] + 1,
                      },
                  }),
        }));
    }
}

/** A report sent from a Game: counted, and written onto the Match's record when
 *  the Match is already over. Before that there is no record yet, and
 *  `recordFinishedMatch` finds the report by its `matchId`. */
export async function recordReportSent(
    ctx: MutationCtx,
    userId: Id<"users">,
    reportId: Id<"bugReports">,
    matchId: Id<"matches"> | undefined
): Promise<void> {
    await bumpActivity(ctx, userId, "reports", 1);
    if (!matchId) return;
    const record = await findRecord(ctx, matchId, userId);
    if (record)
        await ctx.db.patch(record._id, {
            reportIds: [...(record.reportIds ?? []), reportId],
        });
}

/** Everything this module holds about a User, and the User's name on the
 *  records of those who met them. For whatever deletes an account. Returns the
 *  rows deleted per table. */
export async function deleteUserActivity(
    ctx: MutationCtx,
    userId: Id<"users">
): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    const activity = await loadActivity(ctx, userId);
    if (activity) {
        await ctx.db.delete(activity._id);
        counts.userActivity = 1;
    }
    for (const day of await ctx.db
        .query("userDays")
        .withIndex("by_user_and_day", (q) => q.eq("userId", userId))
        .collect()) {
        await ctx.db.delete(day._id);
        counts.userDays = (counts.userDays ?? 0) + 1;
    }
    for (const record of await ctx.db
        .query("matchRecords")
        .withIndex("by_user_and_finishedAt", (q) => q.eq("userId", userId))
        .collect()) {
        // The opponent's own record of the Match keeps its result and loses
        // the reference.
        if (record.opponentId) {
            const twin = await findRecord(
                ctx,
                record.matchId,
                record.opponentId
            );
            if (twin) await ctx.db.patch(twin._id, { opponentId: undefined });
        }
        await ctx.db.delete(record._id);
        counts.matchRecords = (counts.matchRecords ?? 0) + 1;
    }
    return counts;
}
