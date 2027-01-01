// clb — colorless cards (ADR 0043 colour split).

import { defineCard } from "../../types";

// Campfire — {1} Artifact (issue #14471, parent PRD #14456).
// "{1}, {T}: You gain 2 life." is the plain `gainLife` Op.
//
// "{2}, {T}, Exile this artifact: Put all commanders you own from the command
// zone and from your graveyard into your hand. Then shuffle your graveyard into
// your library." Tolaria has no commander (no command zone, no commander
// designation), so the first sentence moves nothing and is left out on
// purpose; the second is Feldon's Cane's composition: `moveZone`'s whole-zone
// shape (graveyard → library) then a `libraryLook` shuffle (CR 701.24).
// "Exile this artifact" is a COST (CR 118.1), `cost.exileThis`: Campfire is
// already in exile when the ability resolves, so it is not shuffled in.
// hand-tail: {2}, {T}, Exile this artifact: Put all commanders you own from the command zone and from your graveyard into your hand. Then shuffle your graveyard into your library. (#14471)
export const campfire = defineCard(() => ({
    id: "ba581225-0966-4ff0-be04-1ad11f37937f",
    rarity: "uncommon",
    name: "Campfire",
    oracleText:
        "{1}, {T}: You gain 2 life.\n{2}, {T}, Exile this artifact: Put all commanders you own from the command zone and from your graveyard into your hand. Then shuffle your graveyard into your library.",
    manaCost: { X: 1 },
    types: ["Artifact"],
    activatedAbilities: [
        {
            id: "campfire-gain-life",
            oracleText: "{1}, {T}: You gain 2 life.",
            cost: { mana: { X: 1 }, tap: true },
            useStack: true,
            effects: [{ op: "gainLife", player: "controller", amount: 2 }],
        },
        {
            id: "campfire-shuffle-graveyard",
            oracleText:
                "{2}, {T}, Exile this artifact: Put all commanders you own from the command zone and from your graveyard into your hand. Then shuffle your graveyard into your library.",
            cost: { mana: { X: 2 }, tap: true, exileThis: true },
            useStack: true,
            effects: [
                {
                    op: "moveZone",
                    player: "controller",
                    from: "graveyard",
                    to: "library",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ],
        },
    ],
}));
