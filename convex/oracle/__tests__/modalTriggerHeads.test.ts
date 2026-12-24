// A modal triggered ability (CR 700.2b / 603.3c) behind every trigger head
// whose factory carries modes — not only "When this creature enters".
//
//  1. GOLDENS — one real corpus card per accepted head, compiled whole and
//     compared with its full Compiled Definition. The "Whenever you attack"
//     form (Warren Warleader) is a `GOLDEN_FIXTURES` row instead: its mass
//     pump is a card-dependent smoke skip only a fixture clears.
//  2. REFUSALS — heads whose trigger factory takes no modes.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { oracleCard } from "./oracle.fixture";

const GOLDENS = [
    {
        form: "an attacks head on this creature (CR 508.3a)",
        card: oracleCard({
            oracleId: "53641cda-7093-4fed-97f1-380f771e00b0",
            name: "Tal Shiar Operative",
            manaCost: "{1}{B}",
            typeLine: "Creature — Romulan Officer Spy",
            oracleText:
                "Whenever this creature attacks, choose one —\n• Target creature you control gains deathtouch until end of turn.\n• Surveil 1. (Look at the top card of your library. You may put it into your graveyard.)",
            power: "2",
            toughness: "2",
            layout: "normal",
        }),
        expected: {
            name: "Tal Shiar Operative",
            types: ["Creature"],
            subtypes: ["Romulan", "Officer", "Spy"],
            manaCost: { X: 1, B: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Whenever this creature attacks, choose one —\n• Target creature you control gains deathtouch until end of turn.\n• Surveil 1. (Look at the top card of your library. You may put it into your graveyard.)",
            triggerDescriptors: [
                {
                    id: "tal-shiar-operative-trigger",
                    oracleText:
                        "Whenever this creature attacks, choose one —\n• Target creature you control gains deathtouch until end of turn.\n• Surveil 1.",
                    head: { kind: "attacks" },
                    effects: [],
                    modes: [
                        {
                            id: "tal-shiar-operative-trigger-mode-1",
                            label: "Target creature you control gains deathtouch until end of turn",
                            oracleText:
                                "Target creature you control gains deathtouch until end of turn.",
                            targetRequirement: {
                                type: "Creature",
                                count: 1,
                                controller: "you",
                            },
                            effects: [
                                {
                                    op: "grantAbility",
                                    target: { target: 0 },
                                    ability: "deathtouch",
                                    duration: { phase: "end-of-turn" },
                                },
                            ],
                        },
                        {
                            id: "tal-shiar-operative-trigger-mode-2",
                            label: "Surveil 1",
                            oracleText: "Surveil 1.",
                            effects: [
                                {
                                    op: "scryReorder",
                                    player: "controller",
                                    count: 1,
                                    destination: "graveyard",
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    {
        form: "an entered head scoped to your permanents (CR 603.6a)",
        card: oracleCard({
            oracleId: "1690a782-9e54-4231-9a72-abae5ed7050c",
            name: "Dread Presence",
            manaCost: "{3}{B}",
            typeLine: "Creature — Nightmare",
            oracleText:
                "Whenever a Swamp you control enters, choose one —\n• You draw a card and you lose 1 life.\n• This creature deals 2 damage to any target and you gain 2 life.",
            power: "3",
            toughness: "3",
            layout: "normal",
        }),
        expected: {
            name: "Dread Presence",
            types: ["Creature"],
            subtypes: ["Nightmare"],
            manaCost: { X: 3, B: 1 },
            power: 3,
            toughness: 3,
            oracleText:
                "Whenever a Swamp you control enters, choose one —\n• You draw a card and you lose 1 life.\n• This creature deals 2 damage to any target and you gain 2 life.",
            triggerDescriptors: [
                {
                    id: "dread-presence-trigger",
                    oracleText:
                        "Whenever a Swamp you control enters, choose one —\n• You draw a card and you lose 1 life.\n• This creature deals 2 damage to any target and you gain 2 life.",
                    head: {
                        kind: "entered",
                        scope: "yours",
                        filter: { subtypes: ["Swamp"] },
                    },
                    effects: [],
                    modes: [
                        {
                            id: "dread-presence-trigger-mode-1",
                            label: "You draw a card and you lose 1 life",
                            oracleText: "You draw a card and you lose 1 life.",
                            effects: [
                                { op: "draw", player: "controller", count: 1 },
                                {
                                    op: "loseLife",
                                    player: "controller",
                                    amount: 1,
                                },
                            ],
                        },
                        {
                            id: "dread-presence-trigger-mode-2",
                            label: "This creature deals 2 damage to any target and you gain 2 life",
                            oracleText:
                                "This creature deals 2 damage to any target and you gain 2 life.",
                            targetRequirement: { type: "any", count: 1 },
                            effects: [
                                {
                                    op: "dealDamage",
                                    amount: 2,
                                    to: { target: 0 },
                                },
                                {
                                    op: "gainLife",
                                    player: "controller",
                                    amount: 2,
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    {
        form: "an enters-or-attacks head (CR 603.6a + CR 508.3a)",
        card: oracleCard({
            oracleId: "d0c0a2ef-27b4-4186-8538-6ba5d35d85bb",
            name: "Galadriel, Gift-Giver",
            manaCost: "{3}{G}{G}",
            typeLine: "Legendary Creature — Elf Noble",
            oracleText:
                'Whenever Galadriel enters or attacks, choose one —\n• Put a +1/+1 counter on another target creature.\n• Create a Food token. (It\'s an artifact with "{2}, {T}, Sacrifice this token: You gain 3 life.")\n• Create a Treasure token. (It\'s an artifact with "{T}, Sacrifice this token: Add one mana of any color.")',
            power: "4",
            toughness: "4",
            layout: "normal",
        }),
        expected: {
            name: "Galadriel, Gift-Giver",
            types: ["Creature"],
            supertypes: ["Legendary"],
            subtypes: ["Elf", "Noble"],
            manaCost: { X: 3, G: 2 },
            power: 4,
            toughness: 4,
            oracleText:
                'Whenever Galadriel enters or attacks, choose one —\n• Put a +1/+1 counter on another target creature.\n• Create a Food token. (It\'s an artifact with "{2}, {T}, Sacrifice this token: You gain 3 life.")\n• Create a Treasure token. (It\'s an artifact with "{T}, Sacrifice this token: Add one mana of any color.")',
            triggerDescriptors: [
                {
                    id: "galadriel-gift-giver-trigger",
                    oracleText:
                        "Whenever Galadriel enters or attacks, choose one —\n• Put a +1/+1 counter on another target creature.\n• Create a Food token.\n• Create a Treasure token.",
                    head: { kind: "enters-or-attacks" },
                    effects: [],
                    modes: [
                        {
                            id: "galadriel-gift-giver-trigger-mode-1",
                            label: "Put a +1/+1 counter on another target creature",
                            oracleText:
                                "Put a +1/+1 counter on another target creature.",
                            targetRequirement: {
                                type: "Creature",
                                count: 1,
                                excludeSource: true,
                            },
                            effects: [
                                {
                                    op: "counters",
                                    action: "add",
                                    counter: "+1/+1",
                                    target: { target: 0 },
                                    count: 1,
                                },
                            ],
                        },
                        {
                            id: "galadriel-gift-giver-trigger-mode-2",
                            label: "Create a Food token",
                            oracleText: "Create a Food token.",
                            effects: [
                                {
                                    op: "createToken",
                                    token: {
                                        name: "Food",
                                        types: ["Artifact"],
                                        subtypes: ["Food"],
                                        activatedAbilities: [
                                            {
                                                id: "food-token-sacrifice-gain-life",
                                                oracleText:
                                                    "{2}, {T}, Sacrifice this token: You gain 3 life.",
                                                cost: {
                                                    mana: { generic: 2 },
                                                    tap: true,
                                                    sacrifice: true,
                                                },
                                                useStack: true,
                                                effects: [
                                                    {
                                                        op: "gainLife",
                                                        player: "controller",
                                                        amount: 3,
                                                    },
                                                ],
                                            },
                                        ],
                                    },
                                    controller: "controller",
                                },
                            ],
                        },
                        {
                            id: "galadriel-gift-giver-trigger-mode-3",
                            label: "Create a Treasure token",
                            oracleText: "Create a Treasure token.",
                            effects: [
                                {
                                    op: "createToken",
                                    token: {
                                        name: "Treasure",
                                        types: ["Artifact"],
                                        subtypes: ["Treasure"],
                                        activatedAbilities: [
                                            {
                                                id: "treasure-token-mana",
                                                oracleText:
                                                    "{T}, Sacrifice this artifact: Add one mana of any color.",
                                                cost: {
                                                    tap: true,
                                                    sacrifice: true,
                                                },
                                                useStack: false,
                                                manaChoices: [
                                                    { W: 1 },
                                                    { U: 1 },
                                                    { B: 1 },
                                                    { R: 1 },
                                                    { G: 1 },
                                                ],
                                            },
                                        ],
                                        imagePrintId:
                                            "284ec798-2725-4741-8748-578c259d0623",
                                    },
                                    controller: "controller",
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
    {
        form: "a becomes-tapped head on the enchanted permanent (CR 603.2)",
        card: oracleCard({
            oracleId: "35b9f327-d1f6-47d1-aefa-6f70f407b4bc",
            name: "Relic Bind",
            manaCost: "{2}{U}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant artifact an opponent controls\nWhenever enchanted artifact becomes tapped, choose one —\n• This Aura deals 1 damage to target player or planeswalker.\n• Target player gains 1 life.",
            layout: "normal",
        }),
        expected: {
            name: "Relic Bind",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { X: 2, U: 1 },
            oracleText:
                "Enchant artifact an opponent controls\nWhenever enchanted artifact becomes tapped, choose one —\n• This Aura deals 1 damage to target player or planeswalker.\n• Target player gains 1 life.",
            triggerDescriptors: [
                {
                    id: "relic-bind-trigger",
                    oracleText:
                        "Whenever enchanted artifact becomes tapped, choose one —\n• This Aura deals 1 damage to target player or planeswalker.\n• Target player gains 1 life.",
                    head: { kind: "tapped", scope: "host" },
                    effects: [],
                    modes: [
                        {
                            id: "relic-bind-trigger-mode-1",
                            label: "This Aura deals 1 damage to target player or planeswalker",
                            oracleText:
                                "This Aura deals 1 damage to target player or planeswalker.",
                            targetRequirement: {
                                type: ["player", "Planeswalker"],
                                count: 1,
                            },
                            effects: [
                                {
                                    op: "dealDamage",
                                    amount: 1,
                                    to: { target: 0 },
                                },
                            ],
                        },
                        {
                            id: "relic-bind-trigger-mode-2",
                            label: "Target player gains 1 life",
                            oracleText: "Target player gains 1 life.",
                            targetRequirement: { type: "player", count: 1 },
                            effects: [
                                {
                                    op: "gainLife",
                                    player: { target: 0 },
                                    amount: 1,
                                },
                            ],
                        },
                    ],
                },
            ],
            targetRequirement: {
                type: "Artifact",
                count: 1,
                controller: "opponent",
            },
        },
    },
    {
        form: "a deals-damage head (CR 603.2 + CR 120.3)",
        card: oracleCard({
            oracleId: "6ec24c24-7e87-4c12-b94e-3cd5b184beb5",
            name: "Putrid Warrior",
            manaCost: "{W}{B}",
            typeLine: "Creature — Zombie Soldier Warrior",
            oracleText:
                "Whenever this creature deals damage, choose one —\n• Each player loses 1 life.\n• Each player gains 1 life.",
            power: "2",
            toughness: "2",
            layout: "normal",
        }),
        expected: {
            name: "Putrid Warrior",
            types: ["Creature"],
            subtypes: ["Zombie", "Soldier", "Warrior"],
            manaCost: { W: 1, B: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Whenever this creature deals damage, choose one —\n• Each player loses 1 life.\n• Each player gains 1 life.",
            triggerDescriptors: [
                {
                    id: "putrid-warrior-trigger",
                    oracleText:
                        "Whenever this creature deals damage, choose one —\n• Each player loses 1 life.\n• Each player gains 1 life.",
                    head: {
                        kind: "damage-dealt",
                        source: "self",
                        recipient: "any",
                    },
                    effects: [],
                    modes: [
                        {
                            id: "putrid-warrior-trigger-mode-1",
                            label: "Each player loses 1 life",
                            oracleText: "Each player loses 1 life.",
                            effects: [
                                {
                                    op: "forEach",
                                    select: { set: "players" },
                                    effects: [
                                        {
                                            op: "loseLife",
                                            player: { ref: "$each" },
                                            amount: 1,
                                        },
                                    ],
                                },
                            ],
                        },
                        {
                            id: "putrid-warrior-trigger-mode-2",
                            label: "Each player gains 1 life",
                            oracleText: "Each player gains 1 life.",
                            effects: [
                                {
                                    op: "forEach",
                                    select: { set: "players" },
                                    effects: [
                                        {
                                            op: "gainLife",
                                            player: { ref: "$each" },
                                            amount: 1,
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    },
] as const;

describe("modal triggered ability behind any mode-carrying head (CR 700.2b) — goldens", () => {
    it.each(GOLDENS)("$form: $card.name", ({ card, expected }) => {
        const outcome = compileCard(card);
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(sortKeys(outcome.definition)).toEqual(sortKeys(expected));
    });

    it('a "whenever you attack" head: Warren Warleader\'s fixture compiles to its gold', () => {
        const fixture = GOLDEN_FIXTURES.find(
            (f) => f.card.name === "Warren Warleader"
        );
        expect(fixture?.rule).toBe("modal triggered body");
        const outcome = compileCard(fixture!.card);
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys(fixture!.expected)
        );
    });
});

describe("modal triggered ability — heads whose factory takes no modes are refused", () => {
    const MODES =
        "\n• Draw two cards.\n• Target creature gets -5/-5 until end of turn.";
    const refused = (head: string) => {
        const outcome = compileCard(
            oracleCard({
                name: "Test Modal",
                oracleText: `${head}, choose one —${MODES}`,
            })
        );
        expect(outcome.state).toBe("unparsed");
        if (outcome.state !== "unparsed") return;
        expect(outcome.gaps[0]!.reason).toBe(
            "a modal trigger is read behind an entered, attacks, enters-or-attacks, tapped or damage-dealt head only"
        );
    };

    it("a beginning-of-phase head (CR 503.1a)", () =>
        refused("At the beginning of your upkeep"));
    it("a dies head (CR 700.4)", () => refused("When this creature dies"));
});
