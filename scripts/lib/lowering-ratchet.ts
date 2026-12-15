/**
 * The pending Lowering Dispositions only shrink (ADR 0189, issue #12485).
 *
 * A state field must declare a disposition or `tsc` reds, but `inexpressible`
 * plus an issue number compiles: a PR could add a mechanic, park its field
 * and land, and the quiz's Refusals would rise with nobody owing the lowering.
 * Only the diff can tell a row that was always pending from one a PR adds.
 *
 * Read off the LOADED tables, never the source: the rows go through per-family
 * constants (`CAST_PERMISSIONS`, `TURN_STRUCTURE`), so a text diff cannot say
 * which fields a constant covers.
 *
 * Pure; `scripts/check-lowering-ratchet.ts` feeds it the two revisions.
 */

/** The module holding every disposition table. Its imports are type-only, so
 *  a copy of the merge base's revision loads from any directory. */
export const LOWERING_DISPOSITIONS_PATH = "convex/gre/loweringDispositions.ts";

/** An exported table, by its name. */
const TABLE_EXPORT = /_DISPOSITIONS$/;

export type DispositionModule = Readonly<Record<string, unknown>>;

/** Every table of a disposition module → the keys `keep` admits. */
function rowsByTable(
    module: DispositionModule,
    keep: (row: { trackedBy?: string }) => boolean
): Map<string, Set<string>> {
    const out = new Map<string, Set<string>>();
    for (const [name, table] of Object.entries(module)) {
        if (!TABLE_EXPORT.test(name)) continue;
        const rows = Object.entries(
            table as Record<string, { trackedBy?: string }>
        );
        out.set(
            name,
            new Set(rows.filter(([, row]) => keep(row)).map(([key]) => key))
        );
    }
    return out;
}

/** Every table of a disposition module → its pending (issue-tracked) keys. */
export const pendingRowsByTable = (
    module: DispositionModule
): Map<string, Set<string>> =>
    rowsByTable(module, (row) => row.trackedBy !== undefined);

/** The state fields and stack-object keys `after` declares and `before` does
 *  not, as `TABLE.key`: every new one owes a row (`tsc`), so the tables name
 *  them all. A table `before` does not hold adds no field. */
export function newStateKeys(
    before: DispositionModule,
    after: DispositionModule
): string[] {
    const was = rowsByTable(before, () => true);
    return [...rowsByTable(after, () => true)].flatMap(([table, keys]) => {
        const base = was.get(table);
        if (base === undefined) return [];
        return [...keys]
            .filter((key) => !base.has(key))
            .map((key) => `${table}.${key}`);
    });
}

export interface PendingAddition {
    table: string;
    key: string;
}

/**
 * The rows pending in `after` that were not pending in `before`, sorted. A row
 * re-pointed at another issue is not an addition; a `lowered` or `inert` row
 * turned pending is. A table `before` does not hold is a new table: its rows
 * are its own starting baseline, named in `newTables` so the reader sees them.
 */
export function pendingAdditions(
    before: DispositionModule,
    after: DispositionModule
): { added: PendingAddition[]; newTables: string[] } {
    const was = pendingRowsByTable(before);
    const added: PendingAddition[] = [];
    const newTables: string[] = [];
    for (const [table, keys] of pendingRowsByTable(after)) {
        const base = was.get(table);
        if (base === undefined) {
            newTables.push(table);
            continue;
        }
        for (const key of [...keys].sort()) {
            if (!base.has(key)) added.push({ table, key });
        }
    }
    return { added, newTables };
}
