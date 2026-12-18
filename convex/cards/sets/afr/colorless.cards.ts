// AFR — colorless cards, split by colour per ADR 0043. The registry's
// `import * as afr from "./sets/afr/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { wardTriggerDescriptor } from "../../abilities/ward";
import { defineCard } from "../../types";

// Hall of Storm Giants — Land (creature land, issue #11585, parent PRD #11555).
// "If you control two or more other lands, this land enters tapped." is the
// compiled grammar (`entersTappedIfControlsMore`, CR 614.1d): the contrapositive
// of the fast land's clause, so the data is the same `entersTappedUnlessControls`
// upper bound — one or fewer OTHER lands keeps it untapped.
//
// DSL-first (ADR 0045), no new Op: the animation is Celestial Colonnade's
// shape — `animate` (7/7 blue Giant, Creature on top of Land, CR 205.1b / 613.1)
// until end of turn, "it's still a land" being the additive type. "With ward
// {3}" is a granted ward (CR 702.21a): the keyword string for the board plus
// the triggered half through `grantAbility { grantedTriggeredId }`, both with
// the animation's own end-of-turn duration (CR 611.2a), the ward trigger
// itself living in `triggerGrantDescriptors` (Svyelun's pairing).
// hand-tail: {5}{U}: Until end of turn, this land becomes a 7/7 blue Giant creature with ward {3}. It's still a land. (#11585)
export const hallOfStormGiants = defineCard(() => ({
    id: "bf8f052d-8840-4905-a807-9a305f4fd8f7",
    name: "Hall of Storm Giants",
    rarity: "rare",
    oracleText:
        "If you control two or more other lands, this land enters tapped.\n{T}: Add {U}.\n{5}{U}: Until end of turn, this land becomes a 7/7 blue Giant creature with ward {3}. It's still a land.",
    manaCost: {},
    types: ["Land"],
    entersTappedUnlessControls: {
        kind: "controls",
        filter: { types: ["Land"], excludeSource: true },
        atMost: 1,
    },
    activatedAbilities: [
        {
            id: "hall-of-storm-giants-mana",
            oracleText: "{T}: Add {U}.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { U: 1 },
        },
        {
            id: "hall-of-storm-giants-animate",
            oracleText:
                "{5}{U}: Until end of turn, this land becomes a 7/7 blue Giant creature with ward {3}. It's still a land.",
            cost: { mana: { X: 5, U: 1 } },
            useStack: true,
            animatesSelf: true,
            effects: [
                {
                    op: "animate",
                    target: { ref: "$source" },
                    power: 7,
                    toughness: 7,
                    subtype: "Giant",
                    // CR 613.1e / 105.3 — "a 7/7 BLUE Giant creature".
                    colors: ["U"],
                    duration: { phase: "end-of-turn" },
                },
                {
                    op: "grantAbility",
                    target: { ref: "$source" },
                    ability: "ward {3}",
                    duration: { phase: "end-of-turn" },
                },
                {
                    op: "grantAbility",
                    target: { ref: "$source" },
                    grantedTriggeredId: "hall-of-storm-giants-ward",
                    duration: { phase: "end-of-turn" },
                },
            ],
        },
    ],
    triggerGrantDescriptors: [
        wardTriggerDescriptor({
            id: "hall-of-storm-giants-ward",
            cost: { generic: 3 },
            costLabel: "{3}",
        }),
    ],
}));
