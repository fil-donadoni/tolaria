"use node";

// The Verdict review surface's doors (issue #3582, PRD #3574, ADR 0128 §6).
//
// Actions, because the surface reads the Verdict Store, and the store is
// reached only with a credential in a `"use node"` module. A deployment
// holding the write key reads with it (the writer can read). One without it —
// a local backend — reads with the READER key when its environment holds one
// (issue #3746), so it reviews the same corpus production does: the whole
// bucket plus its own rows not yet forwarded. With neither it reads its own
// outbox only, and says so (`storeRead: false`).
//
// Admin-gated through the internal functions they call first
// (`verdictResolutions.reviewOutbox` asserts it with the caller's identity).
// They decide nothing: `verdictReview.ts` merges and classifies, and
// `verdictResolutions.record` stamps and writes.
//
// COST. `review` reads every object in the store — one list per prefix and
// one GET per object — because contested positions are exactly what no
// Verdict Lock names yet, so the pack cannot serve it. At the corpus's current
// size that is a few hundred requests per click; the day it is thousands, the
// read wants a cache of its own.

import { makeFunctionReference } from "convex/server";
import { v } from "convex/values";
import { action, type ActionCtx } from "./_generated/server";
import { readStoredCorpus, type VerdictStoreReader } from "./verdictStore";
import { verdictStoreReaderFromDeploymentEnv } from "./verdictStoreGcs";
import {
    VERDICT_STORE_WRITE_KEY_ENV,
    verdictStoreWriterFromDeploymentEnv,
} from "./verdictStoreGcsWriter";
import type { Verdict } from "./gre/ai/verdicts/types";
import { verdictDeploymentOf, type OutboxRow } from "./verdictsOutbox";
import type { ResolutionOutboxRow } from "./verdictResolutionsOutbox";
import {
    bothStandAgainst,
    concessionAgainst,
    localUserIdOf,
    pairQueueOf,
    reviewVerdictsOf,
    openVerdictOf,
    pairListOf,
    resolutionAgainst,
    reviewSourcesOf,
    verdictReviewOf,
    type NicknameOf,
    type ReviewSources,
} from "./verdictReview";

const refs = {
    registryVerdicts: makeFunctionReference<
        "query",
        Record<string, never>,
        Verdict[]
    >("verdictRegistryRead:registryVerdicts"),
    reviewOutbox: makeFunctionReference<
        "query",
        { access?: "admin" | "tester" },
        { verdictRows: OutboxRow[]; resolutionRows: ResolutionOutboxRow[] }
    >("verdictResolutions:reviewOutbox"),
    authorNicknames: makeFunctionReference<
        "query",
        { userIds: string[] },
        { userId: string; nickname: string }[]
    >("verdictResolutions:authorNicknames"),
    record: makeFunctionReference<
        "mutation",
        {
            positionKey: string;
            acceptedVerdictId: string | null;
            rejected: { verdictId: string; reason: string }[];
            note?: string;
        },
        string
    >("verdictResolutions:record"),
    recordConcession: makeFunctionReference<
        "mutation",
        {
            verdictId: string;
            positionKey: string;
            corrected: unknown;
            correctedId: string;
            rejected: { verdictId: string; reason: string }[];
            reason: string;
            modelMove: string;
            modelReasoning: string;
            model: string;
            promptVersion: string;
        },
        { correctedVerdictId: string; resolutionId: string }
    >("verdictResolutions:recordConcession"),
    recordBothStand: makeFunctionReference<
        "mutation",
        {
            verdictId: string;
            positionKey: string;
            judgement: unknown;
            acceptedIndexes: number[];
            note?: string;
            modelMove: string;
            modelReasoning: string;
            model: string;
            promptVersion: string;
        },
        string
    >("verdictResolutions:recordBothStand"),
};

const rulingProvenance = {
    modelMove: v.string(),
    modelReasoning: v.string(),
    model: v.string(),
    promptVersion: v.string(),
};

/** The store the review reads, by the credential this deployment holds: the
 *  write key, else the reader key, else none. `env` decides which; the
 *  writer's constructor reads its key from the deployment's own environment,
 *  as the drain's does. */
export function reviewStoreFromEnv(
    env: Record<string, string | undefined>
): VerdictStoreReader | null {
    if (env[VERDICT_STORE_WRITE_KEY_ENV]) {
        return verdictStoreWriterFromDeploymentEnv();
    }
    return verdictStoreReaderFromDeploymentEnv(env);
}

async function loadReview(
    ctx: ActionCtx,
    access: "admin" | "tester" = "admin"
): Promise<{
    sources: ReviewSources;
    nicknameOf: NicknameOf;
    storeRead: boolean;
}> {
    // The table BEFORE the store. A row the drain stores and slims between
    // the two reads is then in the store's listing; in the other order it
    // would be in neither.
    const outbox = await ctx.runQuery(refs.reviewOutbox, { access });
    const here = verdictDeploymentOf(process.env.CONVEX_CLOUD_URL);
    const store = reviewStoreFromEnv(process.env);
    const storeRead = store !== null;
    const stored = store === null ? null : await readStoredCorpus(store);
    const sources = reviewSourcesOf({
        stored,
        verdictRows: outbox.verdictRows,
        resolutionRows: outbox.resolutionRows,
        here,
    });
    const userIds = [
        ...new Set(
            [
                ...sources.attestations.map((a) => a.author),
                ...sources.resolutions.map((r) => r.author),
            ]
                .map((author) => localUserIdOf(author, here))
                .filter((id): id is string => id !== null)
        ),
    ];
    // A tester sees no one else's name (ADR 0128 §12), and the nickname read
    // is admin-gated: skip it rather than fail the whole load.
    const nicknames = new Map(
        (access === "admin"
            ? await ctx.runQuery(refs.authorNicknames, { userIds })
            : []
        ).map((row) => [row.userId, row.nickname])
    );
    const nicknameOf: NicknameOf = (author) => {
        const userId = localUserIdOf(author, here);
        return userId === null ? undefined : nicknames.get(userId);
    };
    return { sources, nicknameOf, storeRead };
}

/** Every contested and resolved position (`VerdictReview`). The return is
 *  `v.any()`: a position carries a whole `ScenarioSpec`, whose validator is
 *  the scenario write path's and grows with it. */
export const review = action({
    args: {},
    returns: v.any(),
    handler: async (ctx) => {
        const { sources, nicknameOf, storeRead } = await loadReview(ctx);
        return verdictReviewOf(sources, nicknameOf, storeRead);
    },
});

/** The tester's pair queue (ADR 0148, issue #4801): the Conditional Verdicts
 *  still owed a right-hand half, and the halves written so far that a tester
 *  may disagree with. Tester-gated; carries no author. `v.any()` for the same
 *  reason `review` does: it holds positions. */
export const pairQueue = action({
    args: {},
    returns: v.any(),
    handler: async (ctx) => {
        const { sources } = await loadReview(ctx, "tester");
        return pairQueueOf(sources);
    },
});

/** Every classified verdict, grouped for the admin's pair filter (ADR 0148,
 *  issue #4801): complete pairs, incomplete Conditional Verdicts, Absolute
 *  Verdicts. */
export const pairList = action({
    args: {},
    returns: v.any(),
    handler: async (ctx) => {
        const { sources } = await loadReview(ctx);
        return pairListOf(
            sources,
            await ctx.runQuery(refs.registryVerdicts, {})
        );
    },
});

/** One verdict by id, for cold judging (`ReviewVerdict`), or `null`. */
export const openVerdict = action({
    args: { verdictId: v.string() },
    returns: v.any(),
    handler: async (ctx, args) => {
        const { sources, nicknameOf } = await loadReview(ctx);
        return openVerdictOf(sources, args.verdictId.trim(), nicknameOf);
    },
});

/**
 * Resolve a contested position: the accepted verdict (or `null`) and a reason
 * for every other one. Refused when the decision is not about exactly the
 * verdicts the position holds NOW. Returns the resolution id.
 */
export const resolve = action({
    args: {
        positionKey: v.string(),
        acceptedVerdictId: v.union(v.string(), v.null()),
        rejected: v.array(
            v.object({ verdictId: v.string(), reason: v.string() })
        ),
        note: v.optional(v.string()),
    },
    returns: v.string(),
    handler: async (ctx, args) => {
        const { sources } = await loadReview(ctx);
        const refusal = resolutionAgainst(sources, args);
        if (refusal !== null) throw new Error(refusal);
        return await ctx.runMutation(refs.record, args);
    },
});

/** The exam Verdicts a loaded Judge result disagrees on, opened for the
 *  disagreement review (PRD issue #11330): each with its board, its answer
 *  and who gave it. One store read for the whole list. `v.any()` for the
 *  reason `review` is: a verdict carries a whole `ScenarioSpec`. */
export const disagreementVerdicts = action({
    args: { verdictIds: v.array(v.string()) },
    returns: v.any(),
    handler: async (ctx, args) => {
        const { sources, nicknameOf, storeRead } = await loadReview(ctx);
        return {
            verdicts: reviewVerdictsOf(sources, args.verdictIds, nicknameOf),
            storeRead,
        };
    },
});

/**
 * "The model was right" (PRD issue #11330 story 3): ONE act writes the
 * corrected Verdict and the Verdict Resolution accepting it over the
 * conceded one, with `reason`. Refused when the concession is not one
 * (`concessionAgainst`). Returns what was written.
 */
export const concedeToModel = action({
    args: {
        verdictId: v.string(),
        rightIndexes: v.array(v.number()),
        reason: v.string(),
        ...rulingProvenance,
    },
    returns: v.object({
        correctedVerdictId: v.string(),
        resolutionId: v.string(),
    }),
    handler: async (ctx, args) => {
        const { sources } = await loadReview(ctx);
        const concession = concessionAgainst(sources, args);
        if (typeof concession === "string") throw new Error(concession);
        return await ctx.runMutation(refs.recordConcession, {
            verdictId: args.verdictId,
            positionKey: concession.positionKey,
            corrected: concession.corrected,
            correctedId: concession.correctedId,
            rejected: concession.rejected,
            reason: args.reason,
            modelMove: args.modelMove,
            modelReasoning: args.modelReasoning,
            model: args.model,
            promptVersion: args.promptVersion,
        });
    },
});

/**
 * "Both stand" (PRD issue #11330 story 5): the owner's attestation of the
 * Verdict on record, read as `bothStandReading` derives (_Preferred_ with the
 * model's move accepted, or _Indifferent_ when the answer forbids exactly that
 * move), and the ruling, in one act. Refused when the
 * reading cannot be attested (`bothStandAgainst`). Returns the ruling's id.
 */
export const bothStand = action({
    args: {
        verdictId: v.string(),
        acceptedIndexes: v.array(v.number()),
        note: v.optional(v.string()),
        ...rulingProvenance,
    },
    returns: v.string(),
    handler: async (ctx, args) => {
        const { sources } = await loadReview(ctx);
        const stand = bothStandAgainst(sources, args);
        if (typeof stand === "string") throw new Error(stand);
        return await ctx.runMutation(refs.recordBothStand, {
            verdictId: args.verdictId,
            positionKey: stand.positionKey,
            judgement: stand.judgement,
            acceptedIndexes: stand.acceptedIndexes,
            ...(args.note === undefined ? {} : { note: args.note }),
            modelMove: args.modelMove,
            modelReasoning: args.modelReasoning,
            model: args.model,
            promptVersion: args.promptVersion,
        });
    },
});
