// MSH — green cards, split by colour per ADR 0043. The registry's
// `import * as msh from "./sets/msh/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import { defineCard } from "../../../../convex/cards/types";

// Mole Man, Moloid Master — {2}{G} Legendary Creature — Human Villain, 1/1
// (Vintage Cube, issue #7240). "You may play lands from your graveyard.
// Landfall — Whenever a land you control enters, create a 1/1 green Minion
// creature token named Moloid with "Whenever this token attacks, you may mill
// a card.""
//   - `graveyardPlayPermission: { actions: ["play-land"] }` — the one
//     graveyard play permission record (ADR 0093), same row as Icetill
//     Explorer.
//   - Landfall→token: an `entered` head over a land you control (CR 603.6a / 109.2) with a
//     DSL `createToken` Op; the token carries its OWN attack trigger through
//     `EffectTokenSpec.triggeredAbilities` (`ATTACKERS_DECLARED`, self-scoped
//     per CR 109.2, CR 508.1m). Its "you may mill" is a cost-free `mayPay`
//     (issue #680) gating a `mill` Op (CR 701.17a).
// compiler-gap: Landfall — Whenever a land you control enters, create a N/N green Minion creature token named Moloid with "Whenever this token attacks, you may mill a card." (#7220)
export const moleManMoloidMaster = defineCard(() => ({
    id: "1b406cc5-75c9-430a-83a2-de0f2a8aeae6",
    name: "Mole Man, Moloid Master",
    rarity: "rare",
    oracleText:
        'You may play lands from your graveyard.\nLandfall — Whenever a land you control enters, create a 1/1 green Minion creature token named Moloid with "Whenever this token attacks, you may mill a card."',
    manaCost: { X: 2, G: 1 },
    supertypes: ["Legendary"],
    types: ["Creature"],
    subtypes: ["Human", "Villain"],
    power: 1,
    toughness: 1,
    graveyardPlayPermission: { actions: ["play-land"] },
    triggerDescriptors: [
        {
            id: "mole-man-moloid-master-landfall",
            oracleText:
                'Landfall — Whenever a land you control enters, create a 1/1 green Minion creature token named Moloid with "Whenever this token attacks, you may mill a card."',
            head: {
                kind: "entered",
                scope: "yours",
                filter: { types: "Land" },
            },
            effects: [
                {
                    op: "createToken",
                    controller: "controller",
                    token: {
                        name: "Moloid",
                        types: ["Creature"],
                        subtypes: ["Minion"],
                        power: 1,
                        toughness: 1,
                        colors: ["G"],
                        triggeredAbilities: [
                            {
                                id: "moloid-attacks-may-mill",
                                oracleText:
                                    "Whenever this token attacks, you may mill a card.",
                                event: "ATTACKERS_DECLARED",
                                effects: [
                                    {
                                        op: "mayPay",
                                        player: "controller",
                                        prompt: "Mill a card?",
                                        bind: "$mill",
                                    },
                                    {
                                        op: "if",
                                        predicate: { binding: "$mill" },
                                        then: [
                                            {
                                                op: "mill",
                                                player: "controller",
                                                count: 1,
                                            },
                                        ],
                                    },
                                ],
                            },
                        ],
                    },
                },
            ],
        },
    ],
}));

// Guerrilla Gorilla — {1}{G} Creature — Ape Soldier Hero, 2/2 (Titan Shift).
// "Reach. Sacrifice this creature: Destroy target noncreature artifact or
// noncreature enchantment. Activate only as a sorcery." CR 702.17 reach
// (static keyword), CR 602.5d sorcery-speed activation via
// `sorcerySpeedOnly`, CR 701.8 destroy (DSL `destroy` Op, already exercised).
// The Op and the target filter are shipped (Haywire Mite's sibling clause);
// the grammar's leverage for this activated-line target filter is 2, below
// the hand-tail floor of 3.
// hand-tail: Sacrifice this creature: Destroy target noncreature artifact or noncreature enchantment. Activate only as a sorcery. (#10603)
export const guerrillaGorilla = defineCard(() => ({
    id: "af6bc9d2-5783-489a-8963-af65f54f4f17",
    name: "Guerrilla Gorilla",
    rarity: "common",
    oracleText:
        "Reach\nSacrifice this creature: Destroy target noncreature artifact or noncreature enchantment. Activate only as a sorcery.",
    manaCost: { X: 1, G: 1 },
    types: ["Creature"],
    subtypes: ["Ape", "Soldier", "Hero"],
    power: 2,
    toughness: 2,
    staticAbilities: ["reach"],
    activatedAbilities: [
        {
            id: "guerrilla-gorilla-sac",
            oracleText:
                "Sacrifice this creature: Destroy target noncreature artifact or noncreature enchantment. Activate only as a sorcery.",
            cost: { sacrifice: true },
            useStack: true,
            sorcerySpeedOnly: true,
            targetRequirement: {
                type: ["Artifact", "Enchantment"],
                excludeTypes: "Creature",
                count: 1,
            },
            effects: [{ op: "destroy", target: { target: 0 } }],
        },
    ],
}));
