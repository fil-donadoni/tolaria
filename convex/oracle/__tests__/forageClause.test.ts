// Forage (CR 701.61a) — the "you may forage" sentence and the "Whenever you
// forage" trigger head.
//
//  1. GOLDEN fixtures — real corpus cards compiled whole, one per accepted
//     form: "you may forage. If you do, <effect>" (Treetop Sentries), "you
//     may forage. When you do, <effect>" (Curious Forager, a reflexive
//     targeted body), and the bare "you may forage." beside the "Whenever you
//     forage" head (Corpseberry Cultivator); and forage as a COST — of an
//     activated ability, of a mana ability, and as "forage or pay {B}".
//  2. REFUSALS — the neighbours no fixture reads: a bare mandatory "Forage.",
//     forage beside a second sacrifice, "forage or" anything but a mana cost,
//     forage as a kicker cost, and an opponent foraging.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function unparsedLines(card: ReturnType<typeof oracleCard>): string[] {
    const outcome = compileCard(card);
    if (outcome.state !== "unparsed") return [];
    return outcome.gaps.map((gap) => gap.line);
}

const SENTRIES_TEXT =
    "Reach\nWhen this creature enters, you may forage. If you do, draw a card. (To forage, exile three cards from your graveyard or sacrifice a Food.)";

const FORAGER_TEXT =
    "When this creature enters, you may forage. When you do, return target permanent card from your graveyard to your hand. (To forage, exile three cards from your graveyard or sacrifice a Food.)";

const CULTIVATOR_TEXT =
    "At the beginning of combat on your turn, you may forage. (Exile three cards from your graveyard or sacrifice a Food.)\nWhenever you forage, put a +1/+1 counter on this creature.";

const FORAGE = {
    op: "forage",
    player: "controller",
    optional: true,
    bind: "$foraged1",
} as const;

describe("Forage — golden fixtures (CR 701.61a)", () => {
    it("Treetop Sentries: 'you may forage. If you do, draw a card' gates the draw on the forage", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Treetop Sentries",
                manaCost: "{3}{G}",
                typeLine: "Creature — Squirrel Archer",
                oracleText: SENTRIES_TEXT,
                power: "2",
                toughness: "4",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Treetop Sentries",
                types: ["Creature"],
                subtypes: ["Squirrel", "Archer"],
                manaCost: { X: 3, G: 1 },
                power: 2,
                toughness: 4,
                oracleText: SENTRIES_TEXT,
                staticAbilities: ["reach"],
                triggerDescriptors: [
                    {
                        id: "treetop-sentries-trigger",
                        oracleText:
                            "When this creature enters, you may forage. If you do, draw a card.",
                        head: { kind: "entered", scope: "self" },
                        effects: [
                            FORAGE,
                            {
                                op: "if",
                                predicate: { binding: "$foraged1" },
                                then: [
                                    {
                                        op: "draw",
                                        player: "controller",
                                        count: 1,
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Curious Forager: 'When you do' is a reflexive ability behind the forage", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Curious Forager",
                manaCost: "{2}{G}",
                typeLine: "Creature — Squirrel Druid",
                oracleText: FORAGER_TEXT,
                power: "3",
                toughness: "2",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Curious Forager",
                types: ["Creature"],
                subtypes: ["Squirrel", "Druid"],
                manaCost: { X: 2, G: 1 },
                power: 3,
                toughness: 2,
                oracleText: FORAGER_TEXT,
                triggerDescriptors: [
                    {
                        id: "curious-forager-trigger",
                        oracleText:
                            "When this creature enters, you may forage. When you do, return target permanent card from your graveyard to your hand.",
                        head: { kind: "entered", scope: "self" },
                        effects: [
                            FORAGE,
                            {
                                op: "if",
                                predicate: { binding: "$foraged1" },
                                then: [
                                    {
                                        op: "reflexiveTrigger",
                                        oracleText:
                                            "When you do, return target permanent card from your graveyard to your hand.",
                                        targetRequirement: {
                                            type: [
                                                "Artifact",
                                                "Battle",
                                                "Creature",
                                                "Enchantment",
                                                "Land",
                                                "Planeswalker",
                                            ],
                                            count: 1,
                                            zone: "graveyard",
                                            controller: "you",
                                        },
                                        effects: [
                                            {
                                                op: "moveZone",
                                                target: { target: 0 },
                                                to: "hand",
                                            },
                                        ],
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Corpseberry Cultivator: a bare 'you may forage.' and the 'Whenever you forage' head", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Corpseberry Cultivator",
                manaCost: "{1}{B/G}{B/G}",
                typeLine: "Creature — Squirrel Warlock",
                oracleText: CULTIVATOR_TEXT,
                power: "2",
                toughness: "3",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Corpseberry Cultivator",
                types: ["Creature"],
                subtypes: ["Squirrel", "Warlock"],
                manaCost: {
                    X: 1,
                    hybrid: [
                        ["B", "G"],
                        ["B", "G"],
                    ],
                },
                power: 2,
                toughness: 3,
                oracleText: CULTIVATOR_TEXT,
                triggerDescriptors: [
                    {
                        id: "corpseberry-cultivator-trigger",
                        oracleText:
                            "At the beginning of combat on your turn, you may forage.",
                        head: {
                            kind: "phase",
                            phase: "BEGINNING_OF_COMBAT",
                            scope: "your",
                        },
                        effects: [FORAGE],
                    },
                    {
                        id: "corpseberry-cultivator-trigger-2",
                        oracleText:
                            "Whenever you forage, put a +1/+1 counter on this creature.",
                        head: { kind: "foraged", scope: "you" },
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
            })
        );
    });
});

describe("Forage as a cost — golden fixtures (CR 701.61a)", () => {
    it("Camellia, the Seedmiser: '{N}, Forage' as an activation cost, the batched Food sacrifice and the counter on each other Squirrel", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Camellia, the Seedmiser",
                manaCost: "{1}{B}{G}",
                typeLine: "Legendary Creature \u2014 Squirrel Warlock",
                power: "3",
                toughness: "3",
                oracleText:
                    "Menace\nOther Squirrels you control have menace.\nWhenever you sacrifice one or more Foods, create a 1/1 green Squirrel creature token.\n{2}, Forage: Put a +1/+1 counter on each other Squirrel you control. (To forage, exile three cards from your graveyard or sacrifice a Food.)",
            })
        );
        expect(outcome.state).toBe("ready");
        expect(
            sortKeys(outcome.state === "ready" ? outcome.definition : {})
        ).toEqual(
            sortKeys({
                name: "Camellia, the Seedmiser",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Squirrel", "Warlock"],
                manaCost: { X: 1, B: 1, G: 1 },
                power: 3,
                toughness: 3,
                oracleText:
                    "Menace\nOther Squirrels you control have menace.\nWhenever you sacrifice one or more Foods, create a 1/1 green Squirrel creature token.\n{2}, Forage: Put a +1/+1 counter on each other Squirrel you control. (To forage, exile three cards from your graveyard or sacrifice a Food.)",
                staticAbilities: ["menace"],
                activatedAbilities: [
                    {
                        id: "camellia-the-seedmiser-ability",
                        oracleText:
                            "{2}, Forage: Put a +1/+1 counter on each other Squirrel you control.",
                        cost: { mana: { X: 2 }, forage: true },
                        useStack: true,
                        effects: [
                            {
                                op: "forEach",
                                select: {
                                    set: "permanents",
                                    zone: "battlefield",
                                    controller: "controller",
                                    filter: { subtype: "Squirrel" },
                                    excludeSource: true,
                                },
                                effects: [
                                    {
                                        op: "counters",
                                        action: "add",
                                        counter: "+1/+1",
                                        target: { ref: "$each" },
                                        count: 1,
                                    },
                                ],
                            },
                        ],
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "camellia-the-seedmiser-trigger",
                        oracleText:
                            "Whenever you sacrifice one or more Foods, create a 1/1 green Squirrel creature token.",
                        head: {
                            kind: "sacrificed",
                            scope: "yours",
                            filter: { subtypes: "Food" },
                            oncePerEventBatch: true,
                        },
                        effects: [
                            {
                                op: "createToken",
                                token: {
                                    name: "Squirrel",
                                    types: ["Creature"],
                                    subtypes: ["Squirrel"],
                                    power: 1,
                                    toughness: 1,
                                    colors: ["G"],
                                },
                                controller: "controller",
                            },
                        ],
                    },
                ],
                compiledStaticEffects: [
                    {
                        kind: "keyword-grant",
                        filter: {
                            types: ["Creature"],
                            subtypes: ["Squirrel"],
                            controllerRelation: "you",
                            excludeSource: true,
                        },
                        keyword: "menace",
                    },
                ],
            })
        );
    });

    it("Feed the Cycle: 'forage or pay {B}' as an additional cost is three legs", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Feed the Cycle",
                manaCost: "{1}{B}",
                typeLine: "Instant",
                oracleText:
                    "As an additional cost to cast this spell, forage or pay {B}. (To forage, exile three cards from your graveyard or sacrifice a Food.)\nDestroy target creature or planeswalker.",
            })
        );
        expect(outcome.state).toBe("ready");
        expect(
            sortKeys(outcome.state === "ready" ? outcome.definition : {})
        ).toEqual(
            sortKeys({
                name: "Feed the Cycle",
                types: ["Instant"],
                manaCost: { X: 1, B: 1 },
                oracleText:
                    "As an additional cost to cast this spell, forage or pay {B}. (To forage, exile three cards from your graveyard or sacrifice a Food.)\nDestroy target creature or planeswalker.",
                effects: [{ op: "destroy", target: { target: 0 } }],
                targetRequirement: {
                    type: ["Creature", "Planeswalker"],
                    count: 1,
                },
                additionalCosts: {
                    oneOf: [
                        {
                            id: "forage-exile",
                            label: "Forage: exile three cards from your graveyard",
                            forage: true,
                            exileFromGraveyard: { count: 3 },
                        },
                        {
                            id: "forage-sacrifice",
                            label: "Forage: sacrifice a Food",
                            forage: true,
                            sacrificeFilter: { subtypes: "Food" },
                        },
                        { id: "pay-mana", label: "Pay {B}", mana: { B: 1 } },
                    ],
                },
            })
        );
    });

    it("Thornvault Forager: '{T}, Forage' mana ability adding two mana in any combination of colors", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Thornvault Forager",
                manaCost: "{1}{G}",
                typeLine: "Creature \u2014 Squirrel Ranger",
                power: "2",
                toughness: "2",
                oracleText:
                    "{T}: Add {G}.\n{T}, Forage: Add two mana in any combination of colors. (To forage, exile three cards from your graveyard or sacrifice a Food.)\n{3}{G}, {T}: Search your library for a Squirrel card, reveal it, put it into your hand, then shuffle.",
            })
        );
        expect(outcome.state).toBe("ready");
        expect(
            sortKeys(outcome.state === "ready" ? outcome.definition : {})
        ).toEqual(
            sortKeys({
                name: "Thornvault Forager",
                types: ["Creature"],
                subtypes: ["Squirrel", "Ranger"],
                manaCost: { X: 1, G: 1 },
                power: 2,
                toughness: 2,
                oracleText:
                    "{T}: Add {G}.\n{T}, Forage: Add two mana in any combination of colors. (To forage, exile three cards from your graveyard or sacrifice a Food.)\n{3}{G}, {T}: Search your library for a Squirrel card, reveal it, put it into your hand, then shuffle.",
                activatedAbilities: [
                    {
                        id: "thornvault-forager-mana",
                        oracleText: "{T}: Add {G}.",
                        cost: { tap: true },
                        useStack: false,
                        manaProduced: { G: 1 },
                    },
                    {
                        id: "thornvault-forager-mana-2",
                        oracleText:
                            "{T}, Forage: Add two mana in any combination of colors.",
                        cost: { tap: true, forage: true },
                        useStack: false,
                        manaChoices: [
                            { W: 2 },
                            { W: 1, U: 1 },
                            { W: 1, B: 1 },
                            { W: 1, R: 1 },
                            { W: 1, G: 1 },
                            { U: 2 },
                            { U: 1, B: 1 },
                            { U: 1, R: 1 },
                            { U: 1, G: 1 },
                            { B: 2 },
                            { B: 1, R: 1 },
                            { B: 1, G: 1 },
                            { R: 2 },
                            { R: 1, G: 1 },
                            { G: 2 },
                        ],
                    },
                    {
                        id: "thornvault-forager-ability-3",
                        oracleText:
                            "{3}{G}, {T}: Search your library for a Squirrel card, reveal it, put it into your hand, then shuffle.",
                        cost: { mana: { X: 3, G: 1 }, tap: true },
                        useStack: true,
                        effects: [
                            {
                                op: "choice",
                                kind: "search-library",
                                player: "controller",
                                zone: "library",
                                filter: { subtype: "Squirrel" },
                                count: { min: 0, max: 1 },
                                prompt: "Search your library for a Squirrel card.",
                                bind: "$found1",
                            },
                            {
                                op: "reveal",
                                player: "controller",
                                cards: { ref: "$found1" },
                            },
                            {
                                op: "moveZone",
                                cards: { ref: "$found1" },
                                player: "controller",
                                from: "library",
                                to: "hand",
                            },
                            {
                                op: "libraryLook",
                                action: "shuffle",
                                player: "controller",
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("Forage — refused neighbours (fail-closed)", () => {
    const creature = (oracleText: string) =>
        oracleCard({
            name: "Forage Probe",
            manaCost: "{1}{G}",
            typeLine: "Creature — Squirrel",
            oracleText,
            power: "2",
            toughness: "2",
        });

    it("a bare mandatory 'Forage.' is no printed form", () => {
        const line = "When this creature enters, forage.";
        expect(unparsedLines(creature(line))).toEqual([line]);
    });

    it("'you may forage twice' is not the bare action", () => {
        const line =
            "When this creature enters, you may forage twice. If you do, draw a card.";
        expect(unparsedLines(creature(line))).toEqual([line]);
    });

    it("'Forage' beside another sacrifice in one cost stays refused", () => {
        const line = "{T}, Forage, Sacrifice another creature: Draw a card.";
        expect(unparsedLines(creature(line))).toEqual([line]);
    });

    it("'forage or discard a card' is no printed additional cost", () => {
        const line =
            "As an additional cost to cast this spell, forage or discard a card.";
        const spell = oracleCard({
            name: "Forage Probe Spell",
            manaCost: "{1}{B}",
            typeLine: "Instant",
            oracleText: `${line}\nDestroy target creature.`,
        });
        expect(unparsedLines(spell)).toEqual([line]);
    });

    it("'Whenever an opponent forages' is not the 'you' head", () => {
        const line = "Whenever an opponent forages, draw a card.";
        expect(unparsedLines(creature(line))).toEqual([line]);
    });
});
