// The intake of designated players' decisions (ADR 0187 Decision 5, issue
// #11342): where an account stands, its answer to the notice, and the door
// each captured decision comes in through.
//
// WHO. `PLAYBOOK_DESIGNATED_ACCOUNTS` on the deployment names the accounts
// (user ids — configuration held by the owner, never a name in code). A
// designated account captures nothing until it has accepted the notice
// (`playbookNotices`); declining is for good. `playbookCaptureStanding` is the
// one gate, read by the status query the board subscribes to and re-checked
// by the intake mutation: a client that skips the notice is refused here.
//
// WHAT. One record per human-seat decision of the caller's OWN vs-Bot game,
// lowered in the browser (the position, every legal move, the one made) and
// re-validated here. The record is inserted into the outbox and drained to
// the Verdict Store under a prefix of its own (`playbookCaptureDrain.ts`);
// it never enters the Verdict corpus.
//
// CONVEX I/O (ADR 0188). `status`: for an undesignated account zero document
// reads (the auth token and the env); for a designated one a point lookup of
// one small `playbookNotices` row. `submitDecision`: the user's notice row,
// the `games` row, one point lookup on the outbox, one insert (a few KB), per
// human decision of a designated account only — no client query reads the
// outbox, so the insert re-runs nothing.

import { makeFunctionReference } from "convex/server";
import { v } from "convex/values";
import {
    internalMutation,
    internalQuery,
    mutation,
    query,
    type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { auth, getCurrentUserId } from "./auth";
import {
    collectUnresolvedCardNames,
    scenarioSpecValidator,
} from "./debugScenarioSpec";
import { tryGetPlaceableCardByName } from "./cards";
import { findTokenSpec } from "./cards/tokenCatalogue";
import { seatBelongsToUser } from "./gameLifecycle";
import { isBotSeat } from "./matches";
import { verdictAuthorOf } from "./verdictStore";
import { verdictDeploymentOf } from "./verdictsOutbox";
import {
    PLAYBOOK_DESIGNATED_ACCOUNTS_ENV,
    designatedDecisionOf,
    parseDesignatedAccounts,
    playbookCaptureStanding,
    type PlaybookCaptureStanding,
    type PlaybookNoticeAnswer,
} from "./gre/ai/playbook/designated";
import type { PlaybookSide } from "./gre/ai/playbook/split";

/** The drain, by name: `playbookCaptureDrain.ts` is a `"use node"` module. */
const DRAIN = makeFunctionReference<"action", Record<string, never>, unknown>(
    "playbookCaptureDrain:drain"
);

/** The deployment's designated accounts. A malformed variable designates
 *  nobody, loudly. */
function designatedAccounts(): ReadonlySet<string> {
    try {
        return parseDesignatedAccounts(
            process.env[PLAYBOOK_DESIGNATED_ACCOUNTS_ENV]
        );
    } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        return new Set();
    }
}

async function noticeAnswer(
    ctx: QueryCtx,
    userId: Id<"users">
): Promise<PlaybookNoticeAnswer | null> {
    const row = await ctx.db
        .query("playbookNotices")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .unique();
    return row?.answer ?? null;
}

async function standingOf(
    ctx: QueryCtx,
    userId: Id<"users">
): Promise<PlaybookCaptureStanding> {
    const designated = designatedAccounts();
    // Undesignated: decided without reading a document.
    if (!designated.has(userId)) return "not-designated";
    return playbookCaptureStanding(
        userId,
        designated,
        await noticeAnswer(ctx, userId)
    );
}

const standingValidator = v.union(
    v.literal("not-designated"),
    v.literal("notice-owed"),
    v.literal("declined"),
    v.literal("capturing")
);

/** Where the caller stands: what the board reads to show the notice and to
 *  start the capture. */
export const status = query({
    args: {},
    returns: standingValidator,
    handler: async (ctx) => {
        const userId = await auth.getUserId(ctx);
        if (!userId) return "not-designated" as const;
        return await standingOf(ctx, userId);
    },
});

/** The caller's answer to the notice — once: a second answer changes
 *  nothing, so a decline can never be turned back into capture by a replay. */
export const answerNotice = mutation({
    args: { answer: v.union(v.literal("accepted"), v.literal("declined")) },
    returns: standingValidator,
    handler: async (ctx, args) => {
        const userId = await getCurrentUserId(ctx);
        const standing = await standingOf(ctx, userId);
        if (standing !== "notice-owed") return standing;
        await ctx.db.insert("playbookNotices", {
            userId,
            answer: args.answer,
            answeredAt: Date.now(),
        });
        return args.answer === "accepted" ? "capturing" : "declined";
    },
});

/**
 * One human-seat decision of the caller's vs-Bot game, as an outbox row.
 * The seat is named `seatId`, never `playerId`: the capture's own mutation
 * tap records only calls naming a `playerId`, so this call is never mistaken
 * for one of the player's moves.
 */
export const submitDecision = mutation({
    args: {
        gameId: v.id("games"),
        seatId: v.string(),
        seq: v.number(),
        spec: scenarioSpecValidator,
        candidates: v.array(
            v.object({ key: v.string(), description: v.string() })
        ),
        playedIndex: v.number(),
    },
    returns: v.object({
        decisionId: v.string(),
        side: v.union(v.literal("playbook"), v.literal("exam")),
        outcome: v.union(v.literal("queued"), v.literal("duplicate")),
    }),
    handler: async (ctx, args) => {
        const userId = await getCurrentUserId(ctx);
        if ((await standingOf(ctx, userId)) !== "capturing") {
            throw new Error("this account is not a Playbook source");
        }
        const game = await ctx.db.get(args.gameId);
        if (
            !game ||
            game.vsAi !== true ||
            !seatBelongsToUser(args.seatId, userId) ||
            isBotSeat(args.seatId) ||
            !game.players.some((p) => p.id === args.seatId)
        ) {
            throw new Error("not the human seat of your vs-Bot game");
        }
        // A name the engine does not have would be stored as a position that
        // never rebuilds — refused at the door, as `verdicts.submit` does.
        const unresolved = collectUnresolvedCardNames(
            args.spec,
            (name) => tryGetPlaceableCardByName(name) !== null,
            (name) => findTokenSpec(name) !== undefined
        );
        if (unresolved.length > 0) {
            throw new Error(
                `unknown card name(s) in the position: ${unresolved.join(", ")}`
            );
        }
        const here = verdictDeploymentOf(process.env.CONVEX_CLOUD_URL);
        const built = designatedDecisionOf(
            {
                spec: args.spec,
                candidates: args.candidates,
                playedIndex: args.playedIndex,
                gameId: args.gameId,
                seq: args.seq,
            },
            verdictAuthorOf(here.name, userId),
            Date.now()
        );
        if ("refused" in built) throw new Error(built.refused);
        const { decision } = built;
        const side: PlaybookSide = decision.side;
        const known = await ctx.db
            .query("playbookDesignatedOutbox")
            .withIndex("by_decision", (q) => q.eq("decisionId", decision.id))
            .unique();
        if (known) {
            return {
                decisionId: decision.id,
                side,
                outcome: "duplicate" as const,
            };
        }
        await ctx.db.insert("playbookDesignatedOutbox", {
            decisionId: decision.id,
            record: decision,
        });
        await ctx.scheduler.runAfter(0, DRAIN, {});
        return { decisionId: decision.id, side, outcome: "queued" as const };
    },
});

/** How many rows one drain call reads. */
export const DRAIN_PAGE = 25;

/** The oldest rows still waiting for the store. */
export const pendingPage = internalQuery({
    args: {},
    returns: v.array(v.object({ decisionId: v.string(), record: v.any() })),
    handler: async (ctx) => {
        const rows = await ctx.db
            .query("playbookDesignatedOutbox")
            .take(DRAIN_PAGE);
        return rows.map((r) => ({
            decisionId: r.decisionId,
            record: r.record,
        }));
    },
});

/** Forget the rows the store confirmed holding. */
export const forgetStored = internalMutation({
    args: { decisionIds: v.array(v.string()) },
    returns: v.number(),
    handler: async (ctx, args) => {
        let forgotten = 0;
        for (const decisionId of args.decisionIds) {
            const row = await ctx.db
                .query("playbookDesignatedOutbox")
                .withIndex("by_decision", (q) => q.eq("decisionId", decisionId))
                .unique();
            if (row) {
                await ctx.db.delete(row._id);
                forgotten++;
            }
        }
        return forgotten;
    },
});
