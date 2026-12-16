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
            // Lich
            cardId: "4250caec-0e37-41be-9ec4-8938deb5f0d0",
            rule: "lands-in-graveyard.provides",
            reason: "the trigger that sacrifices its controller's permanents is a closure with no script beside it: no rule can read it",
        },
        {
            // Winds of Abandon
            cardId: "3bb17913-fe4d-4acd-9b75-71f5a90f898b",
            rule: "land-enters.provides",
            reason: "the land enters under an opponent's control: the rule reads a pick made by each player of a loop as its controller's own, and this loop's body acts only for the controllers of the exiled creatures, who are opponents",
        },
        {
            // Season of the Burrow
            cardId: "33bf9c60-4e58-48a4-8e53-abef7ab3b671",
            rule: "land-enters.provides",
            reason: "the permanent card it returns from the graveyard is the target of one mode, and the rule reads a site's own targets, not a mode's",
        },
        {
            // Sevinne's Reclamation
            cardId: "7e68f4df-88ce-4e09-a03c-7edf40bff167",
            rule: "land-enters.provides",
            reason: "its body is a closure with no script beside it: no rule can read it",
        },
        {
            // Dack Fayden
            cardId: "3fcb7810-1054-4001-855c-6e17939b3d3f",
            rule: "lands-in-graveyard.provides",
            reason: "a target player draws and discards: the rule refuses a discard asked of a target player, though its controller may be the target",
        },
        {
            // Evanescent Intellect
            cardId: "d38cfe97-77b3-4423-95ac-88eb850cf854",
            rule: "lands-in-graveyard.provides",
            reason: "the mill is the effect of an ability it grants: the rule reads the costs of a granted ability, not what it does",
        },
        {
            // Fast // Furious
            cardId: "5b209759-6215-49e8-a6a0-a6c94040adb2",
            rule: "lands-in-graveyard.provides",
            reason: "the discard is on one half of a split card, and a half is not a site the rule reads",
        },
        {
            // Recall
            cardId: "33296718-0625-4422-a65c-b21cf99c52ec",
            rule: "lands-in-graveyard.provides",
            reason: "its body is a closure with no script beside it: no rule can read it",
        },
        {
            // Tamiyo, Collector of Tales
            cardId: "76776b24-a2e1-4590-88e7-8a421baf2fc4",
            rule: "lands-in-graveyard.provides",
            reason: "the rest of the cards it reveals goes to the graveyard through `digMatchingToHand`, an Op the mill read does not list",
        },
    ];
