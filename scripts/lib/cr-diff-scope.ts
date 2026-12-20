/**
 * The findings of a `cr:lint` run that the current branch introduces
 * (`cr:lint --mine`, issue #13680). `land:ready` refuses on these only: a red
 * the base already carries is Scheduled Health's, and refusing every PR over
 * it would hold the queue on somebody else's line.
 *
 * Introduced = the findings of the branch's tree minus the findings of the
 * merge-base's. No diff is read: a citation the branch opens without touching
 * its file (a dropped ledger entry, a newer CR) is absent at the base and
 * stays, and one it inherits in a file it edits is present there and goes.
 *
 * Pure: `check-cr-citations.ts` scans both trees into these inputs.
 */
import { entryKey, type LedgerReport, type OpenCitation } from "./cr-ledger.ts";

type Line = { file: string; text: string };

export type CrFindings<
    K extends Line = Line,
    L extends Line = Line,
    S extends Line = Line,
> = {
    unresolved: Map<string, { file: string; line: number }[]>;
    keyword: K[];
    lifePayment: L[];
    subrule: S[];
    ledger: LedgerReport;
};

/** `head` items `base` does not account for, one base item per head item. */
function added<T>(head: T[], base: T[], key: (item: T) => string): T[] {
    const left = new Map<string, number>();
    for (const item of base)
        left.set(key(item), (left.get(key(item)) ?? 0) + 1);
    return head.filter((item) => {
        const count = left.get(key(item)) ?? 0;
        left.set(key(item), count - 1);
        return count <= 0;
    });
}

/** By text, never by line number: an edit above must not rename a finding. */
const lineKey = (hit: Line) => `${hit.file}\n${hit.text.trim()}`;

/** Open citations with more sites than the base has open under the same key. */
function addedOpen(head: OpenCitation[], base: OpenCitation[]): OpenCitation[] {
    const sites = new Map(
        base.map((c) => [entryKey(c.id, c.line), c.sites.length])
    );
    return head.filter(
        (c) => c.sites.length > (sites.get(entryKey(c.id, c.line)) ?? 0)
    );
}

export function introducedFindings<
    K extends Line,
    L extends Line,
    S extends Line,
>(head: CrFindings<K, L, S>, base: CrFindings<K, L, S>): CrFindings<K, L, S> {
    const unresolved = new Map(
        [...head.unresolved]
            .map(
                ([id, hits]) =>
                    [
                        id,
                        added(
                            hits,
                            base.unresolved.get(id) ?? [],
                            (h) => h.file
                        ),
                    ] as const
            )
            .filter(([, hits]) => hits.length > 0)
    );
    return {
        unresolved,
        keyword: added(head.keyword, base.keyword, lineKey),
        lifePayment: added(head.lifePayment, base.lifePayment, lineKey),
        subrule: added(head.subrule, base.subrule, lineKey),
        ledger: {
            ...head.ledger,
            unrecorded: addedOpen(
                head.ledger.unrecorded,
                base.ledger.unrecorded
            ),
            drifted: addedOpen(head.ledger.drifted, base.ledger.drifted),
            // `grown` is measured against the base ledger: always the branch's.
            stale: added(
                head.ledger.stale,
                base.ledger.stale,
                (e) => `${entryKey(e.id, e.line)}\n${e.sites}`
            ),
        },
    };
}
