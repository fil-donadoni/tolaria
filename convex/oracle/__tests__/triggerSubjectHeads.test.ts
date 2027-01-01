// The shared TRIGGER SUBJECT (ADR 0182, issue #9784): "when[ever] <subject>
// <verb>", the subject — an article, a narrowed noun, an optional controller —
// read ONCE (`triggerSubject.ts`) and offered to every head verb whose engine
// head can carry it (`triggerSubjectHeads.ts`).
//
//  1. GOLDEN — one real corpus card per accepted form, compiled whole.
//  2. ONE SUBJECT, MANY VERBS — the same subject read behind every verb that
//     takes it, into the same scope and filter.
//  3. REFUSALS — a narrowing the verb's event does not snapshot, a word the
//     subject grammar does not read, a scope the verb's head does not take.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { triggerHeadRule } from "../grammar/shared/triggerHead";
import { readTriggerSubject } from "../grammar/shared/triggerSubject";
import {
    matchSubjectHead,
    SUBJECT_HEAD_VERBS,
} from "../grammar/shared/triggerSubjectHeads";
import { oracleCard, parseContext } from "./oracle.fixture";

const GOLDENS: readonly (readonly [
    string,
    Parameters<typeof oracleCard>[0],
    unknown,
])[] = [
    [
        "a card type you control — Landfall (CR 603.6a + 205.2a)",
        {
            name: "Akoum Hellhound",
            manaCost: "{R}",
            typeLine: "Creature — Elemental Dog",
            oracleText:
                "Landfall — Whenever a land you control enters, this creature gets +2/+2 until end of turn.",
            power: "0",
            toughness: "1",
        },
        {
            name: "Akoum Hellhound",
            types: ["Creature"],
            subtypes: ["Elemental", "Dog"],
            manaCost: { R: 1 },
            power: 0,
            toughness: 1,
            oracleText:
                "Landfall — Whenever a land you control enters, this creature gets +2/+2 until end of turn.",
            triggerDescriptors: [
                {
                    id: "akoum-hellhound-trigger",
                    oracleText:
                        "Landfall — Whenever a land you control enters, this creature gets +2/+2 until end of turn.",
                    head: {
                        kind: "entered",
                        scope: "yours",
                        filter: { types: ["Land"] },
                    },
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
        "a card type, no controller (CR 603.6a)",
        {
            name: "Battered Golem",
            manaCost: "{3}",
            typeLine: "Artifact Creature — Golem",
            oracleText:
                "This creature doesn't untap during your untap step.\nWhenever an artifact enters, you may untap this creature.",
            power: "3",
            toughness: "2",
        },
        {
            name: "Battered Golem",
            types: ["Artifact", "Creature"],
            subtypes: ["Golem"],
            manaCost: { X: 3 },
            power: 3,
            toughness: 2,
            oracleText:
                "This creature doesn't untap during your untap step.\nWhenever an artifact enters, you may untap this creature.",
            staticAbilities: ["does-not-untap"],
            triggerDescriptors: [
                {
                    id: "battered-golem-trigger",
                    oracleText:
                        "Whenever an artifact enters, you may untap this creature.",
                    head: {
                        kind: "entered",
                        scope: "any",
                        filter: { types: ["Artifact"] },
                    },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Untap this creature?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may1" },
                            then: [
                                {
                                    op: "tapUntap",
                                    action: "untap",
                                    target: { ref: "$source" },
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    ],
    [
        "a subtype you control (CR 205.3)",
        {
            name: "Vigilante Justice",
            manaCost: "{3}{R}",
            typeLine: "Enchantment",
            oracleText:
                "Whenever a Human you control enters, this enchantment deals 1 damage to any target.",
            power: undefined,
            toughness: undefined,
        },
        {
            name: "Vigilante Justice",
            types: ["Enchantment"],
            manaCost: { X: 3, R: 1 },
            oracleText:
                "Whenever a Human you control enters, this enchantment deals 1 damage to any target.",
            triggerDescriptors: [
                {
                    id: "vigilante-justice-trigger",
                    oracleText:
                        "Whenever a Human you control enters, this enchantment deals 1 damage to any target.",
                    head: {
                        kind: "entered",
                        scope: "yours",
                        filter: { subtypes: ["Human"] },
                    },
                    targetRequirement: { type: "any", count: 1 },
                    effects: [
                        { op: "dealDamage", amount: 1, to: { target: 0 } },
                    ],
                },
            ],
        },
    ],
    [
        "another nontoken subtype, no controller (CR 111.1)",
        {
            name: "Wirewood Hivemaster",
            manaCost: "{1}{G}",
            typeLine: "Creature — Elf",
            oracleText:
                "Whenever another nontoken Elf enters, you may create a 1/1 green Insect creature token.",
            power: "1",
            toughness: "1",
        },
        {
            name: "Wirewood Hivemaster",
            types: ["Creature"],
            subtypes: ["Elf"],
            manaCost: { X: 1, G: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "Whenever another nontoken Elf enters, you may create a 1/1 green Insect creature token.",
            triggerDescriptors: [
                {
                    id: "wirewood-hivemaster-trigger",
                    oracleText:
                        "Whenever another nontoken Elf enters, you may create a 1/1 green Insect creature token.",
                    head: {
                        kind: "entered",
                        scope: "any-other",
                        filter: { subtypes: ["Elf"], isToken: false },
                    },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Create a 1/1 green Insect creature token?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may1" },
                            then: [
                                {
                                    op: "createToken",
                                    token: {
                                        name: "Insect",
                                        types: ["Creature"],
                                        subtypes: ["Insect"],
                                        power: 1,
                                        toughness: 1,
                                        colors: ["G"],
                                    },
                                    controller: "controller",
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    ],
    [
        "a power floor on another creature of yours (CR 208.1) — Garruk's Packleader",
        {
            name: "Garruk's Packleader",
            manaCost: "{4}{G}",
            typeLine: "Creature — Beast",
            oracleText:
                "Whenever another creature you control with power 3 or greater enters, you may draw a card.",
            power: "4",
            toughness: "4",
        },
        {
            name: "Garruk's Packleader",
            types: ["Creature"],
            subtypes: ["Beast"],
            manaCost: { X: 4, G: 1 },
            power: 4,
            toughness: 4,
            oracleText:
                "Whenever another creature you control with power 3 or greater enters, you may draw a card.",
            triggerDescriptors: [
                {
                    id: "garruk-s-packleader-trigger",
                    oracleText:
                        "Whenever another creature you control with power 3 or greater enters, you may draw a card.",
                    head: {
                        kind: "entered",
                        scope: "another-yours",
                        filter: { types: ["Creature"], powerAtLeast: 3 },
                    },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Draw a card?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may1" },
                            then: [
                                { op: "draw", player: "controller", count: 1 },
                            ],
                        },
                    ],
                },
            ],
        },
    ],
    [
        'a "<subtype> creature" noun behind dies (CR 700.4 + 205.3m)',
        {
            name: "Village Cannibals",
            manaCost: "{2}{B}",
            typeLine: "Creature — Human",
            oracleText:
                "Whenever another Human creature dies, put a +1/+1 counter on this creature.",
            power: "2",
            toughness: "2",
        },
        {
            name: "Village Cannibals",
            types: ["Creature"],
            subtypes: ["Human"],
            manaCost: { X: 2, B: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Whenever another Human creature dies, put a +1/+1 counter on this creature.",
            triggerDescriptors: [
                {
                    id: "village-cannibals-trigger",
                    oracleText:
                        "Whenever another Human creature dies, put a +1/+1 counter on this creature.",
                    head: {
                        kind: "died",
                        scope: "any-other",
                        filter: { subtypes: ["Human"] },
                    },
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$source" },
                            count: 1,
                        },
                    ],
                },
            ],
        },
    ],
    [
        "a serial subtype list behind combat damage (CR 510.1 + 205.3)",
        {
            name: "Spawning Kraken",
            manaCost: "{5}{U}",
            typeLine: "Creature — Kraken",
            oracleText:
                "Whenever a Kraken, Leviathan, Octopus, or Serpent you control deals combat damage to a player, create a 9/9 blue Kraken creature token.",
            power: "6",
            toughness: "6",
        },
        {
            name: "Spawning Kraken",
            types: ["Creature"],
            subtypes: ["Kraken"],
            manaCost: { X: 5, U: 1 },
            power: 6,
            toughness: 6,
            oracleText:
                "Whenever a Kraken, Leviathan, Octopus, or Serpent you control deals combat damage to a player, create a 9/9 blue Kraken creature token.",
            triggerDescriptors: [
                {
                    id: "spawning-kraken-trigger",
                    oracleText:
                        "Whenever a Kraken, Leviathan, Octopus, or Serpent you control deals combat damage to a player, create a 9/9 blue Kraken creature token.",
                    head: {
                        kind: "damage-dealt",
                        source: "yours",
                        sourceFilter: {
                            types: ["Creature"],
                            subtypes: [
                                "Kraken",
                                "Leviathan",
                                "Octopus",
                                "Serpent",
                            ],
                        },
                        recipient: "player",
                        combat: true,
                    },
                    effects: [
                        {
                            op: "createToken",
                            token: {
                                name: "Kraken",
                                types: ["Creature"],
                                subtypes: ["Kraken"],
                                power: 9,
                                toughness: 9,
                                colors: ["U"],
                            },
                            controller: "controller",
                        },
                    ],
                },
            ],
        },
    ],
    [
        'a card type behind "is put into a graveyard from the battlefield" (CR 603.6c)',
        {
            name: "Femeref Enchantress",
            manaCost: "{G}{W}",
            typeLine: "Creature — Human Druid",
            oracleText:
                "Whenever an enchantment is put into a graveyard from the battlefield, draw a card.",
            power: "1",
            toughness: "2",
        },
        {
            name: "Femeref Enchantress",
            types: ["Creature"],
            subtypes: ["Human", "Druid"],
            manaCost: { W: 1, G: 1 },
            power: 1,
            toughness: 2,
            oracleText:
                "Whenever an enchantment is put into a graveyard from the battlefield, draw a card.",
            triggerDescriptors: [
                {
                    id: "femeref-enchantress-trigger",
                    oracleText:
                        "Whenever an enchantment is put into a graveyard from the battlefield, draw a card.",
                    head: {
                        kind: "left-to-graveyard",
                        scope: "any",
                        filter: { types: ["Enchantment"] },
                    },
                    effects: [{ op: "draw", player: "controller", count: 1 }],
                },
            ],
        },
    ],
    [
        "an opponent's creature behind becomes tapped (CR 701.26a)",
        {
            name: "Gideon's Avenger",
            manaCost: "{1}{W}{W}",
            typeLine: "Creature — Human Soldier",
            oracleText:
                "Whenever a creature an opponent controls becomes tapped, put a +1/+1 counter on this creature.",
            power: "2",
            toughness: "2",
        },
        {
            name: "Gideon's Avenger",
            types: ["Creature"],
            subtypes: ["Human", "Soldier"],
            manaCost: { X: 1, W: 2 },
            power: 2,
            toughness: 2,
            oracleText:
                "Whenever a creature an opponent controls becomes tapped, put a +1/+1 counter on this creature.",
            triggerDescriptors: [
                {
                    id: "gideon-s-avenger-trigger",
                    oracleText:
                        "Whenever a creature an opponent controls becomes tapped, put a +1/+1 counter on this creature.",
                    head: {
                        kind: "tapped",
                        scope: "opponents",
                        filter: { types: ["Creature"] },
                    },
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$source" },
                            count: 1,
                        },
                    ],
                },
            ],
        },
    ],
    [
        "another creature of yours behind attacks (CR 508.3a)",
        {
            name: "Glory Bearers",
            manaCost: "{3}{W}",
            typeLine: "Enchantment Creature — Human Cleric",
            oracleText:
                "Whenever another creature you control attacks, it gets +0/+1 until end of turn.",
            power: "3",
            toughness: "4",
        },
        {
            name: "Glory Bearers",
            types: ["Enchantment", "Creature"],
            subtypes: ["Human", "Cleric"],
            manaCost: { X: 3, W: 1 },
            power: 3,
            toughness: 4,
            oracleText:
                "Whenever another creature you control attacks, it gets +0/+1 until end of turn.",
            triggerDescriptors: [
                {
                    id: "glory-bearers-trigger",
                    oracleText:
                        "Whenever another creature you control attacks, it gets +0/+1 until end of turn.",
                    head: { kind: "attacks", scope: "another-yours" },
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$event.combatant" },
                            power: 0,
                            toughness: 1,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    ],
    [
        "another permanent of yours behind leaves the battlefield (CR 603.6c)",
        {
            name: "Angelic Sleuth",
            manaCost: "{2}{W}",
            typeLine: "Creature — Angel Advisor",
            oracleText:
                'Flying\nWhenever another permanent you control leaves the battlefield, if it had counters on it, investigate. (Create a Clue token. It\'s an artifact with "{2}, Sacrifice this token: Draw a card.")',
            power: "2",
            toughness: "3",
        },
        {
            name: "Angelic Sleuth",
            types: ["Creature"],
            subtypes: ["Angel", "Advisor"],
            manaCost: { X: 2, W: 1 },
            power: 2,
            toughness: 3,
            oracleText:
                'Flying\nWhenever another permanent you control leaves the battlefield, if it had counters on it, investigate. (Create a Clue token. It\'s an artifact with "{2}, Sacrifice this token: Draw a card.")',
            staticAbilities: ["flying"],
            triggerDescriptors: [
                {
                    id: "angelic-sleuth-trigger",
                    oracleText:
                        "Whenever another permanent you control leaves the battlefield, if it had counters on it, investigate.",
                    head: { kind: "left", scope: "another-yours" },
                    condition: { kind: "has-counters", object: "departed" },
                    effects: [
                        {
                            op: "createToken",
                            token: {
                                name: "Clue",
                                types: ["Artifact"],
                                subtypes: ["Clue"],
                                activatedAbilities: [
                                    {
                                        id: "sacrifice-draw",
                                        oracleText:
                                            "{2}, Sacrifice this token: Draw a card.",
                                        cost: {
                                            mana: { generic: 2 },
                                            sacrifice: true,
                                        },
                                        useStack: true,
                                        effects: [
                                            {
                                                op: "draw",
                                                player: "controller",
                                                count: 1,
                                            },
                                        ],
                                    },
                                ],
                            },
                            controller: "controller",
                        },
                    ],
                },
            ],
        },
    ],
    [
        'the "when" opener (CR 603.1)',
        {
            name: "Timid Drake",
            manaCost: "{2}{U}",
            typeLine: "Creature — Drake",
            oracleText:
                "Flying\nWhen another creature enters, return this creature to its owner's hand.",
            power: "3",
            toughness: "3",
        },
        {
            name: "Timid Drake",
            types: ["Creature"],
            subtypes: ["Drake"],
            manaCost: { X: 2, U: 1 },
            power: 3,
            toughness: 3,
            oracleText:
                "Flying\nWhen another creature enters, return this creature to its owner's hand.",
            staticAbilities: ["flying"],
            triggerDescriptors: [
                {
                    id: "timid-drake-trigger",
                    oracleText:
                        "When another creature enters, return this creature to its owner's hand.",
                    head: {
                        kind: "entered",
                        scope: "any-other",
                        filter: { types: ["Creature"] },
                    },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            to: "hand",
                        },
                    ],
                },
            ],
        },
    ],
];

describe("shared trigger subject — golden fixtures (ADR 0182)", () => {
    it.each(GOLDENS)("%s", (_form, card, expected) => {
        const outcome = compileCard(oracleCard(card));
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(sortKeys(expected));
    });
});

/** The head a span compiles to, or `null` when the head rule refuses it. */
function head(span: string) {
    const parsed = triggerHeadRule.run(span, parseContext());
    return parsed.ok ? parsed.value : null;
}

describe("shared trigger subject — one subject, every verb that takes it", () => {
    it("reads the subject once, whatever verb follows", () => {
        expect(readTriggerSubject("another Goblin you control")).toEqual({
            scope: "another-yours",
            filter: { subtypes: ["Goblin"] },
        });
    });

    it("offers the same subject to five verbs, one scope and one filter behind each", () => {
        const subject = "Whenever another Goblin you control";
        expect(head(`${subject} enters`)).toEqual({
            kind: "enters",
            scope: "another-yours",
            creaturesOnly: false,
            filter: { subtypes: ["Goblin"] },
        });
        expect(head(`${subject} dies`)).toEqual({
            kind: "dies",
            scope: "another-yours",
            filter: { subtypes: ["Goblin"] },
        });
        expect(head(`${subject} leaves the battlefield`)).toEqual({
            kind: "leaves",
            scope: "another-yours",
            filter: { subtypes: ["Goblin"] },
        });
        expect(
            head(`${subject} is put into a graveyard from the battlefield`)
        ).toEqual({
            kind: "left-to-graveyard",
            scope: "another-yours",
            filter: { subtypes: ["Goblin"] },
        });
        expect(head(`${subject} becomes tapped`)).toEqual({
            kind: "becomes-tapped",
            scope: "another-yours",
            filter: { subtypes: ["Goblin"] },
        });
    });

    it("offers the bare creature noun to the creature-only verbs", () => {
        expect(head("Whenever a creature you control attacks")).toEqual({
            kind: "attacks",
            scope: "yours",
        });
        expect(
            head("Whenever a creature an opponent controls attacks")
        ).toEqual({ kind: "attacks", scope: "opponents" });
        expect(
            head(
                "Whenever a Goblin you control deals combat damage to a player"
            )
        ).toEqual({
            kind: "damage-dealt",
            source: "creature-yours",
            recipient: "player",
            combat: true,
            sourceFilter: { subtypes: ["Goblin"] },
        });
    });

    it("reads \"you don't control\" as an opponent's (CR 102.2, two-player)", () => {
        expect(head("Whenever a creature you don't control dies")).toEqual({
            kind: "dies",
            scope: "opponents",
        });
    });

    it("offers one subject to every verb in the frame", () => {
        expect(SUBJECT_HEAD_VERBS.length).toBeGreaterThanOrEqual(3);
        for (const verb of SUBJECT_HEAD_VERBS)
            expect(
                matchSubjectHead(`Whenever a creature you control ${verb}`),
                verb
            ).not.toBeNull();
    });
});

describe("shared trigger subject — refused neighbours (ADR 0105 § 2)", () => {
    it('"it" behind a subject-scoped becomes tapped names the tapped permanent, never the source (CR 608.2h)', () => {
        // The tapped permanent is the one the event names
        // (`PERMANENT_TAPPED.permanentId`), not the object the ability is
        // printed on.
        const outcome = compileCard(
            oracleCard({
                name: "Test Enchantment",
                typeLine: "Enchantment",
                power: undefined,
                toughness: undefined,
                oracleText:
                    "Whenever a creature an opponent controls becomes tapped, put a +1/+1 counter on it.",
            })
        );
        expect(outcome.state).not.toBe("unparsed");
        if (outcome.state === "unparsed") return;
        expect(outcome.definition.triggerDescriptors?.[0]?.effects).toEqual([
            {
                op: "counters",
                action: "add",
                counter: "+1/+1",
                target: { ref: "$event.permanentId" },
                count: 1,
            },
        ]);
    });

    it.each([
        // The died event snapshots no colour: a colour filter would never match.
        ["a colour behind dies", "Whenever a green creature dies"],
        // The died event snapshots no token flag.
        [
            "nontoken behind dies",
            "Whenever a nontoken creature you control dies",
        ],
        // The left event snapshots no token flag.
        [
            "a token behind leaves the battlefield",
            "Whenever a token you control leaves the battlefield",
        ],
        // A noncreature noun behind a creature-only verb.
        ["an artifact behind dies", "Whenever an artifact you control dies"],
        // A word the subject grammar does not read.
        ["a supertype", "Whenever a legendary creature you control enters"],
        [
            "a keyword narrowing",
            "Whenever a creature you control with flying attacks",
        ],
        ["a status word", "Whenever a modified creature you control dies"],
        // "Another" beside an opponent's: no printed form.
        [
            "another of an opponent's",
            "Whenever another creature an opponent controls enters",
        ],
        // A scope the combat-damage head does not take.
        [
            "combat damage by any player's creature",
            "Whenever a Goblin deals combat damage to a player",
        ],
        // A verb whose head takes only the source.
        [
            "a subject behind is turned face up",
            "Whenever a permanent you control is turned face up",
        ],
        // A plural verb behind a singular subject, and the reverse.
        [
            "a singular subject, a plural verb",
            "Whenever a land you control enter",
        ],
        [
            "a plural subject, a singular verb",
            "Whenever one or more lands you control enters",
        ],
    ])("%s is not read", (_label, span) => {
        expect(head(span)).toBeNull();
    });
});
