// FIN — green cards, split by colour per ADR 0043. The registry's
// `import * as fin from "./sets/fin/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";
import { enteredTrigger } from "../../abilities/triggers/enteredTrigger";

// Town Greeter — {1}{G} Creature — Human Citizen 1/1 (FIN, common).
// "When this creature enters, mill four cards. You may put a land card from
// among them into your hand. If you put a Town card into your hand this way,
// you gain 2 life."
//
//  - CR 701.17a — a real mill: `mill` puts the top four cards into the
//    graveyard as a keyword action, so a "whenever you mill" watcher sees it.
//    A short library mills as many as possible (CR 701.17b).
//  - "from among them" — `mill`'s `bindAll` records exactly the cards this
//    trigger milled; the optional `choice` is scoped to them through
//    `candidates`, so a land already in the graveyard is never offered.
//  - CR 205.3i — Town is a land type. The gate reads the picked card where it
//    now sits (the hand), so a declined pick or a non-Town land gains nothing.
//
// hand-tail: When this creature enters, mill four cards. You may put a land card from among them into your hand. If you put a Town card into your hand this way, you gain 2 life. (#3495)
export const townGreeter = defineCard(() => ({
    id: "49cd4efa-4df4-4257-9a42-60330f7781e2",
    name: "Town Greeter",
    rarity: "common",
    oracleText:
        "When this creature enters, mill four cards. You may put a land card from among them into your hand. If you put a Town card into your hand this way, you gain 2 life. (To mill four cards, a player puts the top four cards of their library into their graveyard.)",
    manaCost: { X: 1, G: 1 },
    types: ["Creature"],
    subtypes: ["Human", "Citizen"],
    power: 1,
    toughness: 1,
    triggeredAbilities: [
        enteredTrigger({
            id: "town-greeter-etb-mill",
            oracleText:
                "When this creature enters, mill four cards. You may put a land card from among them into your hand. If you put a Town card into your hand this way, you gain 2 life.",
            scope: "self",
            effects: [
                {
                    op: "mill",
                    player: "controller",
                    count: 4,
                    bindAll: "$milled",
                },
                {
                    op: "choice",
                    kind: "choose-graveyard-card",
                    player: "controller",
                    zone: "graveyard",
                    candidates: [{ ref: "$milled" }],
                    filter: { type: "Land" },
                    count: { min: 0, max: 1 },
                    prompt: "You may put a land card from among the milled cards into your hand.",
                    bind: "$land",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$land" },
                    player: "controller",
                    from: "graveyard",
                    to: "hand",
                },
                {
                    op: "if",
                    predicate: {
                        picksMatchFilter: { ref: "$land" },
                        player: "controller",
                        zone: "hand",
                        filter: { subtype: "Town" },
                    },
                    then: [{ op: "gainLife", player: "controller", amount: 2 }],
                },
            ],
        }),
    ],
}));
