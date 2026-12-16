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
    [
        {
            // Fastbond
            cardId: "a575a9af-e1de-4a1d-91d8-440585377e4f",
            rule: "land-enters.requires",
            reason: "its trigger on a land played is the price of the extra land plays it gives: the card provides land entries and wants none from others",
        },
        {
            // Sacred Ground
            cardId: "37ae4b01-a9c1-4eec-9204-78cb2508e0df",
            rule: "lands-in-graveyard.requires",
            reason: "its trigger answers only a land an opponent's spell or ability put there, so no card of its own deck feeds it",
        },
        {
            // Deep Space 9
            cardId: "76b039c5-e0a1-410a-954b-52f304e31f7f",
            rule: "land-enters.provides",
            reason: "it puts every permanent card among the top four cards onto the battlefield: the filter names no land, and the rule reads only the ones that do",
        },
        {
            // Lich
            cardId: "4250caec-0e37-41be-9ec4-8938deb5f0d0",
            rule: "lands-in-graveyard.provides",
            reason: "the trigger that sacrifices its controller's permanents is a closure with no script beside it: no rule can read it",
        },
    ];
