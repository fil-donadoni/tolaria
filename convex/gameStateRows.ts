// The tables holding one Game's position: the hot `gameStates` row and each
// companion keyed by its game id (ADR 0179, issue #10897). Card-free on
// purpose: the cascades in `matches.ts` / `gameTable.ts` import it, and those
// modules must not reach the engine (issue #4855,
// `scripts/__tests__/convex-card-free-seam.test.ts`).

import type { GenericId } from "convex/values";
import type { GenericMutationCtx } from "convex/server";
import type { DataModel } from "./_generated/dataModel";

/** Delete every row of one Game's position: the hot row and each companion
 *  keyed by its id. The one list of those tables, for every cascade. */
export async function deleteGameStateRows(
    ctx: Pick<GenericMutationCtx<DataModel>, "db">,
    gameId: GenericId<"games">
): Promise<void> {
    for (const table of [
        "gameStates",
        "gameLibraries",
        "gameCardIds",
        "gameOutsideZones",
        "gameLifeSeries",
    ] as const) {
        const rows = await ctx.db
            .query(table)
            .withIndex("by_gameId", (q) => q.eq("gameId", gameId))
            .collect();
        for (const row of rows) await ctx.db.delete(row._id);
    }
}
