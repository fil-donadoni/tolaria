// Two more classes of the shared TRIGGER SUBJECT (ADR 0182, issue #9785),
// read once (`triggerSubject.ts`) and offered to every head verb whose engine
// head can carry them (`triggerSubjectHeads.ts`):
//
//  - the HOST — "equipped creature", "enchanted land", "enchanted permanent"
//    (CR 301.5a, CR 303.4b): the permanent the source is attached to;
//  - "THIS OR ANOTHER" — "this creature or another Zombie you control"
//    (CR 201.5 + CR 109.2): the source and every other permanent the phrase
//    names, read as the phrase without "another".
//
//  1. GOLDEN — one real corpus card per accepted form, compiled whole.
//  2. ONE SUBJECT, MANY VERBS — each class read behind every verb that takes
//     it.
//  3. REFUSALS — a verb with no head for the class, a narrowing that binds
//     the other half alone, a host nothing can be attached to.
//  4. LOWERING — the "this or another" collapse holds only for a card printed
//     as one of the permanents the phrase names.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { triggerHeadRule } from "../grammar/shared/triggerHead";
import {
    readHostSubject,
    readSelfOrAnotherSubject,
} from "../grammar/shared/triggerSubject";
import { matchSubjectHead } from "../grammar/shared/triggerSubjectHeads";
import { oracleCard, parseContext } from "./oracle.fixture";

const GOLDENS: readonly (readonly [
    string,
    Parameters<typeof oracleCard>[0],
    unknown,
])[] = [
    [
        'the host attacks — "it" is the attacker (CR 301.5a + CR 508.3a)',
        {
            name: "Armory of Iroas",
            manaCost: "{2}",
            typeLine: "Artifact — Equipment",
            oracleText:
                "Whenever equipped creature attacks, put a +1/+1 counter on it.\nEquip {2} ({2}: Attach to target creature you control. Equip only as a sorcery.)",
            power: undefined,
            toughness: undefined,
        },
        {
            name: "Armory of Iroas",
            types: ["Artifact"],
            subtypes: ["Equipment"],
            manaCost: { X: 2 },
            oracleText:
                "Whenever equipped creature attacks, put a +1/+1 counter on it.\nEquip {2} ({2}: Attach to target creature you control. Equip only as a sorcery.)",
            activatedAbilities: [
                {
                    id: "armory-of-iroas-equip",
                    oracleText: "Equip {2}",
                    cost: { mana: { generic: 2 } },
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
                    id: "armory-of-iroas-trigger",
                    oracleText:
                        "Whenever equipped creature attacks, put a +1/+1 counter on it.",
                    head: { kind: "attacks", scope: "host" },
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$event.combatant" },
                            count: 1,
                        },
                    ],
                },
            ],
        },
    ],
    [
        "the host deals combat damage to a player (CR 301.5a + CR 510.1)",
        {
            name: "Rogue's Gloves",
            manaCost: "{2}",
            typeLine: "Artifact — Equipment",
            oracleText:
                "Whenever equipped creature deals combat damage to a player, you may draw a card.\nEquip {2} ({2}: Attach to target creature you control. Equip only as a sorcery.)",
            power: undefined,
            toughness: undefined,
        },
        {
            name: "Rogue's Gloves",
            types: ["Artifact"],
            subtypes: ["Equipment"],
            manaCost: { X: 2 },
            oracleText:
                "Whenever equipped creature deals combat damage to a player, you may draw a card.\nEquip {2} ({2}: Attach to target creature you control. Equip only as a sorcery.)",
            activatedAbilities: [
                {
                    id: "rogue-s-gloves-equip",
                    oracleText: "Equip {2}",
                    cost: { mana: { generic: 2 } },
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
                    id: "rogue-s-gloves-trigger",
                    oracleText:
                        "Whenever equipped creature deals combat damage to a player, you may draw a card.",
                    head: {
                        kind: "damage-dealt",
                        source: "host",
                        recipient: "player",
                        combat: true,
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
        "the host dies — an Equipment (CR 301.5a + CR 700.4)",
        {
            name: "Sylvok Lifestaff",
            manaCost: "{1}",
            typeLine: "Artifact — Equipment",
            oracleText:
                "Equipped creature gets +1/+0.\nWhenever equipped creature dies, you gain 3 life.\nEquip {1}",
            power: undefined,
            toughness: undefined,
        },
        {
            name: "Sylvok Lifestaff",
            types: ["Artifact"],
            subtypes: ["Equipment"],
            manaCost: { X: 1 },
            oracleText:
                "Equipped creature gets +1/+0.\nWhenever equipped creature dies, you gain 3 life.\nEquip {1}",
            activatedAbilities: [
                {
                    id: "sylvok-lifestaff-equip",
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
                    id: "sylvok-lifestaff-trigger",
                    oracleText:
                        "Whenever equipped creature dies, you gain 3 life.",
                    head: { kind: "died", scope: "host" },
                    effects: [
                        { op: "gainLife", player: "controller", amount: 3 },
                    ],
                },
            ],
            compiledStaticEffects: [
                { kind: "pt-buff", appliesTo: "host", power: 1, toughness: 0 },
            ],
        },
    ],
    [
        'the enchanted land becomes tapped — "it" is the host (CR 303.4b + CR 701.26a)',
        {
            name: "Blight",
            manaCost: "{B}{B}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant land\nWhen enchanted land becomes tapped, destroy it.",
            power: undefined,
            toughness: undefined,
        },
        {
            name: "Blight",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { B: 2 },
            oracleText:
                "Enchant land\nWhen enchanted land becomes tapped, destroy it.",
            triggerDescriptors: [
                {
                    id: "blight-trigger",
                    oracleText:
                        "When enchanted land becomes tapped, destroy it.",
                    head: { kind: "tapped", scope: "host" },
                    effects: [{ op: "destroy", target: { ref: "$host" } }],
                },
            ],
            targetRequirement: { type: "Land", count: 1 },
        },
    ],
    [
        "the enchanted permanent becomes tapped (CR 303.4b + CR 701.26a)",
        {
            name: "Brink of Disaster",
            manaCost: "{2}{B}{B}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature or land\nWhen enchanted permanent becomes tapped, destroy it.",
            power: undefined,
            toughness: undefined,
        },
        {
            name: "Brink of Disaster",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { X: 2, B: 2 },
            oracleText:
                "Enchant creature or land\nWhen enchanted permanent becomes tapped, destroy it.",
            triggerDescriptors: [
                {
                    id: "brink-of-disaster-trigger",
                    oracleText:
                        "When enchanted permanent becomes tapped, destroy it.",
                    head: { kind: "tapped", scope: "host" },
                    effects: [{ op: "destroy", target: { ref: "$host" } }],
                },
            ],
            targetRequirement: { type: ["Creature", "Land"], count: 1 },
        },
    ],
    [
        "this or another card type you control enters — Constellation (CR 201.5 + CR 603.6a)",
        {
            name: "Eidolon of Blossoms",
            manaCost: "{2}{G}{G}",
            typeLine: "Enchantment Creature — Spirit",
            oracleText:
                "Constellation — Whenever this creature or another enchantment you control enters, draw a card.",
            power: "2",
            toughness: "2",
        },
        {
            name: "Eidolon of Blossoms",
            types: ["Enchantment", "Creature"],
            subtypes: ["Spirit"],
            manaCost: { X: 2, G: 2 },
            power: 2,
            toughness: 2,
            oracleText:
                "Constellation — Whenever this creature or another enchantment you control enters, draw a card.",
            triggerDescriptors: [
                {
                    id: "eidolon-of-blossoms-trigger",
                    oracleText:
                        "Constellation — Whenever this creature or another enchantment you control enters, draw a card.",
                    head: {
                        kind: "entered",
                        scope: "yours",
                        filter: { types: ["Enchantment"] },
                    },
                    effects: [{ op: "draw", player: "controller", count: 1 }],
                },
            ],
        },
    ],
    [
        "this or another card type, no controller, enters (CR 201.5 + CR 603.6a)",
        {
            name: "Serum Tank",
            manaCost: "{3}",
            typeLine: "Artifact",
            oracleText:
                "Whenever this artifact or another artifact enters, put a charge counter on this artifact.\n{3}, {T}, Remove a charge counter from this artifact: Draw a card.",
            power: undefined,
            toughness: undefined,
        },
        {
            name: "Serum Tank",
            types: ["Artifact"],
            manaCost: { X: 3 },
            oracleText:
                "Whenever this artifact or another artifact enters, put a charge counter on this artifact.\n{3}, {T}, Remove a charge counter from this artifact: Draw a card.",
            activatedAbilities: [
                {
                    id: "serum-tank-ability",
                    oracleText:
                        "{3}, {T}, Remove a charge counter from this artifact: Draw a card.",
                    cost: {
                        mana: { X: 3 },
                        tap: true,
                        removeCounter: { type: "charge", count: 1 },
                    },
                    useStack: true,
                    effects: [{ op: "draw", player: "controller", count: 1 }],
                },
            ],
            triggerDescriptors: [
                {
                    id: "serum-tank-trigger",
                    oracleText:
                        "Whenever this artifact or another artifact enters, put a charge counter on this artifact.",
                    head: {
                        kind: "entered",
                        scope: "any",
                        filter: { types: ["Artifact"] },
                    },
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "charge",
                            target: { ref: "$source" },
                            count: 1,
                        },
                    ],
                },
            ],
        },
    ],
    [
        "this or another creature you control dies (CR 201.5 + CR 700.4)",
        {
            name: "Zulaport Cutthroat",
            manaCost: "{1}{B}",
            typeLine: "Creature — Human Rogue Ally",
            oracleText:
                "Whenever this creature or another creature you control dies, each opponent loses 1 life and you gain 1 life.",
            power: "1",
            toughness: "1",
        },
        {
            name: "Zulaport Cutthroat",
            types: ["Creature"],
            subtypes: ["Human", "Rogue", "Ally"],
            manaCost: { X: 1, B: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "Whenever this creature or another creature you control dies, each opponent loses 1 life and you gain 1 life.",
            triggerDescriptors: [
                {
                    id: "zulaport-cutthroat-trigger",
                    oracleText:
                        "Whenever this creature or another creature you control dies, each opponent loses 1 life and you gain 1 life.",
                    head: { kind: "died", scope: "yours" },
                    effects: [
                        { op: "loseLife", player: "opponent", amount: 1 },
                        { op: "gainLife", player: "controller", amount: 1 },
                    ],
                },
            ],
        },
    ],
    [
        "this or another creature, no controller, dies (CR 201.5 + CR 700.4)",
        {
            name: "Blood Artist",
            manaCost: "{1}{B}",
            typeLine: "Creature — Vampire",
            oracleText:
                "Whenever this creature or another creature dies, target player loses 1 life and you gain 1 life.",
            power: "0",
            toughness: "1",
        },
        {
            name: "Blood Artist",
            types: ["Creature"],
            subtypes: ["Vampire"],
            manaCost: { X: 1, B: 1 },
            power: 0,
            toughness: 1,
            oracleText:
                "Whenever this creature or another creature dies, target player loses 1 life and you gain 1 life.",
            triggerDescriptors: [
                {
                    id: "blood-artist-trigger",
                    oracleText:
                        "Whenever this creature or another creature dies, target player loses 1 life and you gain 1 life.",
                    head: { kind: "died", scope: "any" },
                    targetRequirement: { type: "player", count: 1 },
                    effects: [
                        { op: "loseLife", player: { target: 0 }, amount: 1 },
                        { op: "gainLife", player: "controller", amount: 1 },
                    ],
                },
            ],
        },
    ],
    [
        "this or another creature type you control dies (CR 205.3m + CR 700.4)",
        {
            name: "Undead Augur",
            manaCost: "{B}{B}",
            typeLine: "Creature — Zombie Wizard",
            oracleText:
                "Whenever this creature or another Zombie you control dies, you draw a card and lose 1 life.",
            power: "2",
            toughness: "2",
        },
        {
            name: "Undead Augur",
            types: ["Creature"],
            subtypes: ["Zombie", "Wizard"],
            manaCost: { B: 2 },
            power: 2,
            toughness: 2,
            oracleText:
                "Whenever this creature or another Zombie you control dies, you draw a card and lose 1 life.",
            triggerDescriptors: [
                {
                    id: "undead-augur-trigger",
                    oracleText:
                        "Whenever this creature or another Zombie you control dies, you draw a card and lose 1 life.",
                    head: {
                        kind: "died",
                        scope: "yours",
                        filter: { subtypes: ["Zombie"] },
                    },
                    effects: [
                        { op: "draw", player: "controller", count: 1 },
                        { op: "loseLife", player: "controller", amount: 1 },
                    ],
                },
            ],
        },
    ],
];

describe("host and this-or-another trigger subjects — golden fixtures (ADR 0182)", () => {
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

describe("the host — one subject, every verb with a host head (CR 301.5a, CR 303.4b)", () => {
    it("reads the host once: the noun is kept, it narrows nothing", () => {
        expect(readHostSubject("equipped creature")).toEqual({
            noun: "Creature",
        });
        expect(readHostSubject("enchanted land")).toEqual({ noun: "Land" });
        expect(readHostSubject("enchanted permanent")).toEqual({
            noun: "permanent",
        });
    });

    it("offers the same host to five verbs", () => {
        const subject = "Whenever equipped creature";
        expect(head(`${subject} attacks`)).toEqual({
            kind: "attacks",
            scope: "host",
        });
        expect(head(`${subject} dies`)).toEqual({
            kind: "dies",
            scope: "host",
        });
        expect(head(`${subject} becomes tapped`)).toEqual({
            kind: "becomes-tapped",
            scope: "host",
        });
        expect(head(`${subject} deals combat damage to a player`)).toEqual({
            kind: "damage-dealt",
            source: "host",
            recipient: "player",
            combat: true,
        });
        expect(
            head(`${subject} becomes the target of a spell or ability`)
        ).toEqual({ kind: "becomes-target", scope: "host" });
    });

    it('reads "when" and "whenever", and an Aura\'s host of any noun, alike', () => {
        expect(head("When enchanted land becomes tapped")).toEqual({
            kind: "becomes-tapped",
            scope: "host",
        });
        expect(head("Whenever enchanted artifact becomes tapped")).toEqual({
            kind: "becomes-tapped",
            scope: "host",
        });
        expect(head("Whenever enchanted creature attacks")).toEqual({
            kind: "attacks",
            scope: "host",
        });
    });
});

describe("this or another — one subject, every verb with an or-self head (CR 201.5, CR 109.2)", () => {
    it('reads the phrase as the phrase without "another"', () => {
        expect(
            readSelfOrAnotherSubject(
                "this creature or another Zombie you control"
            )
        ).toEqual({ scope: "yours", filter: { subtypes: ["Zombie"] } });
        expect(
            readSelfOrAnotherSubject("this artifact or another artifact")
        ).toEqual({ scope: "any", filter: { types: ["Artifact"] } });
    });

    it("offers the same subject to three verbs", () => {
        const subject =
            "Whenever this creature or another creature you control";
        expect(head(`${subject} enters`)).toEqual({
            kind: "enters",
            scope: "yours",
            creaturesOnly: true,
            filter: { types: ["Creature"] },
            orSelf: true,
        });
        expect(head(`${subject} dies`)).toEqual({
            kind: "dies",
            scope: "yours",
            orSelf: true,
        });
        expect(head(`${subject} leaves the battlefield without dying`)).toEqual(
            { kind: "leaves-without-dying", scope: "yours", orSelf: true }
        );
    });

    it("reads the card's own name as the source (CR 201.5)", () => {
        expect(
            head("Whenever {self} or another Elemental you control dies")
        ).toEqual({
            kind: "dies",
            scope: "yours",
            filter: { subtypes: ["Elemental"] },
            orSelf: true,
        });
    });
});

describe("host and this-or-another subjects — refused neighbours (ADR 0105 § 2)", () => {
    it.each([
        // No engine head takes a host scope for these verbs.
        "Whenever equipped creature enters",
        "Whenever enchanted creature leaves the battlefield",
        "When enchanted artifact is put into a graveyard from the battlefield",
        // CR 301.5 — an Equipment is attached only to a creature.
        "Whenever equipped land becomes tapped",
        // A creature-only verb behind a host that need not be one.
        "Whenever enchanted land attacks",
        "When enchanted permanent dies",
        // No printed form: a Fortification's host stays unread.
        "Whenever fortified land becomes tapped",
        // The source OR its host: no engine scope names both.
        "Whenever this creature or equipped creature attacks",
        // A narrowing that binds the other half alone (CR 111.1, CR 105.2,
        // CR 208.1): no single filter says it.
        "Whenever this creature or another nontoken creature you control dies",
        "Whenever this creature or another white creature you control enters",
        "Whenever this creature or another creature you control with power 4 or greater enters",
        // Outside the subject grammar.
        "Whenever this creature or another creature or artifact you control dies",
        "Whenever this creature or another legendary creature you control enters",
        "Whenever this creature or another creature an opponent controls dies",
        // Not a self phrase on the left of "or".
        "Whenever that creature or another creature you control dies",
        // No or-self head for the verb.
        "Whenever this creature or another creature you control attacks",
    ])("refuses %j", (span) => {
        expect(matchSubjectHead(span)).toBeNull();
    });
});

describe("this or another — the printed source (CR 201.5)", () => {
    const EIDOLON = GOLDENS.find(([, c]) => c?.name === "Eidolon of Blossoms")!;
    const AUGUR = GOLDENS.find(([, c]) => c?.name === "Undead Augur")!;

    it("refuses a card that is none of the card type the subject names", () => {
        const outcome = compileCard(
            oracleCard({ ...EIDOLON[1], typeLine: "Creature — Spirit" })
        );
        expect(outcome.state).toBe("unparsed");
        expect(JSON.stringify(outcome)).toContain(
            'a \\"this or another enchantment\\" head on a card that is no enchantment'
        );
    });

    it("refuses a card that is none of the creature type the subject names", () => {
        const outcome = compileCard(
            oracleCard({ ...AUGUR[1], typeLine: "Creature — Human Wizard" })
        );
        expect(outcome.state).toBe("unparsed");
        expect(JSON.stringify(outcome)).toContain(
            'a \\"this creature or another Zombie\\" head on a card that is no Zombie'
        );
    });

    it('accepts a card that is one of the subtypes an "or" list names', () => {
        const outcome = compileCard(
            oracleCard({
                name: "Test Elf",
                typeLine: "Creature — Elf",
                oracleText:
                    "Whenever this creature or another Elf or Warrior you control enters, you gain 1 life.",
            })
        );
        expect(outcome.state).not.toBe("unparsed");
    });
});
