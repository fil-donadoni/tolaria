// The last time the human's vs-AI driver LEFT a game (issue #10006).
//
// The server deadline (`botLiveness.checkDeadline`) fires when no client moved
// the Bot's owed window for a full deadline. Two causes look identical from the
// server: a driver that died on a live board (a Bot fault, filed P0), and a
// player who simply left the game page while the Bot was owed. The second is
// not a fault — the deadline's force advance is the whole remedy, and a
// GitHub issue for it is noise in the P0 band.
//
// The driver says which, when it can (`src/hooks/useBotDriverExitReport.ts`):
// the player navigated away or swapped games (the effect's cleanup), closed
// the tab (`pagehide`) or hid it (`visibilitychange` → hidden, where the
// browser throttles or freezes the page and a phone OS suspends it) — each
// reports the state version it last saw with the Bot owed. The deadline then
// reads this row: an exit recorded at the SAME seq it is enforcing means the
// player was not at that position, so the window is advanced without a
// system report. A page that dies with no event at all (a crash, a killed
// process) records nothing and stays a reported fault.
//
// The deadline's own silent advance carries the exit forward (issue #11331):
// it saves the next version with no client having acted, so a player who left
// version N is just as gone from N + 1. Without the carry, a closed tab whose
// opponent seat passes until it can act — the Bot owed again at N + 1, N + 2…
// — filed one P0 per chained window after the first silent one. The cost is
// the hook's known limit widened: a player who comes back to a version the
// server reached from the exit with no client acting, and finds the driver
// dead, gets the advance unreported (a lost report, never a lost move; the
// chain ends at the first advance that leaves the Bot not owed).
//
// The driver's own move from the version it left covers the next one too
// (`botMoved`). A page that goes away with the Bot's move under way reports
// the version it last RENDERED, while that move saves `seq + 1`, a version
// the page never reports: a suspended page (a phone's app switch) never
// receives it. A Bot owed again there is the same player gone, not a dead
// driver. The rule reads only "a version this page never reported", not who
// saved it: anything else saving `seq + 1` is the server's own advance (which
// carries and drops the flag) or a player who is back. One version only:
// every save is `seq + 1`, and any later version is one a live page would
// have rendered and reported itself. Same cost as the carry: a player back on
// `seq + 1` to a dead driver goes unreported. The player's OWN move is the
// same case (issue #13191): a page that goes away while the player is owed,
// with its request still in flight (a pass ending their turn), reports the
// version it renders with the same flag; the move saves `seq + 1` with the
// Bot owed, which the page never renders. The flag keeps its name.
//
// ONE row per game, patched in place; no consent-gated payload (the seq and a
// timestamp, both the server's own coordinates). Deleted with its game by
// `deleteGameCascade` (`matches.ts`). A plain module, read by `botLiveness`
// and the schema.

import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

/** The `botDriverExits` row's own fields. */
export const driverExitFields = {
    gameId: v.id("games"),
    /** The state version the driver last saw with the Bot owed. */
    seq: v.number(),
    at: v.number(),
    /** A move from the page on `seq` was under way when the player left —
     *  the driver's for the Bot (consulting or submitted) or the player's own
     *  request in flight (issue #13191): the version it saves is left too. */
    botMoved: v.optional(v.boolean()),
};

/** The stored exit for a game, if its driver ever reported one. */
export async function readDriverExit(
    ctx: Pick<QueryCtx, "db">,
    gameId: Id<"games">
): Promise<Doc<"botDriverExits"> | null> {
    return await ctx.db
        .query("botDriverExits")
        .withIndex("by_gameId", (q) => q.eq("gameId", gameId))
        .unique();
}

/** Whether the deadline at `seq` is a player who left that position rather
 *  than a driver that died on it: an exit recorded at exactly that version,
 *  or at the one before when the driver's move for the Bot was under way there
 *  (`botMoved`) — that move saved `seq`. Any other OLDER exit says
 *  nothing: the game moved after it, so a driver was back. Pure. */
export function playerLeftAtSeq(
    exit: Pick<Doc<"botDriverExits">, "seq" | "botMoved"> | null,
    seq: number
): boolean {
    if (exit === null) return false;
    if (exit.seq === seq) return true;
    return exit.botMoved === true && exit.seq + 1 === seq;
}

/** The server advanced a position the player LEFT to `seq` with no client
 *  acting: the player is gone from `seq` too. `at` keeps the driver's own
 *  exit instant; `botMoved` is dropped — no driver moved on `seq`. */
export async function carryDriverExitForward(
    ctx: Pick<MutationCtx, "db">,
    exit: Pick<Doc<"botDriverExits">, "_id">,
    seq: number
): Promise<void> {
    await ctx.db.patch(exit._id, { seq, botMoved: undefined });
}
