// wth — green cards (ADR 0043 colour split).
import { defineCard } from "../../types";

// Gaea's Blessing — {1}{G} Sorcery (the library→graveyard zone-change
// trigger). Oracle (three clauses):
//   1. "Target player shuffles up to three target cards from their graveyard
//      into their library." — the Krosan Reclamation composition (jud/green):
//      the player and up to three cards from THAT player's graveyard are
//      announced targets (CR 601.2c, `zoneOwnerOfPriorPlayerTarget`), each
//      still-legal card moves graveyard→library, then a trailing `libraryLook`
//      shuffle (CR 701.24) randomizes that player's library.
//   2. "Draw a card." — the resolving controller draws (CR 121.1).
//   3. "When this card is put into your graveyard from your library, shuffle
//      your graveyard into your library." — the `library-to-graveyard` head: it
//      functions from the graveyard (CR 113.6k) and fires on this card's own
//      trip there, a mill (CR 701.17a) or any other library→graveyard move.
//      It shuffles the OWNER's whole graveyard back into their library.
//
// Clause 3 is `moveZone`'s whole-zone shape (graveyard → library, issue
// #1279) + a `libraryLook` shuffle — Feldon's Cane's composition
// (atq/colorless). Both Ops name `{ ref: "$event.ownerId" }`: a card in
// a graveyard has no controller, so "your" is its owner (CR 109.5), whoever
// caused the move. CR 113.8 makes that owner the trigger's controller too, but
// the engine copies the trigger's controller from the source's `controllerId`,
// which a card cast by a non-owner can still carry, so the event is the field
// to read.
export const gaeasBlessing = defineCard(() => ({
    id: "ee83d511-57e0-40fb-a4db-62f6c2c39888",
    rarity: "uncommon",
    name: "Gaea's Blessing",
    oracleText:
        "Target player shuffles up to three target cards from their graveyard into their library.\nDraw a card.\nWhen this card is put into your graveyard from your library, shuffle your graveyard into your library.",
    manaCost: { X: 1, G: 1 },
    types: ["Sorcery"],
    targetRequirement: { type: "player", count: 1 },
    additionalTargetRequirements: [
        {
            type: "card",
            count: { min: 0, max: 3 },
            zone: "graveyard",
            controller: "any",
            zoneOwnerOfPriorPlayerTarget: true,
        },
    ],
    effects: [
        {
            op: "forEach",
            select: { set: "targets", zone: "graveyard" },
            effects: [
                {
                    op: "moveZone",
                    target: { ref: "$each" },
                    from: "graveyard",
                    to: "library",
                },
            ],
        },
        { op: "libraryLook", action: "shuffle", player: { target: 0 } },
        { op: "draw", player: "controller", count: 1 },
    ],
    triggerDescriptors: [
        {
            id: "gaeas-blessing-mill-shuffle",
            oracleText:
                "When this card is put into your graveyard from your library, shuffle your graveyard into your library.",
            head: { kind: "library-to-graveyard" },
            // CR 701.24 — shuffle the OWNER's graveyard into their library:
            // Feldon's Cane's composition (atq/colorless.cards.ts), aimed at the
            // moved card's owner read off the firing event.
            effects: [
                {
                    op: "moveZone",
                    player: { ref: "$event.ownerId" },
                    from: "graveyard",
                    to: "library",
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: { ref: "$event.ownerId" },
                },
            ],
        },
    ],
}));
