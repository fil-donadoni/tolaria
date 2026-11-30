// TMT — multicolor cards, split by colour per ADR 0043. The registry's
// `import * as tmt from "./sets/tmt/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";
import { attacksTrigger } from "../../abilities/triggers/attacksTrigger";

// Raph & Mikey, Troublemakers — {5}{R/G}{R/G} 7/7 Legendary Creature — Mutant
// Ninja Turtle. Trample, haste.
// "Whenever Raph & Mikey attack, reveal cards from the top of your library
//  until you reveal a creature card. Put that card onto the battlefield tapped
//  and attacking and the rest on the bottom of your library in a random order."
//
// One `revealUntilMatch`: the creature card is the match, entering tapped and
// attacking (CR 508.4 — its controller picks the defender as it enters, since
// the effect names none); the other revealed cards go to the bottom in a
// random order (CR 401.4). A creature put onto the battlefield attacking was
// never declared as an attacker, so it does not trigger "whenever … attacks"
// abilities, its own included.
// hand-tail: Whenever {self} attack, reveal cards from the top of your library until you reveal a creature card. Put that card onto the battlefield tapped and attacking and the rest on the bottom of your library in a random order. (#10575)
export const raphAndMikeyTroublemakers = defineCard(() => ({
    id: "8795fba4-0ff3-4c04-a81c-60408608a00c",
    name: "Raph & Mikey, Troublemakers",
    rarity: "rare",
    oracleText:
        "Trample, haste\nWhenever Raph & Mikey attack, reveal cards from the top of your library until you reveal a creature card. Put that card onto the battlefield tapped and attacking and the rest on the bottom of your library in a random order.",
    manaCost: {
        X: 5,
        hybrid: [
            ["R", "G"],
            ["R", "G"],
        ],
    },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Mutant", "Ninja", "Turtle"],
    power: 7,
    toughness: 7,
    staticAbilities: ["trample", "haste"],
    triggeredAbilities: [
        attacksTrigger({
            id: "raph-and-mikey-troublemakers-attack-reveal",
            oracleText:
                "Whenever Raph & Mikey attack, reveal cards from the top of your library until you reveal a creature card. Put that card onto the battlefield tapped and attacking and the rest on the bottom of your library in a random order.",
            scope: "self",
            effects: [
                {
                    op: "revealUntilMatch",
                    player: "controller",
                    filter: { type: "Creature" },
                    match: "battlefield",
                    tapped: true,
                    attacking: true,
                    rest: "libraryBottomRandom",
                },
            ],
        }),
    ],
}));
