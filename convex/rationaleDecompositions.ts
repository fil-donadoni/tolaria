// The decomposition queue's table functions (PRD issue #10083): a proposal of
// how one attestation's Rationale decomposes into Factors, and the decision
// its author takes over it.
//
// `propose` is INTERNAL: the proposal step runs outside a game, without an
// interactive session, and hands over the attestation it read. It refuses an
// attestation that carries no Rationale, and the store refuses again on
// upload against the attestation it actually holds (`putDecomposition`).
// Once the Factor vocabulary is closed (`factorVocabulary.json`), it refuses
// a proposal naming a Factor off the closed list too; `decide` never does —
// an author's correction is what they meant, and the Gate 1 report counts the
// Rationales the list cannot express.
//
// `decide` is the one public door, and only the attestation's author passes
// it: the caller is `${deployment}:${userId}` from `ctx.auth`, compared with
// the attestation's author, never taken from an argument.
//
// `decide` schedules the drain (`verdictsDrain.ts`), which uploads the decided
// row — directly with the write key, or forwarded — reads it back, and only
// then marks it `storedAt`; the hourly drain retries a row it left pending.
//
// The decisions — what a decomposition is, its id, what counts — live in
// `gre/ai/verdicts/decomposition.ts` and `rationaleDecompositionsOutbox.ts`;
// this file binds them to the table.

import { makeFunctionReference } from "convex/server";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import {
    internalMutation,
    internalQuery,
    mutation,
    query,
} from "./_generated/server";
import { assertIsTester, getCurrentUser } from "./auth";
import {
    canonicalReading,
    countedReading,
    decideDecomposition,
    decompositionIdOf,
    decompositionProblems,
    decompositionTargetProblem,
    factorsInUse,
    type DecompositionDecision,
} from "./gre/ai/verdicts/decomposition";
import {
    FACTOR_VOCABULARY,
    vocabularyProblems,
} from "./gre/ai/verdicts/factorVocabulary";
import type { RationaleDecomposition } from "./gre/ai/verdicts/types";
import {
    decompositionOfRow,
    type DecompositionOutboxRow,
} from "./rationaleDecompositionsOutbox";
import { decompositionReadingValidator } from "./verdictClassificationValidators";
import { VERDICT_AUTHOR_PATTERN, verdictAuthorOf } from "./verdictStore";
import { verdictDeploymentOf } from "./verdictsOutbox";

type DecompositionRow = Doc<"rationaleDecompositions">;

/** The drain, by name — it is a `"use node"` module. */
const DRAIN_OUTBOX = makeFunctionReference<
    "action",
    Record<string, never>,
    unknown
>("verdictsDrain:drain");

function recordOfRow(row: DecompositionRow): RationaleDecomposition {
    return decompositionOfRow(row as unknown as DecompositionOutboxRow);
}

/**
 * Queue one proposed decomposition of an attestation's Rationale. Refuses an
 * attestation with no Rationale, a proposal that is not a decomposition, and
 * an attestation that already has an open proposal or a counted
 * decomposition — a rejected one may be proposed again — and, once the Factor
 * vocabulary is closed, a proposal naming a Factor off its list.
 */
export const propose = internalMutation({
    args: {
        attestation: v.object({
            verdictId: v.string(),
            author: v.string(),
            rationale: v.optional(v.string()),
        }),
        proposer: v.string(),
        proposal: decompositionReadingValidator,
    },
    returns: v.id("rationaleDecompositions"),
    handler: async (ctx, args) => {
        const { attestation } = args;
        const target = decompositionTargetProblem(attestation);
        if (target !== null) throw new Error(target);
        if (!VERDICT_AUTHOR_PATTERN.test(attestation.author)) {
            throw new Error(
                `${JSON.stringify(attestation.author)} is not an attestation author`
            );
        }
        const here = verdictDeploymentOf(process.env.CONVEX_CLOUD_URL);
        const record: RationaleDecomposition = {
            verdictId: attestation.verdictId,
            attestationAuthor: attestation.author,
            proposer: args.proposer,
            proposal: canonicalReading(args.proposal),
            state: "proposed",
            proposedAt: Date.now(),
        };
        const problems = decompositionProblems(record);
        if (problems.length > 0) {
            throw new Error(`not a decomposition: ${problems.join("; ")}`);
        }
        const offList = vocabularyProblems(record.proposal, FACTOR_VOCABULARY);
        if (offList.length > 0) {
            throw new Error(
                `the Factor vocabulary is closed: ${offList.join("; ")}`
            );
        }
        const existing = await ctx.db
            .query("rationaleDecompositions")
            .withIndex("by_attestation", (q) =>
                q
                    .eq("verdictId", record.verdictId)
                    .eq("attestationAuthor", record.attestationAuthor)
            )
            .collect();
        const standing = existing.find(
            (row) =>
                row.state === "proposed" ||
                countedReading(recordOfRow(row)) !== null
        );
        if (standing !== undefined) {
            throw new Error(
                `this attestation already has a ${standing.state} decomposition`
            );
        }
        return await ctx.db.insert("rationaleDecompositions", {
            verdictId: record.verdictId,
            attestationAuthor: record.attestationAuthor,
            proposer: record.proposer,
            proposal: record.proposal,
            state: "proposed",
            proposedAt: record.proposedAt as number,
            deployment: here.name,
            deploymentKind: here.kind,
        });
    },
});

const decisionValidator = v.union(
    v.object({ kind: v.literal("confirm") }),
    v.object({
        kind: v.literal("correct"),
        correction: decompositionReadingValidator,
    }),
    v.object({ kind: v.literal("reject") })
);

/**
 * Confirm, correct or reject one proposal. Only the author of the attestation
 * it decomposes may; a decided row is never decided again. Returns the
 * decided record's id.
 */
export const decide = mutation({
    args: {
        rowId: v.id("rationaleDecompositions"),
        decision: decisionValidator,
    },
    returns: v.string(),
    handler: async (ctx, args) => {
        const user = await getCurrentUser(ctx);
        const row = await ctx.db.get(args.rowId);
        if (row === null) {
            throw new Error(`decomposition ${args.rowId} does not exist`);
        }
        const here = verdictDeploymentOf(process.env.CONVEX_CLOUD_URL);
        if (verdictAuthorOf(here.name, user._id) !== row.attestationAuthor) {
            throw new Error(
                "only the attestation's author can confirm, correct or reject its decomposition"
            );
        }
        const decided = decideDecomposition(
            recordOfRow(row),
            args.decision as DecompositionDecision,
            Date.now()
        );
        const decompositionId = decompositionIdOf(decided);
        await ctx.db.patch(row._id, {
            state: decided.state,
            ...(decided.correction === undefined
                ? {}
                : { correction: decided.correction }),
            // The instant the id was computed over — a second `Date.now()`
            // would store a row that no longer hashes to its own id.
            decidedAt: decided.decidedAt,
            decompositionId,
        });
        await ctx.scheduler.runAfter(0, DRAIN_OUTBOX, {});
        return decompositionId;
    },
});

/** Decided rows per drain. Each is a few hundred bytes. */
const DECOMPOSITION_DRAIN_BATCH = 100;

const DECIDED_STATES = ["confirmed", "corrected", "rejected"] as const;

/** Decided rows not yet confirmed stored — the drain's read. An open
 *  proposal is never among them. */
export const pendingDecompositions = internalQuery({
    args: {},
    returns: v.array(v.any()),
    handler: async (ctx) => {
        const out: DecompositionRow[] = [];
        for (const state of DECIDED_STATES) {
            const rows = await ctx.db
                .query("rationaleDecompositions")
                .withIndex("by_state_storedAt", (q) =>
                    q.eq("state", state).eq("storedAt", undefined)
                )
                .take(DECOMPOSITION_DRAIN_BATCH - out.length);
            out.push(...rows);
            if (out.length >= DECOMPOSITION_DRAIN_BATCH) break;
        }
        return out;
    },
});

/** Mark one decided row stored, once the drain has read its object back.
 *  Refuses a row whose recorded id is not the one stored. */
export const markDecompositionStored = internalMutation({
    args: {
        rowId: v.id("rationaleDecompositions"),
        decompositionId: v.string(),
        storedAt: v.number(),
    },
    returns: v.null(),
    handler: async (ctx, args) => {
        const row = await ctx.db.get(args.rowId);
        if (row === null) {
            throw new Error(`decomposition row ${args.rowId} does not exist`);
        }
        if (row.decompositionId !== args.decompositionId) {
            throw new Error(
                `decomposition row ${args.rowId} records ${String(row.decompositionId)}, not the stored ${args.decompositionId}`
            );
        }
        if (row.storedAt === undefined) {
            await ctx.db.patch(row._id, { storedAt: args.storedAt });
        }
        return null;
    },
});

/** The Factors in use on this deployment — named by a confirmed or corrected
 *  decomposition — with their Deck Needs dependency: what a judge reuses
 *  before coining a near-duplicate. */
export const listFactors = query({
    args: {},
    returns: v.array(
        v.object({
            name: v.string(),
            dependsOnDeckNeeds: v.union(v.boolean(), v.literal("disputed")),
            uses: v.number(),
        })
    ),
    handler: async (ctx) => {
        await assertIsTester(ctx);
        const rows: DecompositionRow[] = [];
        for (const state of ["confirmed", "corrected"] as const) {
            rows.push(
                ...(await ctx.db
                    .query("rationaleDecompositions")
                    .withIndex("by_state_storedAt", (q) => q.eq("state", state))
                    .collect())
            );
        }
        return factorsInUse(rows.map(recordOfRow));
    },
});
