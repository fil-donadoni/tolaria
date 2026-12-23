// SPM — white cards, split by colour per ADR 0043. The registry's
// `import * as spm from "./sets/spm/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";

// Spectacular Spider-Man — {1}{W} Legendary Creature — Spider Human Hero, 3/2
// (SPM, Pioneer Abzan Greasefang, issue #11600). "Flash / {1}: Spectacular
// Spider-Man gains flying until end of turn. / {1}, Sacrifice Spectacular
// Spider-Man: Creatures you control gain hexproof and indestructible until end of turn."
//
// Authored DSL-first (ADR 0045) out of shipped Ops. Flash is a
// `staticAbilities` keyword (CR 702.8a). The first activation is a
// `grantAbility` of flying (CR 702.9a) on `$source`, lasting until end of
// turn (CR 611.2a). The second pays the loss of THIS source as part of its
// cost (`cost.sacrifice`, CR 602.1a), then sweeps `grantAbility` of hexproof
// (CR 702.11a) over the creatures its controller controls. The other grant
// (CR 702.12a) rides alongside it. Each sweep is a `forEach` over the
// battlefield set, fixed when the ability resolves (CR 611.2c). The source is
// already in the graveyard by then, so it is not among them.
//
// hand-tail: {1}, Sacrifice {self}: Creatures you control gain hexproof and indestructible until end of turn. (#11600)
export const spectacularSpiderMan = defineCard(() => ({
    id: "32bff506-efc0-42ef-8286-ed939bf853d7",
    name: "Spectacular Spider-Man",
    rarity: "rare",
    oracleText:
        "Flash\n{1}: Spectacular Spider-Man gains flying until end of turn.\n{1}, Sacrifice Spectacular Spider-Man: Creatures you control gain hexproof and indestructible until end of turn.",
    manaCost: { X: 1, W: 1 },
    supertypes: ["Legendary"],
    types: ["Creature"],
    subtypes: ["Spider", "Human", "Hero"],
    power: 3,
    toughness: 2,
    staticAbilities: ["flash"],
    activatedAbilities: [
        {
            id: "spectacular-spider-man-flying",
            oracleText:
                "{1}: Spectacular Spider-Man gains flying until end of turn.",
            cost: { mana: { X: 1 } },
            useStack: true,
            effects: [
                {
                    op: "grantAbility",
                    ability: "flying",
                    target: { ref: "$source" },
                    duration: { phase: "end-of-turn" },
                },
            ],
        },
        {
            id: "spectacular-spider-man-protect",
            oracleText:
                "{1}, Sacrifice Spectacular Spider-Man: Creatures you control gain hexproof and indestructible until end of turn.",
            cost: { mana: { X: 1 }, sacrifice: true },
            useStack: true,
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        controller: "controller",
                        filter: { type: "Creature" },
                    },
                    effects: [
                        {
                            op: "grantAbility",
                            target: { ref: "$each" },
                            ability: "hexproof",
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        controller: "controller",
                        filter: { type: "Creature" },
                    },
                    effects: [
                        {
                            op: "grantAbility",
                            target: { ref: "$each" },
                            ability: "indestructible",
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    ],
}));

export {};
