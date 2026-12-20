/**
 * The findings of a `cr:lint` run that the current branch introduces
 * (`cr:lint --mine`, issue #13680). `land:ready` refuses on these only: a red
 * the base already carries is Scheduled Health's, and refusing every PR over
 * it would hold the queue on somebody else's line.
 *
 * Pure: `check-cr-citations.ts` reads the tree and git into these inputs.
 */
import { entryKey, type LedgerReport } from "./cr-ledger.ts";

type Located = { file: string };

export type CrFindings<
    K extends Located = Located,
    L extends Located = Located,
    S extends Located = Located,
> = {
    unresolved: Map<string, { file: string; line: number }[]>;
    keyword: K[];
    lifePayment: L[];
    subrule: S[];
    ledger: LedgerReport;
};

export type BranchDiff = {
    /** Paths that differ from the merge-base, deletions included. */
    changed: Set<string>;
    /** Text of every line the branch removes. */
    removedLines: string[];
    /** `entryKey` of every entry the merge-base ledger records. */
    baseKeys: Set<string>;
};

export function scopeToDiff<
    K extends Located,
    L extends Located,
    S extends Located,
>(all: CrFindings<K, L, S>, diff: BranchDiff): CrFindings<K, L, S> {
    const touched = (hit: Located) => diff.changed.has(hit.file);
    const unresolved = new Map(
        [...all.unresolved]
            .map(([id, hits]) => [id, hits.filter(touched)] as const)
            .filter(([, hits]) => hits.length > 0)
    );
    return {
        unresolved,
        keyword: all.keyword.filter(touched),
        lifePayment: all.lifePayment.filter(touched),
        subrule: all.subrule.filter(touched),
        ledger: {
            ...all.ledger,
            unrecorded: all.ledger.unrecorded.filter((c) =>
                c.sites.some(touched)
            ),
            drifted: all.ledger.drifted.filter((c) => c.sites.some(touched)),
            // `grown` is measured against the base ledger: always the branch's.
            // A stale entry is the branch's when the branch wrote it, or when
            // it removed a line carrying the id.
            stale: all.ledger.stale.filter(
                (e) =>
                    !diff.baseKeys.has(entryKey(e.id, e.line)) ||
                    diff.removedLines.some((line) => line.includes(e.id))
            ),
        },
    };
}
