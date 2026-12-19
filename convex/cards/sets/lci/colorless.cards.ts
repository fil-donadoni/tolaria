// LCI — colorless cards, split by colour per ADR 0043. The registry's
// `import * as lci from "./sets/lci/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import { defineCard } from "../../types";
import { createMapTokenOp } from "../../abilities/tokens/mapToken";

// Echoing Deeps — Land — Cave (LCI). "You may have this land enter tapped as a
// copy of any land card in a graveyard" is the declarative as-enters copy
// (CR 614.1c / 707.5) drawn from every graveyard (`fromGraveyard`), optional by
// construction; `entersTappedAsCopy` taps it only when a card is chosen, so
// declining leaves the printed untapped Cave. "Except it's a Cave in addition
// to its other types" is CR 707.9b's `additionalSubtypes`.
// hand-tail: You may have this land enter tapped as a copy of any land card in a graveyard, except it's a Cave in addition to its other types. (#8614)
export const echoingDeeps = defineCard(() => ({
    id: "244c06b3-532d-426e-8bee-ee9461d092a6",
    name: "Echoing Deeps",
    rarity: "rare",
    oracleText:
        "You may have this land enter tapped as a copy of any land card in a graveyard, except it's a Cave in addition to its other types.\n{T}: Add {C}.",
    manaCost: {},
    types: ["Land"],
    subtypes: ["Cave"],
    entersWith: {
        asEnters: [
            {
                kind: "copy",
                fromGraveyard: { type: "Land" },
                entersTappedAsCopy: true,
                opts: { additionalSubtypes: ["Cave"] },
            },
        ],
    },
    activatedAbilities: [
        {
            id: "echoing-deeps-mana",
            oracleText: "{T}: Add {C}.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { C: 1 },
        },
    ],
}));

// Restless Anchorage — Land (creature land, issue #11589, parent PRD #11555).
// DSL-first (ADR 0045), no new Op: the animation is Celestial Colonnade's
// shape (`wwk/colorless.cards.ts`) — `animate` (2/3 white and blue Bird,
// Creature on top of Land, CR 205.1b / 613.1) until end of turn, "it's still a
// land" being the additive type, flying a granted keyword with the same
// duration (CR 611.2a). "Whenever this land attacks, create a Map token" is the
// Sentinel of the Nameless City shape: a self `attacks` head (CR 508.1m) over
// the shared Map token (CR 111.10).
// hand-tail: {1}{W}{U}: Until end of turn, this land becomes a 2/3 white and blue Bird creature with flying. It's still a land. (#11589)
export const restlessAnchorage = defineCard(() => ({
    id: "e3cab352-734e-454b-8b58-733165f4b3b3",
    name: "Restless Anchorage",
    rarity: "rare",
    oracleText:
        "This land enters tapped.\n{T}: Add {W} or {U}.\n{1}{W}{U}: Until end of turn, this land becomes a 2/3 white and blue Bird creature with flying. It's still a land.\nWhenever this land attacks, create a Map token.",
    manaCost: {},
    types: ["Land"],
    entersTapped: true,
    activatedAbilities: [
        {
            id: "restless-anchorage-mana",
            oracleText: "{T}: Add {W} or {U}.",
            cost: { tap: true },
            useStack: false,
            manaChoices: [{ W: 1 }, { U: 1 }],
        },
        {
            id: "restless-anchorage-animate",
            oracleText:
                "{1}{W}{U}: Until end of turn, this land becomes a 2/3 white and blue Bird creature with flying. It's still a land.",
            cost: { mana: { X: 1, W: 1, U: 1 } },
            useStack: true,
            animatesSelf: true,
            effects: [
                {
                    op: "animate",
                    target: { ref: "$source" },
                    power: 2,
                    toughness: 3,
                    subtype: "Bird",
                    // CR 613.1e / 105.3 — "a 2/3 WHITE AND BLUE Bird creature".
                    colors: ["W", "U"],
                    duration: { phase: "end-of-turn" },
                },
                {
                    op: "grantAbility",
                    target: { ref: "$source" },
                    ability: "flying",
                    duration: { phase: "end-of-turn" },
                },
            ],
        },
    ],
    triggerDescriptors: [
        {
            id: "restless-anchorage-map",
            oracleText: "Whenever this land attacks, create a Map token.",
            head: { kind: "attacks" },
            effects: [createMapTokenOp()],
        },
    ],
}));
