// The resolution outbox's table functions (issue #3582, PRD #3574, ADR 0128 §6)
// and the review surface's reads of the verdict outbox.
//
// Everything here is INTERNAL. The doors are the actions in
// `verdictReviewActions.ts`, because a resolution must be checked against the
// Verdict Store's contents — does it decide over exactly the verdicts the
// position holds? — and only an action can read the store. Identity still
// comes from `ctx.auth`: an action's `runQuery` / `runMutation` carries the
// caller's, so `assertIsAdmin` here gates the admin who clicked, and the
// resolver author is stamped from that account, never taken from an argument.
//
// The decisions — what a resolution is, what its name is, when a row counts as
// stored — live in `gre/ai/verdicts/resolution.ts` and
// `verdictResolutionsOutbox.ts`; this file binds them to the tables.

import { makeFunctionReference } from "convex/server";
import { v, type Infer } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import {
    internalMutation,
    internalQuery,
    mutation,
    query,
    type MutationCtx,
} from "./_generated/server";
import { assertIsAdmin, assertIsTester } from "./auth";
import {
    VERDICT_HASH_PATTERN,
    type VerdictJudgement,
} from "./gre/ai/verdicts/identity";
import { LANE_FIXTURE_NOTE } from "./gre/ai/verdicts/laneFixture";
import { readingOf, readingProblem } from "./gre/ai/verdicts/reading";
import {
    resolutionIdOf,
    resolutionProblems,
} from "./gre/ai/verdicts/resolution";
import {
    isLaneAccountEmail,
    isLocalDeploymentUrl,
} from "./lib/uiGateLaneAccount";
import { verdictAuthorOf } from "./verdictStore";
import { verdictDeploymentOf, verdictStampOf } from "./verdictsOutbox";

/** The drain, by name — it is a `"use node"` module (`verdicts.ts` does the
 *  same). One drain uploads verdicts, resolutions and decompositions. */
const DRAIN_OUTBOX = makeFunctionReference<
    "action",
    Record<string, never>,
    unknown
>("verdictsDrain:drain");

const rejectedValidator = v.array(
    v.object({ verdictId: v.string(), reason: v.string() })
);

/**
 * Every row the Verdict Store does not hold yet: fat verdict rows and pending
 * resolution rows. On a deployment with the write key these are the few a
 * drain has not reached; on a local backend they are everything.
 *
 * `v.any()` rows: the only caller reads them through `OutboxRow` /
 * `ResolutionOutboxRow`, and restating the table here would be the schema
 * written twice.
 */
export const reviewOutbox = internalQuery({
    // `tester` is the missing-halves queue's gate (ADR 0148, issue #4801):
    // any tester may open a deferred half. Admin stays the default, so the
    // review surface's call is unchanged.
    args: {
        access: v.optional(v.union(v.literal("admin"), v.literal("tester"))),
    },
    returns: v.object({
        verdictRows: v.array(v.any()),
        resolutionRows: v.array(v.any()),
    }),
    handler: async (ctx, args) => {
        if (args.access === "tester") await assertIsTester(ctx);
        else await assertIsAdmin(ctx);
        const verdictRows = await ctx.db
            .query("verdicts")
            .withIndex("by_storedAt", (q) => q.eq("storedAt", undefined))
            .collect();
        const resolutionRows = await ctx.db
            .query("verdictResolutions")
            .withIndex("by_storedAt", (q) => q.eq("storedAt", undefined))
            .collect();
        return { verdictRows, resolutionRows };
    },
});

/** Nicknames of this deployment's accounts, for authors named by user id.
 *  An id that is not a user here — another deployment's, or a deleted
 *  account — is simply absent. */
export const authorNicknames = internalQuery({
    args: { userIds: v.array(v.string()) },
    returns: v.array(v.object({ userId: v.string(), nickname: v.string() })),
    handler: async (ctx, args) => {
        await assertIsAdmin(ctx);
        const out: { userId: string; nickname: string }[] = [];
        for (const raw of args.userIds) {
            const id = ctx.db.normalizeId("users", raw);
            if (id === null) continue;
            const user = await ctx.db.get(id);
            if (user?.nickname)
                out.push({ userId: raw, nickname: user.nickname });
        }
        return out;
    },
});

/**
 * Record one resolution in the outbox and schedule its upload. Reached only
 * through `verdictReviewActions.resolve`, which has already checked the
 * decision against the position's current verdicts; this checks everything
 * that needs no store — that it is a decision at all, reasons included — and
 * stamps who made it.
 */
export const record = internalMutation({
    args: {
        positionKey: v.string(),
        acceptedVerdictId: v.union(v.string(), v.null()),
        rejected: rejectedValidator,
        note: v.optional(v.string()),
    },
    returns: v.string(),
    handler: async (ctx, args) => {
        const user = await assertIsAdmin(ctx);
        const resolutionId = await insertResolution(ctx, user, args);
        await ctx.scheduler.runAfter(0, DRAIN_OUTBOX, {});
        return resolutionId;
    },
});

/** Stamp, check and insert one resolution row; its id. Throws on anything
 *  that is not a decision, so the mutation calling it writes nothing. */
async function insertResolution(
    ctx: MutationCtx,
    user: Doc<"users">,
    args: {
        positionKey: string;
        acceptedVerdictId: string | null;
        rejected: { verdictId: string; reason: string }[];
        note?: string;
    }
): Promise<string> {
    const here = verdictDeploymentOf(process.env.CONVEX_CLOUD_URL);
    const resolverAuthor = verdictAuthorOf(here.name, user._id);
    const resolution = {
        positionKey: args.positionKey,
        acceptedVerdictId: args.acceptedVerdictId,
        rejected: args.rejected.map(({ verdictId, reason }) => ({
            verdictId,
            reason: reason.trim(),
        })),
        author: resolverAuthor,
        // Part of the id: returning to an earlier decision must be a new,
        // newer object (`gre/ai/verdicts/resolution.ts`).
        createdAt: Date.now(),
    };
    const problems = resolutionProblems(resolution);
    if (problems.length > 0) {
        throw new Error(`not a resolution: ${problems.join("; ")}`);
    }
    const resolutionId = resolutionIdOf(resolution);
    const note = args.note?.trim();
    await ctx.db.insert("verdictResolutions", {
        positionKey: resolution.positionKey,
        resolutionId,
        acceptedVerdictId: resolution.acceptedVerdictId,
        rejected: resolution.rejected,
        authorId: user._id,
        author: user.nickname ?? "admin",
        resolverAuthor,
        // The instant the id was computed over — a second `Date.now()`
        // here would store a row that no longer hashes to its own id.
        createdAt: resolution.createdAt,
        ...(note ? { note } : {}),
        deployment: here.name,
        deploymentKind: here.kind,
    });
    return resolutionId;
}

const rulingProvenance = {
    modelMove: v.string(),
    modelReasoning: v.string(),
    model: v.string(),
    promptVersion: v.string(),
};

/**
 * "The model was right" (PRD issue #11330 story 3), in ONE transaction: the
 * corrected Verdict enters the outbox as the admin's own judgement, the
 * resolution accepting it over every other explicit Verdict at the position
 * is recorded with the reason, and the ruling is kept. Reached only through
 * `verdictReviewActions.concedeToModel`, which built the concession against
 * the Verdict Store (`concessionAgainst`); this re-derives the corrected
 * Verdict's name from its content and refuses a mismatch. Nothing is
 * deleted: the conceded Verdict stays in the store, rejected with its reason,
 * and the next `verdicts:exam` puts the corrected one in its place.
 */
export const recordConcession = internalMutation({
    args: {
        verdictId: v.string(),
        positionKey: v.string(),
        // The corrected judgement, built by `concessionAgainst` from a stored
        // Verdict — `v.any()` for the reason `reviewOutbox`'s rows are.
        corrected: v.any(),
        correctedId: v.string(),
        rejected: rejectedValidator,
        reason: v.string(),
        ...rulingProvenance,
    },
    returns: v.object({
        correctedVerdictId: v.string(),
        resolutionId: v.string(),
    }),
    handler: async (ctx, args) => {
        const user = await assertIsAdmin(ctx);
        const corrected = args.corrected as VerdictJudgement;
        const stamp = verdictStampOf(corrected);
        if (
            stamp.verdictHash !== args.correctedId ||
            stamp.positionKey !== args.positionKey
        ) {
            throw new Error(
                "the corrected Verdict does not hash to the name it was sent under"
            );
        }
        const here = verdictDeploymentOf(process.env.CONVEX_CLOUD_URL);
        const reason = args.reason.trim();
        await ctx.db.insert("verdicts", {
            spec: corrected.spec,
            ...(corrected.setup === undefined
                ? {}
                : { setup: corrected.setup }),
            seat: corrected.seat,
            ...(corrected.deckKnowledge === undefined
                ? {}
                : { deckKnowledge: corrected.deckKnowledge }),
            candidates: corrected.candidates,
            answer: corrected.answer,
            authorId: user._id,
            author: user.nickname ?? "admin",
            createdAt: Date.now(),
            note: `Conceded to the model over ${args.verdictId}: ${reason}`,
            ...stamp,
            attestationAuthor: verdictAuthorOf(here.name, user._id),
            deployment: here.name,
            deploymentKind: here.kind,
        });
        const resolutionId = await insertResolution(ctx, user, {
            positionKey: args.positionKey,
            acceptedVerdictId: args.correctedId,
            rejected: args.rejected,
            note: `The model was right (${args.model}, ${args.promptVersion}).`,
        });
        await ctx.db.insert("verdictJudgeRulings", {
            verdictId: args.verdictId,
            ruling: "model",
            note: reason,
            modelMove: args.modelMove,
            modelReasoning: args.modelReasoning,
            model: args.model,
            promptVersion: args.promptVersion,
            correctedVerdictId: args.correctedId,
            resolutionId,
            authorId: user._id,
            author: user.nickname ?? "admin",
            createdAt: Date.now(),
        });
        await ctx.scheduler.runAfter(0, DRAIN_OUTBOX, {});
        return { correctedVerdictId: args.correctedId, resolutionId };
    },
});

/**
 * "Both stand" (PRD issue #11330 story 5), in ONE transaction: the owner's
 * attestation of the SAME Verdict enters the outbox with the Verdict Grade
 * _Preferred_ and the model's move as an accepted alternative
 * (`gre/ai/verdicts/reading.ts`), and the ruling is kept. No new Verdict:
 * the judgement is the one on record, so the row hashes to its id, and the
 * next promotion reads the grade into the lock (`grade.ts`), where every
 * agreement measure counts the model's move as agreement. Reached only
 * through `verdictReviewActions.bothStand`, which built the attestation
 * against the Verdict Store (`bothStandAgainst`); this re-derives the name
 * and re-checks the reading, refusing a mismatch.
 */
export const recordBothStand = internalMutation({
    args: {
        verdictId: v.string(),
        positionKey: v.string(),
        // The judgement on record, as `bothStandAgainst` found it — `v.any()`
        // for the reason `recordConcession`'s `corrected` is.
        judgement: v.any(),
        acceptedIndexes: v.array(v.number()),
        note: v.optional(v.string()),
        ...rulingProvenance,
    },
    returns: v.id("verdictJudgeRulings"),
    handler: async (ctx, args) => {
        const user = await assertIsAdmin(ctx);
        const judgement = args.judgement as VerdictJudgement;
        const stamp = verdictStampOf(judgement);
        if (
            stamp.verdictHash !== args.verdictId ||
            stamp.positionKey !== args.positionKey
        ) {
            throw new Error(
                "the attested Verdict does not hash to the name it was sent under"
            );
        }
        const reading = {
            grade: "preferred" as const,
            acceptedIndexes: args.acceptedIndexes,
        };
        const problem = readingProblem(
            reading,
            judgement.answer,
            judgement.candidates.length
        );
        if (problem !== null) throw new Error(problem);
        const here = verdictDeploymentOf(process.env.CONVEX_CLOUD_URL);
        const note = args.note?.trim();
        await ctx.db.insert("verdicts", {
            spec: judgement.spec,
            ...(judgement.setup === undefined
                ? {}
                : { setup: judgement.setup }),
            seat: judgement.seat,
            ...(judgement.deckKnowledge === undefined
                ? {}
                : { deckKnowledge: judgement.deckKnowledge }),
            candidates: judgement.candidates,
            answer: judgement.answer,
            ...(judgement.classification === undefined
                ? {}
                : { classification: judgement.classification }),
            ...(judgement.pairOf === undefined
                ? {}
                : { pairOf: judgement.pairOf }),
            authorId: user._id,
            author: user.nickname ?? "admin",
            createdAt: Date.now(),
            note: `Both stand beside the model's move (${args.model}, ${args.promptVersion})${note ? `: ${note}` : "."}`,
            ...readingOf(reading),
            ...stamp,
            attestationAuthor: verdictAuthorOf(here.name, user._id),
            deployment: here.name,
            deploymentKind: here.kind,
        });
        const rulingId = await ctx.db.insert("verdictJudgeRulings", {
            verdictId: args.verdictId,
            ruling: "both",
            ...(note ? { note } : {}),
            modelMove: args.modelMove,
            modelReasoning: args.modelReasoning,
            model: args.model,
            promptVersion: args.promptVersion,
            authorId: user._id,
            author: user.nickname ?? "admin",
            createdAt: Date.now(),
        });
        await ctx.scheduler.runAfter(0, DRAIN_OUTBOX, {});
        return rulingId;
    },
});

/** One ruling as the review reads it. */
const judgeRulingValidator = v.object({
    _id: v.id("verdictJudgeRulings"),
    verdictId: v.string(),
    ruling: v.union(v.literal("owner"), v.literal("model"), v.literal("both")),
    note: v.optional(v.string()),
    modelMove: v.string(),
    modelReasoning: v.string(),
    model: v.string(),
    promptVersion: v.string(),
    correctedVerdictId: v.optional(v.string()),
    resolutionId: v.optional(v.string()),
    author: v.string(),
    createdAt: v.number(),
});

export type JudgeRuling = Infer<typeof judgeRulingValidator>;

/**
 * "I was right" (PRD issue #11330 story 2): the Verdict is unchanged; the
 * ruling is kept, with the model's move and reasoning, as Play Guideline
 * material (story 7). Admin only.
 */
export const recordOwnerRuling = mutation({
    args: {
        verdictId: v.string(),
        note: v.optional(v.string()),
        ...rulingProvenance,
    },
    returns: v.id("verdictJudgeRulings"),
    handler: async (ctx, args) => {
        const user = await assertIsAdmin(ctx);
        if (!VERDICT_HASH_PATTERN.test(args.verdictId)) {
            throw new Error(`${args.verdictId} is not a verdict id`);
        }
        const note = args.note?.trim();
        return await ctx.db.insert("verdictJudgeRulings", {
            verdictId: args.verdictId,
            ruling: "owner",
            ...(note ? { note } : {}),
            modelMove: args.modelMove,
            modelReasoning: args.modelReasoning,
            model: args.model,
            promptVersion: args.promptVersion,
            authorId: user._id,
            author: user.nickname ?? "admin",
            createdAt: Date.now(),
        });
    },
});

/** Every ruling on a disagreement, newest first: what the review marks as
 *  ruled, and the "I was right" ones it lists as Guideline material. */
export const judgeRulings = query({
    args: {},
    returns: v.array(judgeRulingValidator),
    handler: async (ctx) => {
        await assertIsAdmin(ctx);
        const rows = await ctx.db
            .query("verdictJudgeRulings")
            .order("desc")
            .take(JUDGE_RULINGS_LIMIT);
        return rows.map((row) => ({
            _id: row._id,
            verdictId: row.verdictId,
            ruling: row.ruling,
            ...(row.note === undefined ? {} : { note: row.note }),
            modelMove: row.modelMove,
            modelReasoning: row.modelReasoning,
            model: row.model,
            promptVersion: row.promptVersion,
            ...(row.correctedVerdictId === undefined
                ? {}
                : { correctedVerdictId: row.correctedVerdictId }),
            ...(row.resolutionId === undefined
                ? {}
                : { resolutionId: row.resolutionId }),
            author: row.author,
            createdAt: row.createdAt,
        }));
    },
});

/** The rulings the review reads — far above the exam's size (111 Verdicts). */
const JUDGE_RULINGS_LIMIT = 2000;

/** Resolution rows per drain. Each is a few hundred bytes. */
const RESOLUTION_DRAIN_BATCH = 100;

/** Resolution rows not yet confirmed stored — the drain's read. */
export const pendingResolutions = internalQuery({
    args: {},
    returns: v.array(v.any()),
    handler: async (ctx) => {
        return await ctx.db
            .query("verdictResolutions")
            .withIndex("by_storedAt", (q) => q.eq("storedAt", undefined))
            .take(RESOLUTION_DRAIN_BATCH);
    },
});

/** Mark one resolution row stored, once the drain has read its object back.
 *  Refuses a row whose recorded id is not the one stored. */
export const markResolutionStored = internalMutation({
    args: {
        rowId: v.id("verdictResolutions"),
        resolutionId: v.string(),
        storedAt: v.number(),
    },
    returns: v.null(),
    handler: async (ctx, args) => {
        const row = await ctx.db.get(args.rowId);
        if (row === null) {
            throw new Error(`resolution row ${args.rowId} does not exist`);
        }
        if (row.resolutionId !== args.resolutionId) {
            throw new Error(
                `resolution row ${args.rowId} records ${row.resolutionId}, not the stored ${args.resolutionId}`
            );
        }
        if (row.storedAt === undefined) {
            await ctx.db.patch(row._id, { storedAt: args.storedAt });
        }
        return null;
    },
});

// ── The check:ui lane's contested position ───────────────────────────────────

/** One position, two answers: what the browser lane walks the review surface
 *  over. Real card names, so the board renders as a real one would. */
const UI_GATE_POSITION: Omit<VerdictJudgement, "answer"> = {
    spec: {
        cards: [
            { name: "Mountain", owner: "me" },
            { name: "Mountain", owner: "me" },
            { name: "Lightning Bolt", owner: "me", zone: "hand" },
            { name: "Grizzly Bears", owner: "opp" },
        ],
        life: { me: 20, opp: 3 },
        turn: 5,
        phase: "PRECOMBAT_MAIN",
    },
    seat: "me",
    candidates: [
        { key: '{"kind":"pass"}', description: "Pass priority" },
        {
            key: '{"kind":"cast-spell","card":"Lightning Bolt","target":"player"}',
            description: "Cast Lightning Bolt targeting the opponent",
        },
        {
            key: '{"kind":"cast-spell","card":"Lightning Bolt","target":"Grizzly Bears"}',
            description: "Cast Lightning Bolt targeting Grizzly Bears",
        },
    ],
};

const UI_GATE_ANSWERS: VerdictJudgement["answer"][] = [
    { kind: "right", rightIndexes: [1] },
    { kind: "right", rightIndexes: [2] },
];

/**
 * Seed the lane account's contested position (issue #3582): two fat verdict
 * rows, one position, two answers. Local deployments and lane accounts only;
 * idempotent per account. The rows are the account's own (`authorId`), so the
 * lane's teardown removes them with the account, and they stay `local`, so
 * nothing downstream mistakes them for a tester's judgement. No drain is
 * scheduled, and none can store them: their note is `LANE_FIXTURE_NOTE`, which
 * the outbox refuses by every route — write key or forward token (issue
 * #4905). The teardown is the only way they leave the table.
 */
export const seedUiGateContestedPosition = internalMutation({
    args: { email: v.string() },
    returns: v.object({ positionKey: v.string(), inserted: v.number() }),
    handler: async (ctx, args) => {
        if (!isLaneAccountEmail(args.email)) {
            throw new Error(
                `refusing to seed verdicts for "${args.email}": not a check:ui lane account`
            );
        }
        const url = process.env.CONVEX_CLOUD_URL;
        if (!isLocalDeploymentUrl(url)) {
            throw new Error(
                `refusing to seed verdicts on ${url ?? "an unidentified deployment"}: lane fixtures exist only on a local deployment`
            );
        }
        // Defence in depth: the outbox refuses to store a fixture row by any
        // route (issue #4905), but a local backend should never hold the write
        // key at all; if one does, something is misconfigured — refuse.
        // (The name is `verdictStoreGcsWriter.ts`'s constant, spelled out
        // because a non-node module cannot import a `"use node"` one.)
        if (process.env.VERDICT_STORE_WRITE_KEY) {
            throw new Error(
                "refusing to seed verdicts on a deployment holding VERDICT_STORE_WRITE_KEY: they would be drained into the shared Verdict Store"
            );
        }
        const user = await ctx.db
            .query("users")
            .withIndex("email", (q) => q.eq("email", args.email))
            .unique();
        if (user === null) {
            throw new Error(`no user "${args.email}" on this deployment`);
        }
        const here = verdictDeploymentOf(url);
        let positionKey = "";
        let inserted = 0;
        for (const answer of UI_GATE_ANSWERS) {
            const judgement = { ...UI_GATE_POSITION, answer };
            const stamp = verdictStampOf(judgement);
            positionKey = stamp.positionKey;
            const existing = await ctx.db
                .query("verdicts")
                .withIndex("by_storedAt", (q) => q.eq("storedAt", undefined))
                .filter((q) =>
                    q.and(
                        q.eq(q.field("authorId"), user._id),
                        q.eq(q.field("verdictHash"), stamp.verdictHash)
                    )
                )
                .first();
            if (existing !== null) continue;
            await ctx.db.insert("verdicts", {
                spec: judgement.spec,
                seat: judgement.seat,
                candidates: judgement.candidates,
                answer,
                authorId: user._id,
                author: user.nickname ?? "ui-gate",
                createdAt: Date.now(),
                note: LANE_FIXTURE_NOTE,
                ...stamp,
                attestationAuthor: verdictAuthorOf(here.name, user._id),
                deployment: here.name,
                deploymentKind: here.kind,
            });
            inserted += 1;
        }
        return { positionKey, inserted };
    },
});
