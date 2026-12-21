// The Playbook question, on the server (ADR 0187 Decision 3, issue #11341).
//
// At a real Bot decision the browser asks HERE, never the service: this
// action derives the account from `ctx.auth` (it is not callable signed out),
// holds the account to its question limit, asks the service with the key only
// the deployment holds, and returns only, per candidate, the support and the
// entries' identities. A slow, failed, unconfigured or rate-limited question
// is "absent": the Bot plays as today. The pure halves are
// `convex/playbookService.ts` (configuration, transport, what may reach the
// browser) and `convex/playbookLimit.ts` (the bucket).
//
// CONVEX I/O. Per real Bot decision in a vs-Bot game: one action call; with
// the service configured, one internal mutation reading ONE `playbookQuota`
// row by its index (~80 bytes) and, when the question is allowed, writing it
// back. Nothing subscribes to the table. A deployment with no service
// configured reads and writes nothing.

import { v } from "convex/values";
import { action, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { auth } from "./auth";
import {
    askPlaybookService,
    playbookServiceConfig,
    playbookServiceRequestOf,
    type PlaybookAskResult,
} from "./playbookService";
import { playbookLimitOf, takePlaybookQuestion } from "./playbookLimit";
import { PLAYBOOK_SOURCE_KINDS } from "./gre/ai/playbook/source";

const vNamedVector = v.array(v.array(v.union(v.string(), v.number())));

const vSupport = v.object({
    entryId: v.string(),
    source: v.object({
        id: v.string(),
        kind: v.union(...PLAYBOOK_SOURCE_KINDS.map((k) => v.literal(k))),
    }),
    distance: v.number(),
    moveDistance: v.number(),
});

/** The only shape that leaves this action: no entry's position, candidates or
 *  move can be in it (the curve is four numbers about the whole store; the
 *  Policy's reading, a score per asked candidate and three numbers, never a
 *  tree) — Convex refuses a return value with any other field. */
const vAskResult = v.union(
    v.object({
        answered: v.literal(true),
        answer: v.object({
            contract: v.number(),
            candidates: v.array(
                v.object({ index: v.number(), support: v.array(vSupport) })
            ),
            proposal: v.union(v.number(), v.null()),
            confidence: v.union(v.number(), v.null()),
            uncovered: v.union(v.array(v.string()), v.null()),
            curve: v.union(
                v.object({
                    k: v.number(),
                    intercept: v.number(),
                    slope: v.number(),
                    candidatesSlope: v.number(),
                }),
                v.null()
            ),
            policy: v.union(
                v.object({
                    scores: v.array(v.number()),
                    proposal: v.union(v.number(), v.null()),
                    curve: v.object({
                        intercept: v.number(),
                        slope: v.number(),
                        candidatesSlope: v.number(),
                    }),
                }),
                v.null()
            ),
        }),
    }),
    v.object({
        answered: v.literal(false),
        absence: v.union(
            v.literal("unconfigured"),
            v.literal("limited"),
            v.literal("timeout"),
            v.literal("failed")
        ),
    })
);

/** "This position, these candidates: which do the nearest entries support?" */
export const propose = action({
    args: {
        position: vNamedVector,
        candidates: v.array(vNamedVector),
        k: v.number(),
        kinds: v.array(v.string()),
    },
    returns: vAskResult,
    handler: async (ctx, args): Promise<PlaybookAskResult> => {
        const userId = await auth.getUserId(ctx);
        if (!userId) throw new Error("Not authenticated");
        const config = playbookServiceConfig(process.env);
        if (!config) return { answered: false, absence: "unconfigured" };
        const request = playbookServiceRequestOf(args);
        if (!request) return { answered: false, absence: "failed" };
        const allowed: boolean = await ctx.runMutation(
            internal.playbook.takeQuestion,
            { userId, ...playbookLimitOf(process.env) }
        );
        if (!allowed) return { answered: false, absence: "limited" };
        return askPlaybookService(fetch, config, request);
    },
});

/** Take one question from the account's bucket; `false` when it is empty. */
export const takeQuestion = internalMutation({
    args: { userId: v.id("users"), perMinute: v.number(), burst: v.number() },
    returns: v.boolean(),
    handler: async (ctx, { userId, perMinute, burst }) => {
        const row = await ctx.db
            .query("playbookQuota")
            .withIndex("by_userId", (q) => q.eq("userId", userId))
            .unique();
        const taken = takePlaybookQuestion(
            row ? { tokens: row.tokens, at: row.at } : null,
            Date.now(),
            { perMinute, burst }
        );
        // An empty bucket is not written: refilling is arithmetic on `at`.
        if (!taken.allowed) return false;
        if (row) await ctx.db.patch(row._id, taken.bucket);
        else await ctx.db.insert("playbookQuota", { userId, ...taken.bucket });
        return true;
    },
});
