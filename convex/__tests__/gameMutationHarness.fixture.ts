// Shared stub `MutationCtx` for driving REGISTERED `game.ts` mutation
// `_handler`s directly against an in-memory document store (issue #1779
// review findings 2-6). Same harness discipline as `seatOwnership.test.ts` /
// `limitedPairingMatch.test.ts`: this project has no convex-test harness, so
// the established seam for `game.ts` integration coverage is a stub
// `MutationCtx` over a `Map`, driving the mutation's own `_handler` — NOT a
// hand-rolled reimplementation of the mutation's loop body (the gap the
// review flagged: a reimplementation can silently diverge from what's
// actually deployed and never drives `saveGameState`, so the seq-bump / no-
// partial-write contract goes untested).
import { getFunctionName, type FunctionReference } from "convex/server";
import type { MutationCtx } from "../_generated/server";
import type { GameState } from "../gre/state";
import {
    expandState,
    type CompactLibraries,
    type CompactOutsideGame,
} from "../gre/serialize";

export type Row = Record<string, unknown>;

export interface MutationStub {
    ctx: MutationCtx;
    /** Read back a seeded/mutated document by id. */
    doc: (id: string) => Row;
    /** Every persisted row of `name`, in insertion order — for a table whose
     *  row ids the handler mints (`gameTicks`), where `doc(id)` cannot ask. */
    table: (name: string) => Row[];
    /** Every `ctx.db.get(id)`, in order.
     *
     *  For assertions about the READ SET rather than the result: a handler
     *  that reads a document it does not need still returns the right answer,
     *  and in Convex that extra read is billed by the WHOLE document and puts
     *  the reader in that document's invalidation path. Nothing result-shaped
     *  can see it. */
    gets: string[];
    /** The table of every `ctx.db.query(table)`, in order — the read set of
     *  the indexed reads, as `gets` is of the point reads. */
    queried: string[];
    /** Every `ctx.db.patch` / `ctx.db.insert`, in order — `table` is set only
     *  for an insert.
     *
     *  The PERSISTED-VERSION count (issue #3475): `saveGameState` is the sole
     *  writer of `gameStates` and bumps `seq` on every one of its writes, so
     *  the number of writes addressed at a game's row IS the number of
     *  document versions that declaration cost. Nothing result-shaped can see
     *  that — a handler persisting eight versions and one persisting one end
     *  at the identical state. */
    writes: { id: string; table?: string }[];
    /** Every `ctx.db.delete(id)`, in order — kept apart from `writes`, whose
     *  count is the persisted-version count above. */
    deletes: string[];
    /** Convenience accessor for the single `gameStates` row every scenario
     *  here seeds as `gs-1`. */
    state: () => GameState;
    /** The `gs-1` row and its library companion (ADR 0179), as persisted —
     *  the seeds that carry a saved position into another stub ctx. */
    savedRows: () => Row[];
    /** Every `ctx.scheduler.runAfter`, in order — `name` is the scheduled
     *  function's `getFunctionName` (`"botLiveness:checkDeadline"`). Nothing
     *  runs: a test that wants the job drives its handler itself. */
    scheduled: { delayMs: number; name: string; args: unknown }[];
    /** A ctx over the SAME document store, authenticated as another user —
     *  for a flow two players drive in turn (a 2-player Match). */
    asUser: (userId: string | null) => MutationCtx;
}

/** The companion tables of a saved `gameStates` row (ADR 0179, issue
 *  #10897). */
const COMPANION_TABLES = [
    "gameLibraries",
    "gameCardIds",
    "gameOutsideZones",
    "gameLifeSeries",
] as const;

/** One companion row of a saved `gameStates` row, among `rows` —
 *  `undefined` for an older document format or a never-saved seed. */
function companionOf(
    rows: Iterable<Row>,
    row: Row,
    table: (typeof COMPANION_TABLES)[number]
): Row | undefined {
    return [...rows].find(
        (d) => d.__table === table && d.gameId === row.gameId
    );
}

/** A persisted `gameStates` row expanded the way `getLatestGameState` does
 *  it: a saved position is a SPLIT document, the hot row joined with the
 *  game's companions found among `rows`. */
export function expandSavedState(rows: Iterable<Row>, row: Row): GameState {
    const all = [...rows];
    return expandState(
        row.state as Record<string, unknown>,
        companionOf(all, row, "gameLibraries")?.payload as
            | CompactLibraries
            | undefined,
        {
            cardIds: companionOf(all, row, "gameCardIds")?.ids as
                | string[]
                | undefined,
            outsideGame: companionOf(all, row, "gameOutsideZones")?.payload as
                | CompactOutsideGame
                | undefined,
            lifeSeries: companionOf(all, row, "gameLifeSeries")?.series as
                | number[]
                | undefined,
        }
    );
}

function savedRows(rows: Iterable<Row>, row: Row): Row[] {
    const all = [...rows];
    return [
        { ...row },
        ...COMPANION_TABLES.flatMap((table) => {
            const companion = companionOf(all, row, table);
            return companion ? [{ ...companion }] : [];
        }),
    ];
}

/** A stub `MutationCtx`, authenticated as `userId` (or unauthenticated when
 *  `userId` is `null`), over an in-memory document store seeded with
 *  `seeds`. The ONE stub the `game.ts` integration suites share: a private
 *  copy drifts from the query surface the handlers use (issue #9988 —
 *  four copies without `unique()` went red at once). */
export function makeMutationCtx(
    userId: string | null,
    seeds: Row[]
): MutationStub {
    const docs = new Map<string, Row>();
    for (const seed of seeds) docs.set(seed._id as string, { ...seed });
    const gets: string[] = [];
    const queried: string[] = [];
    const writes: { id: string; table?: string }[] = [];
    const deletes: string[] = [];
    const scheduled: MutationStub["scheduled"] = [];
    const authAs = (who: string | null) => ({
        getUserIdentity: async () =>
            who === null ? null : { subject: `${who}|session1` },
    });

    const scheduler = {
        runAfter: async (
            delayMs: number,
            fn: FunctionReference<"mutation" | "action", "internal">,
            args: unknown
        ) => {
            scheduled.push({ delayMs, name: getFunctionName(fn), args });
            return undefined;
        },
    };

    const ctx = {
        auth: authAs(userId),
        db: {
            // Real Convex checks the id's table; here an id is valid for a
            // table when that table holds a row with it.
            normalizeId: (table: string, id: string) =>
                docs.get(id)?.__table === table ? id : null,
            get: async (id: string) => {
                gets.push(id);
                return docs.get(id) ?? null;
            },
            insert: async (table: string, doc: Row) => {
                const id = `${table}-${docs.size + 1}`;
                docs.set(id, { ...doc, _id: id, __table: table });
                writes.push({ id, table });
                return id;
            },
            patch: async (id: string, patch: Row) => {
                docs.set(id, { ...docs.get(id), ...patch });
                writes.push({ id });
            },
            // A WHOLE-document replace: every field the new value does not
            // name is gone afterwards, which is the property a handler that
            // slims a row depends on (`verdicts.markStored`).
            replace: async (id: string, value: Row) => {
                const table = docs.get(id)?.__table;
                docs.set(id, { ...value, _id: id, __table: table });
                writes.push({ id });
            },
            delete: async (id: string) => {
                docs.delete(id);
                deletes.push(id);
            },
            query: (table: string) => {
                queried.push(table);
                return queryTable(table);
            },
        },
        scheduler,
    };
    function queryTable(table: string) {
        return {
            // A FULL SCAN — `.query(table).collect()` with no index, which
            // is what a small admin-facing listing does. Kept beside
            // `withIndex` rather than in place of it: the two read
            // differently in a handler and a stub that answered both the
            // same way would hide an index that does not exist.
            collect: async () =>
                [...docs.values()].filter((d) => d.__table === table),
            order: () => ({
                collect: async () =>
                    [...docs.values()].filter((d) => d.__table === table),
            }),
            withIndex: (_name: string, fn?: (q: unknown) => unknown) => {
                const eqs: [string, unknown][] = [];
                const builder = {
                    eq: (field: string, value: unknown) => {
                        eqs.push([field, value]);
                        return builder;
                    },
                };
                fn?.(builder);
                const rows = [...docs.values()].filter(
                    (d) =>
                        d.__table === table && eqs.every(([f, v]) => d[f] === v)
                );
                // `.order(...)` returns the same row set: the stub has no
                // index ordering to apply, so a handler that orders
                // explicitly is exercised for its READ, not its sort (that
                // is the database's job). `collect` is here so such a
                // handler runs at all.
                const ordered = {
                    first: async () => rows[0] ?? null,
                    collect: async () => rows,
                };
                return {
                    collect: async () => rows,
                    take: async (n: number) => rows.slice(0, n),
                    first: async () => rows[0] ?? null,
                    // Convex's `unique()`: at most one row, else it throws.
                    unique: async () => {
                        if (rows.length > 1)
                            throw new Error(
                                `unique() matched ${rows.length} ${table} rows`
                            );
                        return rows[0] ?? null;
                    },
                    order: () => ordered,
                };
            },
        };
    }
    return {
        ctx: ctx as unknown as MutationCtx,
        doc: (id) => docs.get(id)!,
        table: (name) => [...docs.values()].filter((d) => d.__table === name),
        gets,
        queried,
        writes,
        deletes,
        scheduled,
        // `saveGameState` persists the COMPACT form (`compactState`) — read
        // it back the same way the mutation's own `getLatestGameState` does
        // (`expandState`), or fields the compactor drops when falsy/default
        // (e.g. `isTapped: false`) read back as `undefined` instead of their
        // real default. `expandState` round-trips a never-compacted fixture
        // fine too (falls back to the card registry for anything absent),
        // so this is safe to call both before and after a mutation runs.
        // A saved position is a SPLIT document (ADR 0179): the hot row plus
        // the game's `gameLibraries` companion, joined here the way
        // `getLatestGameState` joins them.
        state: () => expandSavedState(docs.values(), docs.get("gs-1")!),
        savedRows: () => savedRows(docs.values(), docs.get("gs-1")!),
        asUser: (who) =>
            ({ ...ctx, auth: authAs(who) }) as unknown as MutationCtx,
    };
}

/** The registered-mutation shape (`convex/server`'s `mutation()` wrapper) —
 *  same cast `seatOwnership.test.ts` uses to reach `_handler` directly. */
export type Handler<A, R> = {
    _handler: (ctx: MutationCtx, args: A) => Promise<R>;
};

/** Drive a registered `game.ts` mutation's `_handler` against a stub ctx. */
export function runMutation<A, R>(
    fn: unknown,
    ctx: MutationCtx,
    args: A
): Promise<R> {
    return (fn as Handler<A, R>)._handler(ctx, args);
}

/** A minimal `gameStates` row seed — the only table these mutations read
 *  (`getLatestGameState`) or write (`saveGameState`); no `games` row lookup
 *  is on the `tapForPayment` / `selectTargets` path. */
export function gameStateSeed(state: GameState, seq = 1): Row {
    return {
        _id: "gs-1",
        __table: "gameStates",
        gameId: "game-1",
        seq,
        state,
        updatedAt: 0,
    };
}
