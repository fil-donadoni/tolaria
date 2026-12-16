// Event unions from two known heads — "when this creature enters or dies",
// "enters or deals combat damage to a player", "deals combat damage to a
// player or dies" (issue #9787, ADR 0182 §8).
//
// A union is not a head of its own: it is two heads this grammar already
// reads over ONE subject, and ONE triggered ability listening to both events
// (CR 603.2 — one Oracle line, one trigger event that is either).
//
//  1. GOLDENS — every accepted form on a real corpus card, compiled whole and
//     compared with `sortKeys` equality.
//  2. ONE SUBJECT — the source is read once and offered to every verb a pair
//     names; each half is the head the lone phrase already compiles to.
//  3. REFUSALS — the neighbours the union must NOT read, each behind a body a
//     read head compiles, so the refusal is the head's own.
//
// The engine half (does the ONE expanded ability fire on both events, and on
// nothing else?) is `gre/__tests__/compiledTriggerUnions.bot.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { triggerHeadRule } from "../grammar/shared/triggerHead";
import {
    matchUnionHead,
    UNION_HEAD_PAIRS,
} from "../grammar/shared/triggerSubjectHeads";
import type { OracleCard } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

const GOLDENS: readonly (readonly [string, OracleCard, object])[] = [
    [
        "the source enters or dies (CR 603.6a + CR 700.4)",
        {
            oracleId: "7b8f4879-578e-40e4-863a-41d0c32c6bdd",
            name: "Mogg War Marshal",
            manaCost: "{1}{R}",
            typeLine: "Creature — Goblin Warrior",
            oracleText:
                "Echo {1}{R} (At the beginning of your upkeep, if this came under your control since the beginning of your last upkeep, sacrifice it unless you pay its echo cost.)\nWhen this creature enters or dies, create a 1/1 red Goblin creature token.",
            power: "1",
            toughness: "1",
            layout: "normal",
        },
        {
            name: "Mogg War Marshal",
            types: ["Creature"],
            subtypes: ["Goblin", "Warrior"],
            manaCost: { X: 1, R: 1 },
            power: 1,
            toughness: 1,
            oracleText:
                "Echo {1}{R} (At the beginning of your upkeep, if this came under your control since the beginning of your last upkeep, sacrifice it unless you pay its echo cost.)\nWhen this creature enters or dies, create a 1/1 red Goblin creature token.",
            triggerDescriptors: [
                {
                    id: "mogg-war-marshal-trigger",
                    oracleText:
                        "When this creature enters or dies, create a 1/1 red Goblin creature token.",
                    head: {
                        kind: "union",
                        heads: [
                            { kind: "entered", scope: "self" },
                            { kind: "died", scope: "self" },
                        ],
                    },
                    effects: [
                        {
                            op: "createToken",
                            token: {
                                name: "Goblin",
                                types: ["Creature"],
                                subtypes: ["Goblin"],
                                power: 1,
                                toughness: 1,
                                colors: ["R"],
                            },
                            controller: "controller",
                        },
                    ],
                },
            ],
            echo: { X: 1, R: 1 },
        },
    ],
    [
        "the source enters or deals combat damage to a player (CR 603.6a + CR 510.1)",
        {
            oracleId: "6d243164-e21d-46c5-943e-9a2eb759c742",
            name: "Tomebound Lich",
            manaCost: "{1}{U}{B}",
            typeLine: "Creature — Zombie Wizard",
            oracleText:
                "Deathtouch (Any amount of damage this deals to a creature is enough to destroy it.)\nLifelink (Damage dealt by this creature also causes you to gain that much life.)\nWhenever this creature enters or deals combat damage to a player, draw a card, then discard a card.",
            power: "1",
            toughness: "3",
            layout: "normal",
        },
        {
            name: "Tomebound Lich",
            types: ["Creature"],
            subtypes: ["Zombie", "Wizard"],
            manaCost: { X: 1, U: 1, B: 1 },
            power: 1,
            toughness: 3,
            oracleText:
                "Deathtouch (Any amount of damage this deals to a creature is enough to destroy it.)\nLifelink (Damage dealt by this creature also causes you to gain that much life.)\nWhenever this creature enters or deals combat damage to a player, draw a card, then discard a card.",
            staticAbilities: ["deathtouch", "lifelink"],
            triggerDescriptors: [
                {
                    id: "tomebound-lich-trigger",
                    oracleText:
                        "Whenever this creature enters or deals combat damage to a player, draw a card, then discard a card.",
                    head: {
                        kind: "union",
                        heads: [
                            { kind: "entered", scope: "self" },
                            { kind: "combat-damage-to-player" },
                        ],
                    },
                    effects: [
                        { op: "draw", player: "controller", count: 1 },
                        {
                            op: "choice",
                            kind: "choose-hand-card",
                            player: "controller",
                            zone: "hand",
                            count: 1,
                            prompt: "Discard a card.",
                            bind: "$discard1",
                        },
                        {
                            op: "discard",
                            player: "controller",
                            cards: { ref: "$discard1" },
                        },
                    ],
                },
            ],
        },
    ],
    [
        "the source enters or is put into a graveyard from the battlefield (CR 603.6a + CR 603.6c)",
        {
            oracleId: "5b5ef43b-13fd-4461-8d2d-18be65e9a790",
            name: "Ichor Wellspring",
            manaCost: "{2}",
            typeLine: "Artifact",
            oracleText:
                "When this artifact enters or is put into a graveyard from the battlefield, draw a card.",
            layout: "normal",
        },
        {
            name: "Ichor Wellspring",
            types: ["Artifact"],
            manaCost: { X: 2 },
            oracleText:
                "When this artifact enters or is put into a graveyard from the battlefield, draw a card.",
            triggerDescriptors: [
                {
                    id: "ichor-wellspring-trigger",
                    oracleText:
                        "When this artifact enters or is put into a graveyard from the battlefield, draw a card.",
                    head: {
                        kind: "union",
                        heads: [
                            { kind: "entered", scope: "self" },
                            { kind: "left-to-graveyard", scope: "self" },
                        ],
                    },
                    effects: [{ op: "draw", player: "controller", count: 1 }],
                },
            ],
        },
    ],
    [
        "the source enters or is turned face up (CR 603.6a + CR 708.8)",
        {
            oracleId: "8cfb5181-8ab7-484b-8821-a62c561f762f",
            name: "Ponyback Brigade",
            manaCost: "{3}{R}{W}{B}",
            typeLine: "Creature — Goblin Warrior",
            oracleText:
                "When this creature enters or is turned face up, create three 1/1 red Goblin creature tokens.\nMorph {2}{R}{W}{B} (You may cast this card face down as a 2/2 creature for {3}. Turn it face up any time for its morph cost.)",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        {
            name: "Ponyback Brigade",
            types: ["Creature"],
            subtypes: ["Goblin", "Warrior"],
            manaCost: { X: 3, W: 1, B: 1, R: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "When this creature enters or is turned face up, create three 1/1 red Goblin creature tokens.\nMorph {2}{R}{W}{B} (You may cast this card face down as a 2/2 creature for {3}. Turn it face up any time for its morph cost.)",
            triggerDescriptors: [
                {
                    id: "ponyback-brigade-trigger",
                    oracleText:
                        "When this creature enters or is turned face up, create three 1/1 red Goblin creature tokens.",
                    head: {
                        kind: "union",
                        heads: [
                            { kind: "entered", scope: "self" },
                            { kind: "turned-face-up" },
                        ],
                    },
                    effects: [
                        {
                            op: "createToken",
                            token: {
                                name: "Goblin",
                                types: ["Creature"],
                                subtypes: ["Goblin"],
                                power: 1,
                                toughness: 1,
                                colors: ["R"],
                            },
                            controller: "controller",
                            count: 3,
                        },
                    ],
                },
            ],
            morph: { X: 2, W: 1, B: 1, R: 1 },
        },
    ],
    [
        "the source deals combat damage to a player or dies (CR 510.1 + CR 700.4)",
        {
            oracleId: "5dd54b2a-7d6a-44f5-8827-ff3660a4b12b",
            name: "Park Heights Maverick",
            manaCost: "{2}{G}",
            typeLine: "Creature — Human Soldier",
            oracleText:
                "Dethrone (Whenever this creature attacks the player with the most life or tied for most life, put a +1/+1 counter on it.)\nThis creature can't be blocked by creatures with power 2 or less.\nWhenever this creature deals combat damage to a player or dies, proliferate.",
            power: "2",
            toughness: "2",
            layout: "normal",
        },
        {
            name: "Park Heights Maverick",
            types: ["Creature"],
            subtypes: ["Human", "Soldier"],
            manaCost: { X: 2, G: 1 },
            power: 2,
            toughness: 2,
            oracleText:
                "Dethrone (Whenever this creature attacks the player with the most life or tied for most life, put a +1/+1 counter on it.)\nThis creature can't be blocked by creatures with power 2 or less.\nWhenever this creature deals combat damage to a player or dies, proliferate.",
            staticAbilities: ["dethrone"],
            triggerDescriptors: [
                {
                    id: "park-heights-maverick-trigger",
                    oracleText:
                        "Whenever this creature deals combat damage to a player or dies, proliferate.",
                    head: {
                        kind: "union",
                        heads: [
                            { kind: "combat-damage-to-player" },
                            { kind: "died", scope: "self" },
                        ],
                    },
                    effects: [{ op: "proliferate", player: "controller" }],
                },
            ],
            compiledStaticEffects: [
                {
                    kind: "block-restriction",
                    id: "park-heights-maverick-cant-be-blocked-by",
                    oracleText:
                        "This creature can't be blocked by creatures with power 2 or less.",
                    neverAgainst: { power: { max: 2 } },
                },
            ],
        },
    ],
    [
        "the 'when' opener on the host attacks or blocks (CR 603.1 + CR 303.4b)",
        {
            oracleId: "79f575b3-ebd7-4d6a-acb9-27c16bcc7a39",
            name: "Primal Cocoon",
            manaCost: "{G}",
            typeLine: "Enchantment — Aura",
            oracleText:
                "Enchant creature\nAt the beginning of your upkeep, put a +1/+1 counter on enchanted creature.\nWhen enchanted creature attacks or blocks, sacrifice this Aura.",
            layout: "normal",
        },
        {
            name: "Primal Cocoon",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { G: 1 },
            oracleText:
                "Enchant creature\nAt the beginning of your upkeep, put a +1/+1 counter on enchanted creature.\nWhen enchanted creature attacks or blocks, sacrifice this Aura.",
            triggerDescriptors: [
                {
                    id: "primal-cocoon-trigger",
                    oracleText:
                        "At the beginning of your upkeep, put a +1/+1 counter on enchanted creature.",
                    head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$host" },
                            count: 1,
                        },
                    ],
                },
                {
                    id: "primal-cocoon-trigger-2",
                    oracleText:
                        "When enchanted creature attacks or blocks, sacrifice this Aura.",
                    head: { kind: "attacks-or-blocks", scope: "host" },
                    effects: [{ op: "sacrifice", target: { ref: "$source" } }],
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        },
    ],
];

describe("event unions — goldens (CR 603.2)", () => {
    it.each(GOLDENS)("%s", (_form, card, expected) => {
        const outcome = compileCard(card);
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

describe("event unions — one subject, every verb a pair names", () => {
    it("reads the same source behind every verb of every pair", () => {
        const verbs = new Set(UNION_HEAD_PAIRS.flat());
        expect(verbs.size).toBeGreaterThanOrEqual(3);
        for (const [first, second] of UNION_HEAD_PAIRS)
            for (const subject of ["this creature", "{self}"])
                expect(
                    head(`When ${subject} ${first} or ${second}`),
                    `${subject} ${first} or ${second}`
                ).toEqual({
                    kind: "union",
                    heads: [
                        head(`When ${subject} ${first}`) ??
                            head(`Whenever ${subject} ${first}`),
                        head(`When ${subject} ${second}`) ??
                            head(`Whenever ${subject} ${second}`),
                    ],
                });
    });

    it("lowers a union to ONE descriptor, never one per half", () => {
        const outcome = compileCard(
            oracleCard({
                oracleText:
                    "When this creature enters or dies, you gain 1 life.",
            })
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.definition.triggerDescriptors).toHaveLength(1);
        expect(outcome.definition.triggerDescriptors?.[0]?.head).toEqual({
            kind: "union",
            heads: [
                { kind: "entered", scope: "self" },
                { kind: "died", scope: "self" },
            ],
        });
    });
});

describe("event unions — refused neighbours (ADR 0105 § 2)", () => {
    it.each([
        // The engine's "dies" event is a creature's (`CREATURE_DIED`, the
        // verb's `creatureNoun`); the source's words call it an artifact.
        [
            "a creature-only verb behind a non-creature source",
            "When this artifact enters or dies",
        ],
        // No fixture compiles a union over another subject yet.
        [
            "an object with a filter",
            "Whenever another creature you control enters or dies",
        ],
        [
            "a subtype with a controller",
            "Whenever a Squirrel you control enters or dies",
        ],
        ["the host", "When enchanted creature enters or dies"],
        [
            "the source or another",
            "Whenever this creature or another creature you control enters or dies",
        ],
        // A pair no fixture pins.
        ["attacks or dies", "Whenever this creature attacks or dies"],
        [
            "enters or becomes tapped",
            "Whenever this creature enters or becomes tapped",
        ],
        ["the halves swapped", "When this creature dies or enters"],
        // Three events is not two.
        ["three events", "When this creature enters, attacks, or dies"],
        ["a chained union", "When this creature enters or dies or attacks"],
    ])("%s: %s", (_form, span) => {
        expect(matchUnionHead(span)).toBeNull();
        expect(
            compileCard(oracleCard({ oracleText: `${span}, you gain 1 life.` }))
                .state
        ).toBe("unparsed");
    });

    it('"that player" behind a union whose other half names no player is refused (CR 608.2h)', () => {
        // The combat damage half names the damaged player; the enters half
        // names none, so the line has no player to read when it fires on
        // entry: the union's referents are only those both halves name.
        const outcome = compileCard(
            oracleCard({
                oracleText:
                    "Whenever this creature enters or deals combat damage to a player, that player loses 1 life.",
            })
        );
        expect(outcome.state).toBe("unparsed");
        expect(
            outcome.state === "unparsed" ? outcome.gaps[0]?.reason : ""
        ).toBe('"that player" names no player at this site');
    });

    it('an opening "it" behind a union names the source both halves name (CR 608.2h)', () => {
        // The pronoun gate of the triggered slot: a head naming no object
        // refuses an opening "it"; both halves here name the source.
        const outcome = compileCard(
            oracleCard({
                oracleText:
                    "When this creature enters or dies, it deals 1 damage to any target.",
            })
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.definition.triggerDescriptors?.[0]?.effects).toEqual([
            { op: "dealDamage", amount: 1, to: { target: 0 } },
        ]);
    });

    it('"it" behind a union names the source both halves name (CR 608.2h)', () => {
        // The dies half names the source as surely as the enters half (its
        // card in the graveyard, CR 400.7), so "it" is `$source`.
        const outcome = compileCard(
            oracleCard({
                oracleText:
                    "When this creature enters or dies, return it to its owner's hand.",
            })
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.definition.triggerDescriptors?.[0]?.effects).toEqual([
            { op: "moveZone", target: { ref: "$source" }, to: "hand" },
        ]);
    });
});
