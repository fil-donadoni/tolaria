// stx — blue cards (ADR 0043 colour split).
import { defineCard } from "../../types";
import { learnOps } from "../../abilities/learn";

// Test of Talents — {1}{U} Instant. "Counter target instant or sorcery spell.
// Search its controller's graveyard, hand, and library for any number of cards
// with the same name as that spell and exile them. That player shuffles, then
// draws a card for each card exiled from their hand this way."
//
// CR 701.6a — the counter; `bind` snapshots the spell's name and controller
// first (CR 608.2h), because both are unreadable once it has left the stack.
// CR 701.23a / 701.23b — "any number" is the searcher's choice in each zone,
// so each leg is a `count.min: 0` choice (the hand is looked at, as searching
// a hidden zone shows it); the graveyard leg runs AFTER the counter, so it
// includes the countered spell itself. CR 701.24a — the controller shuffles,
// then draws one card per card exiled from hand (`setSize` of that pick).
//
// hand-tail: Counter target instant or sorcery spell. Search its controller's graveyard, hand, and library for any number of cards with the same name as that spell and exile them. That player shuffles, then draws a card for each card exiled from their hand this way. (#8637)
export const testOfTalents = defineCard(() => ({
    id: "6e2b6236-b40c-430c-98b0-7940b942657a", // STX 59
    rarity: "uncommon",
    name: "Test of Talents",
    oracleText:
        "Counter target instant or sorcery spell. Search its controller's graveyard, hand, and library for any number of cards with the same name as that spell and exile them. That player shuffles, then draws a card for each card exiled from their hand this way.",
    manaCost: { generic: 1, U: 1 },
    types: ["Instant"],
    targetRequirement: {
        type: "spell",
        count: 1,
        spellTypeFilter: ["Instant", "Sorcery"],
    },
    effects: [
        {
            op: "counter",
            target: { target: 0 },
            bind: "$countered",
        },
        {
            op: "choice",
            kind: "choose-graveyard-card",
            player: "controller",
            zone: "graveyard",
            zoneOwnerId: { ref: "$countered.controller" },
            filter: { name: { ref: "$countered.name" } },
            count: { min: 0, max: 999 },
            prompt: "Exile any number of cards with that name from the graveyard",
            bind: "$fromGraveyard",
        },
        {
            op: "choice",
            kind: "choose-hand-card",
            player: "controller",
            zone: "hand",
            zoneOwnerId: { ref: "$countered.controller" },
            filter: { name: { ref: "$countered.name" } },
            count: { min: 0, max: 999 },
            prompt: "Exile any number of cards with that name from the hand",
            bind: "$fromHand",
        },
        {
            op: "choice",
            kind: "search-library",
            player: "controller",
            zone: "library",
            zoneOwnerId: { ref: "$countered.controller" },
            filter: { name: { ref: "$countered.name" } },
            count: { min: 0, max: 999 },
            prompt: "Search their library and exile any number of copies",
            bind: "$fromLibrary",
        },
        {
            op: "moveZone",
            cards: { ref: "$fromGraveyard" },
            player: { ref: "$countered.controller" },
            from: "graveyard",
            to: "exile",
        },
        {
            op: "moveZone",
            cards: { ref: "$fromHand" },
            player: { ref: "$countered.controller" },
            from: "hand",
            to: "exile",
        },
        {
            op: "moveZone",
            cards: { ref: "$fromLibrary" },
            player: { ref: "$countered.controller" },
            from: "library",
            to: "exile",
        },
        {
            op: "libraryLook",
            action: "shuffle",
            player: { ref: "$countered.controller" },
        },
        {
            op: "draw",
            player: { ref: "$countered.controller" },
            count: { setSize: { of: { ref: "$fromHand" } } },
        },
    ],
}));

// Divide by Zero — {2}{U} Instant — Lesson. "Return target spell or permanent
// with mana value 1 or greater to its owner's hand. Learn."
//
// CR 115.1 — one announced target is either a spell or a permanent
// (`spell-or-permanent`), either controller's (no `controller` key). CR 202.3 —
// the "mana value 1 or greater" clause is the cross-kind `mvFilter: { min: 1 }`,
// so a land or a token (mana value 0) is never a legal target. The return is
// the same disjunction as a bounce of either kind: `moveSpellFromStack` acts on
// a spell target and skips otherwise, `moveZone` acts on a permanent and skips
// otherwise (CR 608.2b). CR 701.48a — Learn is the shared `learnOps` ordered
// composition, run after the return, bound to its own discard answer.
//
// hand-tail: Return target spell or permanent with mana value 1 or greater to its owner's hand. (#11562)
export const divideByZero = defineCard(() => ({
    id: "1958d96e-ec44-48ab-80b1-5b01a24ac7b8", // STX 41
    rarity: "uncommon",
    name: "Divide by Zero",
    oracleText:
        "Return target spell or permanent with mana value 1 or greater to its owner's hand.\nLearn. (You may reveal a Lesson card you own from outside the game and put it into your hand, or discard a card to draw a card.)",
    manaCost: { generic: 2, U: 1 },
    types: ["Instant"],
    subtypes: ["Lesson"],
    targetRequirement: {
        type: "spell-or-permanent",
        count: 1,
        mvFilter: { min: 1 },
    },
    effects: [
        {
            op: "moveSpellFromStack",
            target: { target: 0 },
            destination: "hand",
        },
        { op: "moveZone", target: { target: 0 }, to: "hand" },
        ...learnOps("$learned"),
    ],
}));
