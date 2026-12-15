// The reviewed Card Capabilities rows the derivator is KNOWN to disagree with
// (ADR 0192, Decision 6). A sample passes with up to 3 of 30 precision cards
// wrong and up to 6 of 30 recall cards missed: those judgements are reviewed
// rows the derivator does not reproduce, and each is written here with its
// reason when the sample is read (`bun run capability:sample -- read`
// prints the lines).
//
// Every other disagreement reds `__tests__/reviewedRows.bot.test.ts`, and so
// does an entry here that no longer disagrees: a rule change that fixes a
// card takes its line out in the same change.

/** One reviewed row's ruled Capability the derivator does not reproduce. */
export interface KnownReviewedDisagreement {
    readonly cardId: string;
    /** `<capability>.<relation>` (`capabilityRuleKey`). */
    readonly rule: string;
    /** Why the rule is left as it is. */
    readonly reason: string;
}

export const KNOWN_REVIEWED_DISAGREEMENTS: readonly KnownReviewedDisagreement[] =
    [];
