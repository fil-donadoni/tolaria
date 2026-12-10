// The Trigger Descriptor escape census — the numbers `triggerEscapes.test.ts`
// reads (ADR 0182 §5). A ratchet, not a baseline: every escape still carries
// its own marker; these two values only make a change in the count a change
// to this file.

/**
 * How many declared escapes — narrowing predicates plus headless `matches` —
 * the expanded catalogue carries. A PR that adds one raises this number; a
 * Grammar Rule that lets a card drop one lowers it. Either way the diff
 * shows it.
 */
export const TRIGGER_ESCAPE_COUNT = 1;

/**
 * The open Grammar Gap issues an escape marker may name: one per missing
 * vocabulary item, never one per card. When an issue closes, its row leaves
 * here in the same change that removes the escapes waiting on it — a marker
 * still naming it then reds. The lane cannot ask GitHub (it is offline), so
 * this list is the record it reads.
 */
export const TRIGGER_ESCAPE_OPEN_ISSUES: readonly number[] = [
    // Event unions from two known heads: Orcish Bowmasters' "When this
    // creature enters and whenever an opponent draws a card".
    9787,
];
