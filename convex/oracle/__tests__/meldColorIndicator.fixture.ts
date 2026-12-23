// A real meld pair whose combined back face has a colour indicator (CR
// 202.2e): The Mightstone and Weakstone + Urza, Lord Protector, melding into
// Urza, Planeswalker (CR 713.1a). The rows are the pinned corpus's (gitignored),
// minus its pool fields; `MIGHTSTONE_COMPILED` is exactly what the compiler
// emits for the front card once `withMeldPairs` has paired them.
//
// Not a `describe` file — vitest's include glob is `*.test.ts`, so this is a
// plain module the test files import.

import type { CompiledDefinition, OracleCard } from "../types";

export const MIGHTSTONE_ROW: OracleCard = {
    name: "The Mightstone and Weakstone",
    manaCost: "{5}",
    typeLine: "Legendary Artifact — Powerstone",
    oracleText:
        "When The Mightstone and Weakstone enters, choose one —\n• Draw two cards.\n• Target creature gets -5/-5 until end of turn.\n{T}: Add {C}{C}. This mana can't be spent to cast nonartifact spells.\n(Melds with Urza, Lord Protector.)",
    oracleId: "c396db03-bf11-4e20-b630-4f9aa8fd78da",
    layout: "meld",
};

export const URZA_LORD_PROTECTOR_ROW: OracleCard = {
    name: "Urza, Lord Protector",
    manaCost: "{1}{W}{U}",
    typeLine: "Legendary Creature — Human Artificer",
    oracleText:
        "Artifact, instant, and sorcery spells you cast cost {1} less to cast.\n{7}: If you both own and control Urza, Lord Protector and an artifact named The Mightstone and Weakstone, exile them, then meld them into Urza, Planeswalker. Activate only as a sorcery.",
    power: "2",
    toughness: "4",
    oracleId: "df2af646-3e5b-43a3-8f3e-50565889f456",
    layout: "meld",
};

/** The combined back face's row: no mana cost, colours only in its
 *  `colorIndicator`. */
export const URZA_PLANESWALKER_ROW: OracleCard = {
    name: "Urza, Planeswalker",
    manaCost: "",
    typeLine: "Legendary Planeswalker — Urza",
    oracleText:
        "You may activate the loyalty abilities of Urza twice each turn rather than only once.\n+2: Artifact, instant, and sorcery spells you cast this turn cost {2} less to cast. You gain 2 life.\n+1: Draw two cards, then discard a card.\n0: Create two 1/1 colorless Soldier artifact creature tokens.\n−3: Exile target nonland permanent.\n−10: Artifacts and planeswalkers you control gain indestructible until end of turn. Destroy all nonland permanents.",
    loyalty: "7",
    oracleId: "759406d7-44ae-4260-9ef5-3bb2c92f751a",
    layout: "meld",
    colorIndicator: ["U", "W"],
};

export const MIGHTSTONE_COMPILED: CompiledDefinition = {
    activatedAbilities: [
        {
            cost: {
                tap: true,
            },
            id: "the-mightstone-and-weakstone-mana",
            manaProduced: {
                C: 2,
            },
            manaRestriction: "not-nonartifact-spell",
            oracleText:
                "{T}: Add {C}{C}. This mana can't be spent to cast nonartifact spells.",
            useStack: false,
        },
    ],
    backFace: {
        activatedAbilities: [
            {
                cost: {
                    loyalty: 2,
                },
                effects: [
                    {
                        amount: {
                            X: 2,
                        },
                        filter: {
                            types: ["Artifact", "Instant", "Sorcery"],
                        },
                        op: "reduceSpellCostThisTurn",
                        player: "controller",
                    },
                    {
                        amount: 2,
                        op: "gainLife",
                        player: "controller",
                    },
                ],
                id: "urza-planeswalker-ability",
                oracleText:
                    "+2: Artifact, instant, and sorcery spells you cast this turn cost {2} less to cast. You gain 2 life.",
                useStack: true,
            },
            {
                cost: {
                    loyalty: 1,
                },
                effects: [
                    {
                        count: 2,
                        op: "draw",
                        player: "controller",
                    },
                    {
                        bind: "$discard1",
                        count: 1,
                        kind: "choose-hand-card",
                        op: "choice",
                        player: "controller",
                        prompt: "Discard a card.",
                        zone: "hand",
                    },
                    {
                        cards: {
                            ref: "$discard1",
                        },
                        op: "discard",
                        player: "controller",
                    },
                ],
                id: "urza-planeswalker-ability-2",
                oracleText: "+1: Draw two cards, then discard a card.",
                useStack: true,
            },
            {
                cost: {
                    loyalty: 0,
                },
                effects: [
                    {
                        controller: "controller",
                        count: 2,
                        op: "createToken",
                        token: {
                            colors: [],
                            name: "Soldier",
                            power: 1,
                            subtypes: ["Soldier"],
                            toughness: 1,
                            types: ["Artifact", "Creature"],
                        },
                    },
                ],
                id: "urza-planeswalker-ability-3",
                oracleText:
                    "0: Create two 1/1 colorless Soldier artifact creature tokens.",
                useStack: true,
            },
            {
                cost: {
                    loyalty: -3,
                },
                effects: [
                    {
                        op: "exile",
                        target: {
                            target: 0,
                        },
                    },
                ],
                id: "urza-planeswalker-ability-4",
                oracleText: "-3: Exile target nonland permanent.",
                targetRequirement: {
                    count: 1,
                    excludeTypes: ["Land"],
                    type: [
                        "Artifact",
                        "Battle",
                        "Creature",
                        "Enchantment",
                        "Land",
                        "Planeswalker",
                    ],
                },
                useStack: true,
            },
            {
                cost: {
                    loyalty: -10,
                },
                effects: [
                    {
                        effects: [
                            {
                                ability: "indestructible",
                                duration: {
                                    phase: "end-of-turn",
                                },
                                op: "grantAbility",
                                target: {
                                    ref: "$each",
                                },
                            },
                        ],
                        op: "forEach",
                        select: {
                            controller: "controller",
                            filter: {
                                type: ["Artifact", "Planeswalker"],
                            },
                            set: "permanents",
                            zone: "battlefield",
                        },
                    },
                    {
                        effects: [
                            {
                                op: "destroy",
                                target: {
                                    ref: "$each",
                                },
                            },
                        ],
                        op: "forEach",
                        select: {
                            filter: {
                                excludeType: "Land",
                            },
                            set: "permanents",
                            zone: "battlefield",
                        },
                    },
                ],
                id: "urza-planeswalker-ability-5",
                oracleText:
                    "-10: Artifacts and planeswalkers you control gain indestructible until end of turn. Destroy all nonland permanents.",
                useStack: true,
            },
        ],
        colors: ["U", "W"],
        kind: "meld",
        loyalty: 7,
        name: "Urza, Planeswalker",
        oracleText:
            "You may activate the loyalty abilities of Urza twice each turn rather than only once.\n+2: Artifact, instant, and sorcery spells you cast this turn cost {2} less to cast. You gain 2 life.\n+1: Draw two cards, then discard a card.\n0: Create two 1/1 colorless Soldier artifact creature tokens.\n−3: Exile target nonland permanent.\n−10: Artifacts and planeswalkers you control gain indestructible until end of turn. Destroy all nonland permanents.",
        staticEffectKeys: ["loyalty-activation-twice"],
        subtypes: ["Urza"],
        supertypes: ["Legendary"],
        types: ["Planeswalker"],
    },
    manaCost: {
        X: 5,
    },
    name: "The Mightstone and Weakstone",
    oracleText:
        "When The Mightstone and Weakstone enters, choose one —\n• Draw two cards.\n• Target creature gets -5/-5 until end of turn.\n{T}: Add {C}{C}. This mana can't be spent to cast nonartifact spells.\n(Melds with Urza, Lord Protector.)",
    subtypes: ["Powerstone"],
    supertypes: ["Legendary"],
    triggerDescriptors: [
        {
            effects: [],
            head: {
                kind: "entered",
                scope: "self",
            },
            id: "the-mightstone-and-weakstone-trigger",
            modes: [
                {
                    effects: [
                        {
                            count: 2,
                            op: "draw",
                            player: "controller",
                        },
                    ],
                    id: "the-mightstone-and-weakstone-trigger-mode-1",
                    label: "Draw two cards",
                    oracleText: "Draw two cards.",
                },
                {
                    effects: [
                        {
                            duration: {
                                phase: "end-of-turn",
                            },
                            op: "pump",
                            power: -5,
                            target: {
                                target: 0,
                            },
                            toughness: -5,
                        },
                    ],
                    id: "the-mightstone-and-weakstone-trigger-mode-2",
                    label: "Target creature gets -5/-5 until end of turn",
                    oracleText: "Target creature gets -5/-5 until end of turn.",
                    targetRequirement: {
                        count: 1,
                        type: "Creature",
                    },
                },
            ],
            oracleText:
                "When The Mightstone and Weakstone enters, choose one —\n• Draw two cards.\n• Target creature gets -5/-5 until end of turn.",
        },
    ],
    types: ["Artifact"],
};
