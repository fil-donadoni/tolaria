// Which of an author's attestations of one Verdict the corpus reads (ADR 0128
// §4, as amended by issue #11395).
//
// An author can revise their word on a Verdict — its Verdict Grade, its
// accepted alternatives, its note — and the store never overwrites, so a
// revision is a NEW object beside the old one. The store therefore holds
// SEVERAL attestations per (verdict, author); every reader keeps ONE: the
// newest by `createdAt`. An attestation with no `createdAt` reads as the
// oldest. Two with the same `createdAt` (the same word stored twice, or two
// words given in one millisecond) are ordered by their canonical encoding, so
// the choice never depends on the order a listing returned them in.
//
// Pure: no store, no clock.

import { canonicalJson } from "./identity";
import type { VerdictAttestation } from "./types";

function keyOf(a: Pick<VerdictAttestation, "verdictId" | "author">): string {
    return `${a.verdictId}\n${a.author}`;
}

/** Is `a` the newer of two attestations by one author of one Verdict? */
function isNewer(a: VerdictAttestation, b: VerdictAttestation): boolean {
    const at = a.createdAt ?? Number.NEGATIVE_INFINITY;
    const bt = b.createdAt ?? Number.NEGATIVE_INFINITY;
    if (at !== bt) return at > bt;
    return canonicalJson(a) > canonicalJson(b);
}

/**
 * One item per (verdict, author): the one whose attestation is newest. Kept
 * items stay in the order they came in; `attestationOf` lets a caller carry
 * its own wrapper (an object name, say) through the choice.
 */
export function currentAttestationsOf<T>(
    items: readonly T[],
    attestationOf: (item: T) => VerdictAttestation
): T[] {
    const chosen = new Map<string, number>();
    for (let i = 0; i < items.length; i++) {
        const key = keyOf(attestationOf(items[i]));
        const held = chosen.get(key);
        if (
            held === undefined ||
            isNewer(attestationOf(items[i]), attestationOf(items[held]))
        ) {
            chosen.set(key, i);
        }
    }
    const keep = new Set(chosen.values());
    return items.filter((_, i) => keep.has(i));
}

/** `currentAttestationsOf` over bare attestations. */
export function currentAttestations<A extends VerdictAttestation>(
    attestations: readonly A[]
): A[] {
    return currentAttestationsOf(attestations, (a) => a);
}
