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
    /** `<goal>.<relation>` (`capabilityRuleKey`). */
    readonly rule: string;
    /** Why the rule is left as it is. */
    readonly reason: string;
}

export const KNOWN_REVIEWED_DISAGREEMENTS: readonly KnownReviewedDisagreement[] =
    [
        {
            // Fastbond
            cardId: "a575a9af-e1de-4a1d-91d8-440585377e4f",
            rule: "land-enters.payoff",
            reason: "its trigger on a land played is the price of the extra land plays it gives: the card enables land entries and wants none from others",
        },
        {
            // Sacred Ground
            cardId: "37ae4b01-a9c1-4eec-9204-78cb2508e0df",
            rule: "in-graveyard.land.payoff",
            reason: "its trigger answers only a land an opponent's spell or ability put there, so no card of its own deck feeds it",
        },
        {
            // Winds of Abandon
            cardId: "3bb17913-fe4d-4acd-9b75-71f5a90f898b",
            rule: "land-enters.enabler",
            reason: "the land enters under an opponent's control: the rule reads a pick made by each player of a loop as its controller's own, and this loop's body acts only for the controllers of the exiled creatures, who are opponents",
        },
        {
            // Dryad's Revival
            cardId: "5c0aa3eb-0aa8-42da-b437-a3f336df585d",
            rule: "in-graveyard.payoff",
            reason: "it takes a card of its controller's graveyard back to hand, as Regrowth does: the answer reads as a slip, put to the owner",
        },
        {
            // Grist, the Hunger Tide
            cardId: "69af2825-18c2-4463-b6ba-42eaa070ccc1",
            rule: "in-graveyard.payoff",
            reason: "its last ability counts the creature cards in its controller's graveyard, which the rule reads as it reads any count there",
        },
        {
            // Currency Converter
            cardId: "187b6719-e5ed-4615-a00b-3313ceca055b",
            rule: "in-graveyard.payoff",
            reason: "the trigger that exiles the discarded card is a closure with no script beside it: no rule can read it",
        },
        {
            // Forgotten Lore
            cardId: "fb01dd39-a957-4c1a-86cf-f31a699a154a",
            rule: "in-graveyard.payoff",
            reason: "its body is a closure with no script beside it: no rule can read it",
        },
        {
            // Mind Bomb
            cardId: "0ee810a5-f0f9-4b73-8194-3d1344784050",
            rule: "in-graveyard.enabler",
            reason: "its body is a closure with no script beside it: no rule can read it",
        },
        {
            // Raven's Crime
            cardId: "7ced5797-5de0-43ca-9dc9-e48912333a70",
            rule: "discard.enabler",
            reason: "its retrace discards a land card of its controller's to cast it from the graveyard, the discard the owner counts on every other retrace card: the judgement weighed the target player's discard, aimed at an opponent",
        },
        {
            // Mind Bomb
            cardId: "0ee810a5-f0f9-4b73-8194-3d1344784050",
            rule: "discard.enabler",
            reason: "its body is a closure with no script beside it: no rule can read it",
        },
        {
            // Transmute Artifact
            cardId: "6eab6765-eba3-4844-81ca-ae37a6e903df",
            rule: "cheat.enabler",
            reason: "a found artifact above the sacrificed one's mana value enters only if the difference is paid, so the card is tutored at its price: the rule reads a ceiling off the pick's filter alone, and a bound set by the card sacrificed is none there",
        },
        {
            // Oath of Lim-Dûl
            cardId: "f16df768-06de-43a0-b548-44fb0887490b",
            rule: "in-graveyard.enabler",
            reason: "the trigger that asks for a discard is a closure, and a sketch of it would price the card below its floor: no rule can read it",
        },
        {
            // Oath of Lim-Dûl
            cardId: "f16df768-06de-43a0-b548-44fb0887490b",
            rule: "discard.enabler",
            reason: "the trigger that asks for a discard is a closure, and a sketch of it would price the card below its floor: no rule can read it",
        },
        {
            // Skeletal Vampire
            cardId: "69251d44-3038-4b64-ab78-fc87f0406ba2",
            rule: "in-graveyard.enabler",
            reason: "its cost sacrifices a Bat, the token type it makes: the rule reads the filter, and a Bat card would pass it",
        },
        {
            // Necropotence
            cardId: "54d7a0c1-efb4-4a8d-ad92-a96d43835052",
            rule: "discard.payoff",
            reason: "its trigger on a discard exiles the card, a drawback: the rule reads the trigger, not what it is worth",
        },
        {
            // Moonshadow
            cardId: "2573e694-eaa0-42ca-b470-2ab507cbcec1",
            rule: "discard.payoff",
            reason: "its trigger watches a card going to the graveyard from anywhere, a discard among the ways: the rule reads triggers on the discard itself",
        },
        {
            // Seasoned Cryomancer
            cardId: "51d86875-420d-4e82-b69c-4feeb99c9428",
            rule: "discard.payoff",
            reason: "it is paid by the discard its own ability makes, never by another card's",
        },
        {
            // Valgavoth, Terror Eater
            cardId: "7740ff55-67bb-409e-90f7-2c2c8b8c770a",
            rule: "cheat.enabler",
            reason: "it lets cards it exiled be played for life, with no Op putting one onto the battlefield",
        },
        {
            // Demonic Hordes
            cardId: "6c9bb8b1-fb79-4b99-ba09-c6e6c860de50",
            rule: "in-graveyard.land.enabler",
            reason: "answered no under the limit that left out a land an opponent picks; the owner overruled that limit on 2026-12-17 (ADR 0192 Amendment IV) and answered the family's question yes",
        },
        {
            // Dwarven Landslide
            cardId: "48ab243e-d08d-4ece-9725-4bb5f67b1c92",
            rule: "in-graveyard.enabler",
            reason: "the owner answered no for a land sacrificed as a kicker cost, which the rule counts as every other cost its controller pays: kept unless issue #13235 finds a reason to drop kicker sacrifices",
        },
        {
            // Volrath's Shapeshifter
            cardId: "ec89ee13-34ef-41c8-8fe4-0a6b21df2032",
            rule: "in-graveyard.payoff",
            reason: "it takes the text of the creature card on top of its controller's graveyard through `fullText`, a field the payoff rule does not read; one card in a passing sample",
        },
    ];
