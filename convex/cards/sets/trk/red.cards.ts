// TRK — red cards, split by colour per ADR 0043. The registry's
// `import * as trk from "./sets/trk/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2).

import { defineCard } from "../../types";

// Q, Stacking the Deck — {2}{R}{R} Legendary Creature — Q (TRK, issue #14022,
// Vintage Cube).
//   - "When Q enters, shuffle your library, then exile cards from the top of
//     your library until you exile a nonland card." — `libraryLook` shuffle,
//     then `revealUntilMatch` (`match`/`rest` both `"exile"`, every card of the
//     pile stays exiled, lands included).
//   - "That nonland card gains '…'" — an INDEFINITE `grantAbility` of the
//     `grantTemplates[]` entry below onto the bound exiled card (CR 611.2c: the
//     effect comes from a resolving ability, so it does not end with Q). It
//     lasts as long as the card stays exiled (CR 400.7 — a card that leaves
//     exile is a new object).
//   - The granted ability is `activateFromExile` ("only if this card is
//     exiled", CR 113.6) + `controllerTurnOnly` ("only during your turn"), its
//     cost is the `discardFilter` leg in its exile form ("Exile a card from
//     your hand", CR 701.13), and its body is `castDuringResolution` with
//     `asCopy` (CR 707.12 / 112.2a: create a copy of the card, cast it).
// hand-tail: When {self} enters, shuffle your library, then exile cards from the top of your library until you exile a nonland card. That nonland card gains "Exile a card from your hand: Create a copy of this card. You may cast the copy. Activate only during your turn and only if this card is exiled." (#14022)
export const qStackingTheDeck = defineCard(() => ({
    id: "dcbe34db-0065-4960-92b8-3ea1d336e803", // TRK 165
    name: "Q, Stacking the Deck",
    rarity: "mythic",
    oracleText:
        'When Q enters, shuffle your library, then exile cards from the top of your library until you exile a nonland card. That nonland card gains "Exile a card from your hand: Create a copy of this card. You may cast the copy. Activate only during your turn and only if this card is exiled."',
    manaCost: { X: 2, R: 2 },
    supertypes: ["Legendary"],
    types: ["Creature"],
    subtypes: ["Q"],
    power: 4,
    toughness: 4,
    triggerDescriptors: [
        {
            id: "q-stacking-the-deck-etb",
            oracleText:
                'When Q enters, shuffle your library, then exile cards from the top of your library until you exile a nonland card. That nonland card gains "Exile a card from your hand: Create a copy of this card. You may cast the copy. Activate only during your turn and only if this card is exiled."',
            head: { kind: "entered", scope: "self" },
            effects: [
                { op: "libraryLook", action: "shuffle", player: "controller" },
                {
                    op: "revealUntilMatch",
                    player: "controller",
                    filter: { excludeType: "Land" },
                    match: "exile",
                    rest: "exile",
                    bind: "$qHit",
                },
                {
                    op: "grantAbility",
                    target: { ref: "$qHit" },
                    grantedActivatedId: "q-stacking-the-deck-copy",
                },
            ],
        },
    ],
    grantTemplates: [
        {
            id: "q-stacking-the-deck-copy",
            oracleText:
                "Exile a card from your hand: Create a copy of this card. You may cast the copy. Activate only during your turn and only if this card is exiled.",
            cost: { discardFilter: { filter: {}, count: 1, action: "exile" } },
            useStack: true,
            activateFromExile: true,
            controllerTurnOnly: true,
            effects: [
                {
                    op: "castDuringResolution",
                    player: "controller",
                    card: { thisCard: true },
                    source: "exile",
                    asCopy: true,
                },
            ],
        },
    ],
}));
