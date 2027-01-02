// Recounts `userActivity` from the source rows (issue #15571): what existed
// before the counters did. Matches are not recovered, they were deleted a day
// after they ended. Run once per deployment after deploying; safe to repeat,
// every number is set, not added:
//
//     bunx convex run --prod userActivityBackfill:recountUsers '{}'
import { v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { loadActivity, patchActivity } from "./userActivityStore";

/** Users per step. A User's decks and reports are whole documents of several
 *  kilobytes each, so a step stays small and schedules the next. */
const USERS_PER_STEP = 3;

const self = makeFunctionReference<"mutation", { cursor?: string | null }>(
    "userActivityBackfill:recountUsers"
);

/** When the User last signed in, the nearest thing to a last visit that exists
 *  from before visits were recorded. */
async function newestSession(
    ctx: MutationCtx,
    userId: Id<"users">
): Promise<number | undefined> {
    const session = await ctx.db
        .query("authSessions")
        .withIndex("userId", (q) => q.eq("userId", userId))
        .order("desc")
        .first();
    return session?._creationTime;
}

async function recountUser(
    ctx: MutationCtx,
    userId: Id<"users">
): Promise<void> {
    const decks = await ctx.db
        .query("userDecks")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .collect();
    const seats = await ctx.db
        .query("limitedEventMembers")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .collect();
    const created = await ctx.db
        .query("limitedEvents")
        .withIndex("by_createdBy", (q) => q.eq("createdBy", userId))
        .collect();
    const reports = await ctx.db
        .query("bugReports")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .collect();
    const limitedDecks = decks.filter((d) => d.format === "limited").length;
    const lastSeenAt =
        (await loadActivity(ctx, userId))?.lastSeenAt ??
        (await newestSession(ctx, userId));
    await patchActivity(ctx, userId, () => ({
        decks: decks.length - limitedDecks,
        limitedDecks,
        limitedPlayed: new Set(seats.map((s) => s.eventId)).size,
        limitedCreated: created.length,
        reports: reports.length,
        lastSeenAt,
    }));
}

export const recountUsers = internalMutation({
    args: { cursor: v.optional(v.union(v.string(), v.null())) },
    returns: v.object({ recounted: v.number(), isDone: v.boolean() }),
    handler: async (ctx, args) => {
        const page = await ctx.db.query("users").paginate({
            numItems: USERS_PER_STEP,
            cursor: args.cursor ?? null,
        });
        for (const user of page.page) await recountUser(ctx, user._id);
        if (!page.isDone)
            await ctx.scheduler.runAfter(0, self, {
                cursor: page.continueCursor,
            });
        return { recounted: page.page.length, isDone: page.isDone };
    },
});
