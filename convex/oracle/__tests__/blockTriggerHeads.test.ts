// Block trigger heads — "blocks", "becomes blocked", "blocks or becomes
// blocked", each with the shared trigger subject and the optional object "a
// creature" (CR 509.3, ADR 0182 §3).
//
//  1. GOLDENS — every accepted form on a real corpus card, compiled whole and
//     compared with `sortKeys` equality. Inferno Elemental is also a
//     `GOLDEN_FIXTURES` row: the canned smoke scenario cannot seed the other
//     creature of a block pair (`$event.otherCombatant`).
//  2. HEADS — "blocks a creature" (CR 509.3b): the head reads, while no
//     corpus body behind it compiles yet, so the form is pinned at the head.
//  3. REFUSALS — the neighbours the rules must NOT read, each behind a body
//     the accepted head compiles, so the refusal is the head's own.
//  4. OBJECT FILTER — "becomes blocked by a Wall", "by one or more blue
//     and/or black creatures", "by a creature with toughness 3 or less": the
//     object's narrowing, pinned at the head for every form and refused for
//     a field the pair event does not snapshot.
//
// The engine half (does the expanded ability fire on the right events?) is
// `gre/__tests__/compiledBlockTriggerHeads.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { matchSelfHead } from "../grammar/shared/triggerHead";
import { matchSubjectHead } from "../grammar/shared/triggerSubjectHeads";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const GOLDENS: readonly (readonly [string, OracleCard, object])[] = [
    [
        "CR 509.3a — 'whenever this creature blocks': once per combat, 'it' is the source",
        {
            name: "Giant Badger",
            manaCost: "{1}{G}{G}",
            typeLine: "Creature — Badger",
            oracleText:
                "Whenever this creature blocks, it gets +2/+2 until end of turn.",
            power: "2",
            toughness: "2",
            oracleId: "a4109138-5d69-4510-a228-7c1f88c0c8c0",
            layout: "normal",
        },
        {
            name: "Giant Badger",
            types: ["Creature"],
            subtypes: ["Badger"],
            manaCost: { X: 1, G: 2 },
            power: 2,
            toughness: 2,
            oracleText:
                "Whenever this creature blocks, it gets +2/+2 until end of turn.",
            triggerDescriptors: [
                {
                    id: "giant-badger-trigger",
                    oracleText:
                        "Whenever this creature blocks, it gets +2/+2 until end of turn.",
                    head: { kind: "blocks" },
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$source" },
                            power: 2,
                            toughness: 2,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    ],
    [
        "CR 509.3d — 'becomes blocked by a creature': once per blocker",
        {
            name: "Cave Tiger",
            manaCost: "{2}{G}",
            typeLine: "Creature — Cat",
            oracleText:
                "Whenever this creature becomes blocked by a creature, this creature gets +1/+1 until end of turn.",
            power: "2",
            toughness: "2",
            oracleId: "d3bac8b8-0b2a-4c67-b087-7a0bf1359468",
            layout: "normal",
        },
        {
            name: "Cave Tiger",
            types: ["Creature"],
            subtypes: ["Cat"],
            manaCost: { X: 2, G: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Whenever this creature becomes blocked by a creature, this creature gets +1/+1 until end of turn.",
            triggerDescriptors: [
                {
                    id: "cave-tiger-trigger",
                    oracleText:
                        "Whenever this creature becomes blocked by a creature, this creature gets +1/+1 until end of turn.",
                    head: { kind: "becomes-blocked", perPair: true },
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$source" },
                            power: 1,
                            toughness: 1,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    ],
    [
        "CR 509.3a + CR 509.3c — 'blocks or becomes blocked': one line over both sides",
        {
            name: "Brushwagg",
            manaCost: "{1}{G}{G}",
            typeLine: "Creature — Brushwagg",
            oracleText:
                "Whenever this creature blocks or becomes blocked, it gets -2/+2 until end of turn.",
            power: "3",
            toughness: "2",
            oracleId: "33a981ac-878d-4257-936f-55b4e6543c12",
            layout: "normal",
        },
        {
            name: "Brushwagg",
            types: ["Creature"],
            subtypes: ["Brushwagg"],
            manaCost: { X: 1, G: 2 },
            power: 3,
            toughness: 2,
            oracleText:
                "Whenever this creature blocks or becomes blocked, it gets -2/+2 until end of turn.",
            triggerDescriptors: [
                {
                    id: "brushwagg-trigger",
                    oracleText:
                        "Whenever this creature blocks or becomes blocked, it gets -2/+2 until end of turn.",
                    head: { kind: "blocks-or-becomes-blocked" },
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$source" },
                            power: -2,
                            toughness: 2,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    ],
    [
        "CR 509.3b + CR 509.3d — 'blocks or becomes blocked by a creature': 'that creature' is the other combatant",
        {
            name: "Inferno Elemental",
            manaCost: "{4}{R}{R}",
            typeLine: "Creature — Elemental",
            oracleText:
                "Whenever this creature blocks or becomes blocked by a creature, this creature deals 3 damage to that creature.",
            power: "4",
            toughness: "4",
            oracleId: "287cb63c-d52d-4871-83d1-792a41ae7adc",
            layout: "normal",
        },
        {
            name: "Inferno Elemental",
            types: ["Creature"],
            subtypes: ["Elemental"],
            manaCost: { X: 4, R: 2 },
            power: 4,
            toughness: 4,
            oracleText:
                "Whenever this creature blocks or becomes blocked by a creature, this creature deals 3 damage to that creature.",
            triggerDescriptors: [
                {
                    id: "inferno-elemental-trigger",
                    oracleText:
                        "Whenever this creature blocks or becomes blocked by a creature, this creature deals 3 damage to that creature.",
                    head: { kind: "blocks-or-becomes-blocked", perPair: true },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: 3,
                            to: { ref: "$event.otherCombatant" },
                        },
                    ],
                },
            ],
        },
    ],
    [
        "CR 509.3a + CR 109.2 — 'a creature you control blocks': the shared subject's scope",
        {
            name: "Noble Stand",
            manaCost: "{4}{W}",
            typeLine: "Enchantment",
            oracleText:
                "Whenever a creature you control blocks, you gain 2 life.",
            oracleId: "1aa1e34c-b2ff-4750-9e73-5707a8f49bfb",
            layout: "normal",
        },
        {
            name: "Noble Stand",
            types: ["Enchantment"],
            manaCost: { X: 4, W: 1 },
            oracleText:
                "Whenever a creature you control blocks, you gain 2 life.",
            triggerDescriptors: [
                {
                    id: "noble-stand-trigger",
                    oracleText:
                        "Whenever a creature you control blocks, you gain 2 life.",
                    head: { kind: "blocks", scope: "yours" },
                    effects: [
                        { op: "gainLife", player: "controller", amount: 2 },
                    ],
                },
            ],
        },
    ],
    [
        "CR 509.3c — 'a creature you control becomes blocked': 'it' is the blocked creature",
        {
            name: "Somberwald Alpha",
            manaCost: "{3}{G}",
            typeLine: "Creature — Wolf",
            oracleText:
                "Whenever a creature you control becomes blocked, it gets +1/+1 until end of turn.\n{1}{G}: Target creature you control gains trample until end of turn. (It can deal excess combat damage to the player or planeswalker it's attacking.)",
            power: "3",
            toughness: "2",
            oracleId: "11b12954-dd1b-4c50-8433-15d8c1a15e29",
            layout: "normal",
        },
        {
            name: "Somberwald Alpha",
            types: ["Creature"],
            subtypes: ["Wolf"],
            manaCost: { X: 3, G: 1 },
            power: 3,
            toughness: 2,
            oracleText:
                "Whenever a creature you control becomes blocked, it gets +1/+1 until end of turn.\n{1}{G}: Target creature you control gains trample until end of turn. (It can deal excess combat damage to the player or planeswalker it's attacking.)",
            activatedAbilities: [
                {
                    id: "somberwald-alpha-ability",
                    oracleText:
                        "{1}{G}: Target creature you control gains trample until end of turn.",
                    cost: { mana: { X: 1, G: 1 } },
                    useStack: true,
                    effects: [
                        {
                            op: "grantAbility",
                            target: { target: 0 },
                            ability: "trample",
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "you",
                    },
                },
            ],
            triggerDescriptors: [
                {
                    id: "somberwald-alpha-trigger",
                    oracleText:
                        "Whenever a creature you control becomes blocked, it gets +1/+1 until end of turn.",
                    head: { kind: "becomes-blocked", scope: "yours" },
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$event.combatant" },
                            power: 1,
                            toughness: 1,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    ],
    [
        "CR 509.3c + CR 509.3f — 'a Rat you control becomes blocked': the subject's filter",
        {
            name: "Tattered Ratter",
            manaCost: "{1}{R}",
            typeLine: "Creature — Human Peasant",
            oracleText:
                "Whenever a Rat you control becomes blocked, it gets +2/+0 until end of turn.",
            power: "2",
            toughness: "2",
            oracleId: "ba36f27a-08fc-46a5-bc55-2a71091cebcc",
            layout: "normal",
        },
        {
            name: "Tattered Ratter",
            types: ["Creature"],
            subtypes: ["Human", "Peasant"],
            manaCost: { X: 1, R: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Whenever a Rat you control becomes blocked, it gets +2/+0 until end of turn.",
            triggerDescriptors: [
                {
                    id: "tattered-ratter-trigger",
                    oracleText:
                        "Whenever a Rat you control becomes blocked, it gets +2/+0 until end of turn.",
                    head: {
                        kind: "becomes-blocked",
                        scope: "yours",
                        filter: { subtypes: ["Rat"] },
                    },
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$event.combatant" },
                            power: 2,
                            toughness: 0,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    ],
    [
        "CR 509.3a + CR 303.4b — 'enchanted creature blocks': the Aura's host",
        {
            name: "Favor of the Woods",
            manaCost: "{2}{G}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\nWhenever enchanted creature blocks, you gain 3 life.",
            oracleId: "285ba9af-bdb8-4b31-b0c5-59aa40d4e3e9",
            layout: "normal",
        },
        {
            name: "Favor of the Woods",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { X: 2, G: 1 },
            oracleText:
                "Enchant creature\nWhenever enchanted creature blocks, you gain 3 life.",
            triggerDescriptors: [
                {
                    id: "favor-of-the-woods-trigger",
                    oracleText:
                        "Whenever enchanted creature blocks, you gain 3 life.",
                    head: { kind: "blocks", scope: "host" },
                    effects: [
                        { op: "gainLife", player: "controller", amount: 3 },
                    ],
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    ],
    [
        "CR 509.3a + CR 509.3c + CR 303.4b — 'enchanted creature blocks or becomes blocked': 'it' is the host",
        {
            name: "Ferocity",
            manaCost: "{1}{G}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\nWhenever enchanted creature blocks or becomes blocked, you may put a +1/+1 counter on it.",
            oracleId: "1b1a0f35-3126-4b88-90aa-c56e67850a9d",
            layout: "normal",
        },
        {
            name: "Ferocity",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { X: 1, G: 1 },
            oracleText:
                "Enchant creature\nWhenever enchanted creature blocks or becomes blocked, you may put a +1/+1 counter on it.",
            triggerDescriptors: [
                {
                    id: "ferocity-trigger",
                    oracleText:
                        "Whenever enchanted creature blocks or becomes blocked, you may put a +1/+1 counter on it.",
                    head: { kind: "blocks-or-becomes-blocked", scope: "host" },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Put a +1/+1 counter on it?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may1" },
                            then: [
                                {
                                    op: "counters",
                                    action: "add",
                                    counter: "+1/+1",
                                    target: { ref: "$host" },
                                    count: 1,
                                },
                            ],
                        },
                    ],
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    ],
    [
        "CR 509.3d + CR 301.5a — 'equipped creature becomes blocked by a creature': per blocker, on the host",
        {
            name: "Infiltration Lens",
            manaCost: "{1}",
            typeLine: "Artifact — Equipment",
            oracleText:
                "Whenever equipped creature becomes blocked by a creature, you may draw two cards.\nEquip {1}",
            oracleId: "72dfd729-ebba-4bb1-83eb-54c2051fea3b",
            layout: "normal",
        },
        {
            name: "Infiltration Lens",
            types: ["Artifact"],
            subtypes: ["Equipment"],
            manaCost: { X: 1 },
            oracleText:
                "Whenever equipped creature becomes blocked by a creature, you may draw two cards.\nEquip {1}",
            activatedAbilities: [
                {
                    id: "infiltration-lens-equip",
                    oracleText: "Equip {1}",
                    cost: { mana: { generic: 1 } },
                    sorcerySpeedOnly: true,
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "you",
                    },
                    useStack: true,
                    effects: [{ op: "attach", target: { target: 0 } }],
                },
            ],
            triggerDescriptors: [
                {
                    id: "infiltration-lens-trigger",
                    oracleText:
                        "Whenever equipped creature becomes blocked by a creature, you may draw two cards.",
                    head: {
                        kind: "becomes-blocked",
                        scope: "host",
                        perPair: true,
                    },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Draw two cards?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may1" },
                            then: [
                                { op: "draw", player: "controller", count: 2 },
                            ],
                        },
                    ],
                },
            ],
        },
    ],
    [
        "CR 509.3b + CR 509.3d \u2014 'blocks or becomes blocked by a white creature': the object's colour, once per pair",
        {
            name: "Ghost Hounds",
            manaCost: "{1}{B}",
            typeLine: "Creature \u2014 Dog Spirit",
            oracleText:
                "Vigilance\nWhenever this creature blocks or becomes blocked by a white creature, this creature gains first strike until end of turn.",
            power: "1",
            toughness: "1",
            oracleId: "26957a44-6155-4688-a850-a3b49b011a9f",
            layout: "normal",
        },
        {
            name: "Ghost Hounds",
            types: ["Creature"],
            subtypes: ["Dog", "Spirit"],
            manaCost: { X: 1, B: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "Vigilance\nWhenever this creature blocks or becomes blocked by a white creature, this creature gains first strike until end of turn.",
            staticAbilities: ["vigilance"],
            triggerDescriptors: [
                {
                    id: "ghost-hounds-trigger",
                    oracleText:
                        "Whenever this creature blocks or becomes blocked by a white creature, this creature gains first strike until end of turn.",
                    head: {
                        kind: "blocks-or-becomes-blocked",
                        perPair: true,
                        objectFilter: { colors: ["W"] },
                    },
                    effects: [
                        {
                            op: "grantAbility",
                            target: { ref: "$source" },
                            ability: "first strike",
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    ],
    [
        "CR 509.3b + CR 509.3d + CR 603.2c \u2014 'by one or more blue and/or black creatures': a colour list, once per declaration",
        {
            name: "Amphibious Kavu",
            manaCost: "{2}{G}",
            typeLine: "Creature \u2014 Kavu",
            oracleText:
                "Whenever this creature blocks or becomes blocked by one or more blue and/or black creatures, this creature gets +3/+3 until end of turn.",
            power: "2",
            toughness: "2",
            oracleId: "9c9b1871-e776-4373-ba89-e009131cb6f7",
            layout: "normal",
        },
        {
            name: "Amphibious Kavu",
            types: ["Creature"],
            subtypes: ["Kavu"],
            manaCost: { X: 2, G: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Whenever this creature blocks or becomes blocked by one or more blue and/or black creatures, this creature gets +3/+3 until end of turn.",
            triggerDescriptors: [
                {
                    id: "amphibious-kavu-trigger",
                    oracleText:
                        "Whenever this creature blocks or becomes blocked by one or more blue and/or black creatures, this creature gets +3/+3 until end of turn.",
                    head: {
                        kind: "blocks-or-becomes-blocked",
                        perPair: true,
                        objectFilter: { colors: ["U", "B"] },
                        oncePerEventBatch: true,
                    },
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$source" },
                            power: 3,
                            toughness: 3,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    ],
    [
        "CR 509.3b + CR 509.3d + CR 603.2c \u2014 'by one or more Orcs': the object's subtype, once per declaration",
        {
            name: "Dwarven Soldier",
            manaCost: "{1}{R}",
            typeLine: "Creature \u2014 Dwarf Soldier",
            oracleText:
                "Whenever this creature blocks or becomes blocked by one or more Orcs, this creature gets +0/+2 until end of turn.",
            power: "2",
            toughness: "1",
            oracleId: "88f9075c-ea96-4f8d-b0d1-e5e244e824c1",
            layout: "normal",
        },
        {
            name: "Dwarven Soldier",
            types: ["Creature"],
            subtypes: ["Dwarf", "Soldier"],
            manaCost: { X: 1, R: 1 },
            power: 2,
            toughness: 1,
            oracleText:
                "Whenever this creature blocks or becomes blocked by one or more Orcs, this creature gets +0/+2 until end of turn.",
            triggerDescriptors: [
                {
                    id: "dwarven-soldier-trigger",
                    oracleText:
                        "Whenever this creature blocks or becomes blocked by one or more Orcs, this creature gets +0/+2 until end of turn.",
                    head: {
                        kind: "blocks-or-becomes-blocked",
                        perPair: true,
                        objectFilter: { subtypes: ["Orc"] },
                        oncePerEventBatch: true,
                    },
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$source" },
                            power: 0,
                            toughness: 2,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    ],
    [
        "CR 509.3d \u2014 'becomes blocked by a green creature': 'that creature' is the blocker of the pair",
        {
            name: "Phyrexian Reaper",
            manaCost: "{4}{B}",
            typeLine: "Creature \u2014 Phyrexian Zombie",
            oracleText:
                "Whenever this creature becomes blocked by a green creature, destroy that creature. It can't be regenerated.",
            power: "3",
            toughness: "3",
            oracleId: "245c3681-fc47-47fe-b6e5-34c96315c135",
            layout: "normal",
        },
        {
            name: "Phyrexian Reaper",
            types: ["Creature"],
            subtypes: ["Phyrexian", "Zombie"],
            manaCost: { X: 4, B: 1 },
            power: 3,
            toughness: 3,
            oracleText:
                "Whenever this creature becomes blocked by a green creature, destroy that creature. It can't be regenerated.",
            triggerDescriptors: [
                {
                    id: "phyrexian-reaper-trigger",
                    oracleText:
                        "Whenever this creature becomes blocked by a green creature, destroy that creature. It can't be regenerated.",
                    head: {
                        kind: "becomes-blocked",
                        perPair: true,
                        objectFilter: { colors: ["G"] },
                    },
                    effects: [
                        {
                            op: "destroy",
                            target: { ref: "$event.otherCombatant" },
                            cantBeRegenerated: true,
                        },
                    ],
                },
            ],
        },
    ],
];

describe("block trigger heads — goldens (CR 509.3)", () => {
    it.each(GOLDENS)("%s", (_label, card, expected) => {
        const outcome = compileCard(card);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(sortKeys(expected));
    });
});

describe("block trigger heads — 'blocks a creature' (CR 509.3b)", () => {
    it("the source, either opener: once for each attacker it blocks", () => {
        for (const span of [
            "Whenever this creature blocks a creature",
            "When this creature blocks a creature",
        ])
            expect(matchSelfHead(span)).toEqual({
                kind: "blocks",
                scope: "self",
                perPair: true,
            });
    });

    it("the shared subject: a host, a scope, and both sides of the pair", () => {
        expect(
            matchSubjectHead("Whenever equipped creature blocks a creature")
        ).toEqual({
            kind: "blocks",
            scope: "host",
            perPair: true,
        });
        expect(
            matchSubjectHead(
                "Whenever a creature an opponent controls blocks a creature"
            )
        ).toEqual({ kind: "blocks", scope: "opponents", perPair: true });
        expect(
            matchSubjectHead(
                "Whenever equipped creature blocks or becomes blocked by a creature"
            )
        ).toEqual({
            kind: "blocks-or-becomes-blocked",
            scope: "host",
            perPair: true,
        });
    });
});

function creature(oracleText: string) {
    return oracleCard({
        name: "Test Bear",
        manaCost: "{1}{G}",
        typeLine: "Creature — Bear",
        oracleText,
        power: "2",
        toughness: "2",
    });
}

const refused = (card: ReturnType<typeof oracleCard>) =>
    compileCard(card).state === "unparsed";

describe("block trigger heads — refusals (CR 509.3)", () => {
    it("the control bodies compile behind the accepted heads", () => {
        expect(
            refused(
                creature(
                    "Whenever a creature you control blocks, it gets +1/+1 until end of turn."
                )
            )
        ).toBe(false);
        expect(
            refused(
                creature(
                    "Whenever this creature becomes blocked by a creature, destroy that creature."
                )
            )
        ).toBe(false);
    });

    it("refuses 'it' behind a per-pair head on another subject: the firing names two creatures (CR 608.2h)", () => {
        expect(
            refused(
                creature(
                    "Whenever a creature you control becomes blocked by a creature, it gets +1/+1 until end of turn."
                )
            )
        ).toBe(true);
    });

    it("refuses 'that creature' behind a per-pair head on the host: the other combatant is not the source's (CR 509.1h)", () => {
        expect(
            refused(
                creature(
                    "Whenever equipped creature becomes blocked by a creature, destroy that creature."
                )
            )
        ).toBe(true);
    });

    it("refuses 'one or more creatures … become blocked': no once-per-batch block head (CR 603.2c)", () => {
        expect(
            refused(
                creature(
                    "Whenever one or more creatures you control become blocked, you gain 1 life."
                )
            )
        ).toBe(true);
    });

    it("refuses a narrowed object: 'blocks a creature with flying' is not 'a creature'", () => {
        expect(
            refused(
                creature(
                    "Whenever this creature blocks a creature with flying, it gets +1/+1 until end of turn."
                )
            )
        ).toBe(true);
    });
});

describe("block trigger heads — the object filter (CR 509.3b, CR 509.3d)", () => {
    it.each([
        [
            "Whenever this creature becomes blocked by a Wall",
            {
                kind: "becomes-blocked",
                scope: "self",
                perPair: true,
                objectFilter: { subtypes: ["Wall"] },
            },
        ],
        [
            "Whenever this creature becomes blocked by a white creature",
            {
                kind: "becomes-blocked",
                scope: "self",
                perPair: true,
                objectFilter: { colors: ["W"] },
            },
        ],
        [
            "Whenever this creature blocks or becomes blocked by a green or white creature",
            {
                kind: "blocks-or-becomes-blocked",
                scope: "self",
                perPair: true,
                objectFilter: { colors: ["G", "W"] },
            },
        ],
        [
            "Whenever this creature blocks or becomes blocked by one or more blue and/or black creatures",
            {
                kind: "blocks-or-becomes-blocked",
                scope: "self",
                perPair: true,
                objectFilter: { colors: ["U", "B"] },
                oneOrMore: true,
            },
        ],
        [
            "Whenever this creature blocks or becomes blocked by one or more Orcs",
            {
                kind: "blocks-or-becomes-blocked",
                scope: "self",
                perPair: true,
                objectFilter: { subtypes: ["Orc"] },
                oneOrMore: true,
            },
        ],
        [
            "Whenever enchanted creature blocks or becomes blocked by a creature with toughness 3 or less",
            {
                kind: "blocks-or-becomes-blocked",
                scope: "host",
                perPair: true,
                objectFilter: { toughnessAtMost: 3 },
            },
        ],
        [
            "Whenever equipped creature blocks or becomes blocked by one or more creatures",
            {
                kind: "blocks-or-becomes-blocked",
                scope: "host",
                perPair: true,
                oneOrMore: true,
            },
        ],
        [
            "Whenever a creature blocks a black or red creature",
            {
                kind: "blocks",
                scope: "any",
                perPair: true,
                objectFilter: { colors: ["B", "R"] },
            },
        ],
    ])("%s", (span, head) => {
        expect(matchSubjectHead(span)).toEqual(head);
    });

    it.each([
        // CR 509.3f — the pair event snapshots no power, no keyword, no
        // equipment and no damage: a bound on any of them would fail closed.
        "Whenever this creature blocks or becomes blocked by a creature with power 1 or less",
        "Whenever this creature blocks a creature with flying",
        "Whenever this creature blocks or becomes blocked by an equipped creature",
        "Whenever this creature blocks or becomes blocked by a creature that has been dealt damage this turn",
        // A negated object is no reading here.
        "Whenever this creature blocks or becomes blocked by a non-Wall creature",
        "Whenever this creature blocks or becomes blocked by a nonblack creature",
        // A controller or "another" on the object is no printed form.
        "Whenever this creature becomes blocked by a creature you control",
        "Whenever this creature becomes blocked by another creature",
        // A non-creature object never blocks or attacks.
        "Whenever this creature becomes blocked by an artifact",
        // A colour word twice is no reading.
        "Whenever this creature becomes blocked by a white white creature",
    ])("refuses: %s", (span) => {
        expect(matchSubjectHead(span)).toBeNull();
        expect(matchSelfHead(span)).toBeNull();
    });
});
