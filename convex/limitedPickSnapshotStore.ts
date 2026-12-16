// The `limitedPickSnapshots` seam: the ONE module that reads or writes a
// Limited event's frozen Pick Rating / Card Profile database layer — the
// sibling of `convex/limitedCubePoolStore.ts`, for the same reason (Convex
// bills a read by the whole document's bytes, and a draft pick runs often).
//
// What it freezes: the DATABASE layer of both lookups (`cardRatings`,
// `cardCapabilities`, `cardArchetypes`) for the event's scopes, restricted to
// the cards the event can deal, `rationale` dropped (nothing the scorer
// reads). The checked-in seed layer is NOT copied: it is code, read for free,
// and `resolveEventPickRating` / `resolveEventCardProfile` fold the snapshot
// over it exactly as they fold the live rows. An Admin edit made after the
// event started therefore never reaches its Bot picks — the Auto-Built deck
// rule, "a review never changes a choice already made".
//
// Legacy tolerance: an event started before the snapshot existed has no row,
// and `loadPickLayerSnapshot` answers `null` so the caller reads the live
// scope tables instead. A snapshot frozen before ADR 0192 Amendment I keeps
// each Capability row on the legacy `provides`/`requires` pair: it is read on
// its sides (`storedCapabilitySides`) until `migratePickSnapshotSides` has
// rewritten it.
import { v } from "convex/values";
import { storedCapabilitySides } from "./cards/capabilityRegistry";
import type { Doc, Id } from "./_generated/dataModel";
import {
    internalMutation,
    type MutationCtx,
    type QueryCtx,
} from "./_generated/server";
import type {
    CardCapabilitiesRow,
    ProfileLayerRows,
    ScopedCardArchetypes,
} from "./limited/cardProfilesCore";

/** One `cardRatings` row as the snapshot keeps it. */
export interface SnapshotRatingRow {
    scope: string;
    cardId: string;
    rating: number;
}

/** The frozen database layer of one event's pick lookups. */
export interface PickLayerSnapshot {
    ratings: SnapshotRatingRow[];
    capabilities: CardCapabilitiesRow[];
    archetypes: ScopedCardArchetypes[];
}

function capabilitiesWithoutRationale(
    row: CardCapabilitiesRow
): CardCapabilitiesRow {
    return {
        cardId: row.cardId,
        enabler: [...row.enabler],
        payoff: [...row.payoff],
        ...(row.comboEdges === undefined
            ? {}
            : { comboEdges: row.comboEdges.map((edge) => ({ ...edge })) }),
        reviewed: row.reviewed,
    };
}

function archetypesWithoutRationale(
    row: ScopedCardArchetypes
): ScopedCardArchetypes {
    return {
        scope: row.scope,
        cardId: row.cardId,
        archetypes: [...row.archetypes],
        reviewed: row.reviewed,
    };
}

/** The snapshot of the live rows, kept to `cardIds` (every id the event can
 *  deal, in both its printing and its canonical form): a row for a card
 *  outside the event can never be looked up by its picks, so it is dropped
 *  rather than re-read on every one. Pure. */
export function buildPickLayerSnapshot(
    ratings: readonly SnapshotRatingRow[],
    profiles: ProfileLayerRows,
    cardIds: ReadonlySet<string>
): PickLayerSnapshot {
    return {
        ratings: ratings
            .filter((row) => cardIds.has(row.cardId))
            .map(({ scope, cardId, rating }) => ({ scope, cardId, rating })),
        capabilities: profiles.capabilities
            .filter((row) => cardIds.has(row.cardId))
            .map(capabilitiesWithoutRationale),
        archetypes: profiles.archetypes
            .filter((row) => cardIds.has(row.cardId))
            .map(archetypesWithoutRationale),
    };
}

/** This event's frozen pick layer, or `null` for an event started before the
 *  snapshot existed. */
export async function loadPickLayerSnapshot(
    ctx: QueryCtx,
    eventId: Id<"limitedEvents">
): Promise<PickLayerSnapshot | null> {
    const row = await ctx.db
        .query("limitedPickSnapshots")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .unique();
    if (!row) return null;
    return {
        ratings: row.ratings,
        capabilities: snapshotCapabilities(row),
        archetypes: row.archetypes,
    };
}

/** A snapshot's Capability rows on their sides, whichever pair it was frozen
 *  with. */
function snapshotCapabilities(
    row: Doc<"limitedPickSnapshots">
): CardCapabilitiesRow[] {
    return row.capabilities.map(
        ({ provides: _p, requires: _r, enabler: _e, payoff: _o, ...rest }) => ({
            ...rest,
            ...storedCapabilitySides({
                enabler: _e,
                payoff: _o,
                provides: _p,
                requires: _r,
            }),
        })
    );
}

/** Rewrites one page of `limitedPickSnapshots` onto the Capability sides
 *  (ADR 0192 Amendment I, point 2). Idempotent: a snapshot already on its
 *  sides is skipped. A snapshot row is fat, so the walk is paged; re-run
 *  with the returned `cursor` until `isDone`:
 *  `bunx convex run --prod limitedPickSnapshotStore:migratePickSnapshotSides '{}'`. */
export const migratePickSnapshotSides = internalMutation({
    args: { cursor: v.optional(v.union(v.string(), v.null())) },
    returns: v.object({
        migrated: v.number(),
        isDone: v.boolean(),
        cursor: v.string(),
    }),
    handler: async (ctx, { cursor }) => {
        const page = await ctx.db
            .query("limitedPickSnapshots")
            .paginate({ cursor: cursor ?? null, numItems: 10 });
        let migrated = 0;
        for (const row of page.page) {
            const legacy = row.capabilities.some(
                (c) => c.provides !== undefined || c.requires !== undefined
            );
            if (!legacy) continue;
            await ctx.db.patch(row._id, {
                capabilities: snapshotCapabilities(row),
            });
            migrated++;
        }
        return {
            migrated,
            isDone: page.isDone,
            cursor: page.continueCursor,
        };
    },
});

/** Freezes `snapshot` for `eventId` — called once, from the round-0 deal.
 *  Overwrites an existing row, as `saveCubePool` does. */
export async function savePickLayerSnapshot(
    ctx: MutationCtx,
    eventId: Id<"limitedEvents">,
    snapshot: PickLayerSnapshot
): Promise<void> {
    const doc = { eventId, ...snapshot };
    const row = await ctx.db
        .query("limitedPickSnapshots")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .unique();
    if (row) {
        await ctx.db.replace(row._id, doc);
        return;
    }
    await ctx.db.insert("limitedPickSnapshots", doc);
}

/** Deletes the snapshot row of an event — for the event's own deletion,
 *  which would otherwise orphan it. A no-op when there is none. */
export async function deletePickLayerSnapshot(
    ctx: MutationCtx,
    eventId: Id<"limitedEvents">
): Promise<void> {
    const row = await ctx.db
        .query("limitedPickSnapshots")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .unique();
    if (row) await ctx.db.delete(row._id);
}
