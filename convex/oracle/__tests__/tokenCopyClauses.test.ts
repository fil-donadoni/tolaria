// Token copies and what happens to them (CR 707.2, CR 707.9b, CR 111.1,
// CR 603.7a, CR 702.174k):
//
//  1. GOLDEN — one real corpus card per accepted form: ONE announced target
//     copied (Relm's Sketching); the spell's X copies of a bare "target token"
//     beside a mass grant until your next turn and a per-token life gain (For
//     the Common Good); a gift promise joined by "and" to "that creature isn't
//     legendary", gating a 1/1 copy of the creature a targeted return put onto
//     the battlefield (Coiling Rebirth); "Exile that token" at the next end
//     step after a copy of the source (Stormsplitter).
//  2. REFUSALS — the neighbours the rules must not read: a printed number of
//     copies, "another target", a pronoun source, an "except" other than N/N,
//     "Sacrifice that token", "that token" after a returned card, and a gift
//     joined to a condition other than "that creature isn't legendary".

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function definitionOf(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const PERMANENT_TYPES_SORTED = [
    "Artifact",
    "Battle",
    "Creature",
    "Enchantment",
    "Land",
    "Planeswalker",
];

const STORMSPLITTER_TEXT =
    "Haste\nWhenever you cast an instant or sorcery spell, create a token that's a copy of this creature. Exile that token at the beginning of the next end step.";
const FOR_THE_COMMON_GOOD_TEXT =
    "Create X tokens that are copies of target token you control. Then tokens you control gain indestructible until your next turn. You gain 1 life for each token you control.";
const COILING_REBIRTH_TEXT =
    "Gift a card (You may promise an opponent a gift as you cast this spell. If you do, they draw a card before its other effects.)\nReturn target creature card from your graveyard to the battlefield. Then if the gift was promised and that creature isn't legendary, create a token that's a copy of that creature, except it's 1/1.";
const RELMS_SKETCHING_TEXT =
    "Create a token that's a copy of target artifact, creature, or land.";

describe("token copy clauses — goldens (CR 707.2)", () => {
    it("Relm's Sketching — a token copy of ONE announced target", () => {
        const definition = definitionOf(
            oracleCard({
                oracleId: "dd6601c6-810d-4883-89d2-5d31419fb1cc",
                name: "Relm's Sketching",
                manaCost: "{2}{U}{U}",
                typeLine: "Sorcery",
                oracleText: RELMS_SKETCHING_TEXT,
            })
        );
        expect(sortKeys(definition)).toEqual(
            sortKeys({
                name: "Relm's Sketching",
                types: ["Sorcery"],
                manaCost: { X: 2, U: 2 },
                oracleText: RELMS_SKETCHING_TEXT,
                effects: [
                    {
                        op: "createTokenCopy",
                        source: { target: 0 },
                        controller: "controller",
                    },
                ],
                targetRequirement: {
                    type: ["Artifact", "Creature", "Land"],
                    count: 1,
                },
            })
        );
    });

    it("For the Common Good — X copies of a bare target token (CR 107.3, CR 111.1)", () => {
        const definition = definitionOf(
            oracleCard({
                oracleId: "de6e4aa2-23f1-46e5-a061-05522944e0c6",
                name: "For the Common Good",
                manaCost: "{X}{X}{G}",
                typeLine: "Sorcery",
                oracleText: FOR_THE_COMMON_GOOD_TEXT,
            })
        );
        expect(sortKeys(definition)).toEqual(
            sortKeys({
                name: "For the Common Good",
                types: ["Sorcery"],
                manaCost: { X: "X", xFactor: 2, G: 1 },
                oracleText: FOR_THE_COMMON_GOOD_TEXT,
                effects: [
                    {
                        op: "createTokenCopy",
                        source: { target: 0 },
                        controller: "controller",
                        count: { X: true },
                    },
                    {
                        op: "forEach",
                        select: {
                            set: "permanents",
                            zone: "battlefield",
                            controller: "controller",
                            filter: { isToken: true },
                        },
                        effects: [
                            {
                                op: "grantAbility",
                                target: { ref: "$each" },
                                ability: "indestructible",
                                duration: {
                                    phase: "untap",
                                    player: "controller",
                                },
                            },
                        ],
                    },
                    {
                        op: "gainLife",
                        player: "controller",
                        amount: {
                            count: {
                                zone: "battlefield",
                                controller: "controller",
                                filter: { isToken: true },
                            },
                        },
                    },
                ],
                targetRequirement: {
                    type: PERMANENT_TYPES_SORTED,
                    count: 1,
                    isToken: true,
                    controller: "you",
                },
            })
        );
    });

    it("Coiling Rebirth — gift AND not legendary gate a 1/1 copy of the returned creature (CR 702.174k, CR 205.4a, CR 707.9b)", () => {
        const definition = definitionOf(
            oracleCard({
                oracleId: "27a91ebd-39f4-432d-b6cc-cd86b4a3979a",
                name: "Coiling Rebirth",
                manaCost: "{3}{B}{B}",
                typeLine: "Sorcery",
                oracleText: COILING_REBIRTH_TEXT,
            })
        );
        expect(sortKeys(definition)).toEqual(
            sortKeys({
                name: "Coiling Rebirth",
                types: ["Sorcery"],
                manaCost: { X: 3, B: 2 },
                oracleText: COILING_REBIRTH_TEXT,
                kickers: [
                    {
                        id: "gift",
                        keyword: "gift",
                        description: "Gift a card",
                    },
                ],
                effects: [
                    {
                        op: "if",
                        predicate: {
                            left: { additionalCostPaid: "gift" },
                            op: "ge",
                            right: 1,
                        },
                        then: [{ op: "draw", player: "opponent", count: 1 }],
                    },
                    {
                        op: "moveZone",
                        target: { target: 0 },
                        to: "battlefield",
                        bind: "$that1",
                    },
                    {
                        op: "if",
                        predicate: {
                            left: { additionalCostPaid: "gift" },
                            op: "ge",
                            right: 1,
                        },
                        then: [
                            {
                                op: "if",
                                predicate: {
                                    objectMatchesFilter: { ref: "$that1" },
                                    filter: { excludeSupertype: "Legendary" },
                                },
                                then: [
                                    {
                                        op: "createTokenCopy",
                                        source: { ref: "$that1" },
                                        controller: "controller",
                                        except: {
                                            basePower: 1,
                                            baseToughness: 1,
                                        },
                                    },
                                ],
                            },
                        ],
                    },
                ],
                targetRequirement: {
                    type: "Creature",
                    count: 1,
                    zone: "graveyard",
                    controller: "you",
                },
            })
        );
    });

    it("Stormsplitter — exile that token at the next end step (CR 603.7a, CR 111.1)", () => {
        const definition = definitionOf(
            oracleCard({
                oracleId: "4a9ae0d9-5ee7-4289-9333-ef0bcc3079ca",
                name: "Stormsplitter",
                manaCost: "{3}{R}",
                typeLine: "Creature — Otter Wizard",
                oracleText: STORMSPLITTER_TEXT,
                power: "1",
                toughness: "4",
            })
        );
        expect(sortKeys(definition)).toEqual(
            sortKeys({
                name: "Stormsplitter",
                types: ["Creature"],
                subtypes: ["Otter", "Wizard"],
                manaCost: { X: 3, R: 1 },
                power: 1,
                toughness: 4,
                oracleText: STORMSPLITTER_TEXT,
                staticAbilities: ["haste"],
                triggerDescriptors: [
                    {
                        id: "stormsplitter-trigger",
                        oracleText:
                            "Whenever you cast an instant or sorcery spell, create a token that's a copy of this creature. Exile that token at the beginning of the next end step.",
                        head: {
                            kind: "spell-cast",
                            scope: "you",
                            filter: { types: ["Instant", "Sorcery"] },
                        },
                        effects: [
                            {
                                op: "createTokenCopy",
                                source: { ref: "$source" },
                                controller: "controller",
                                bind: "$that1",
                            },
                            {
                                op: "delayedTrigger",
                                timing: "next-end-step",
                                oracleText:
                                    "Exile that token at the beginning of the next end step.",
                                capture: { $captured: { ref: "$that1" } },
                                effects: [
                                    {
                                        op: "exile",
                                        target: { ref: "$captured" },
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });
});

function spell(oracleText: string) {
    return oracleCard({
        name: "Probe Spell",
        manaCost: "{X}{U}",
        typeLine: "Sorcery",
        oracleText,
    });
}

describe("token copy clauses — refusals (fail-closed)", () => {
    it.each([
        // A printed number of copies has no fixture.
        "Create two tokens that are copies of target creature you control.",
        // CR 115.3 — "another target" on a spell names no earlier target.
        "Create a token that's a copy of another target creature you control.",
        // A pronoun source is another copy effect (Populate, a dies trigger).
        "Create X tokens that are copies of it.",
        // CR 707.9 — only "except it's N/N" is read.
        "Create a token that's a copy of target creature you control, except it isn't legendary.",
        // A gift joined to a condition no gate reads.
        "Return target creature card from your graveyard to the battlefield. Then if the gift was promised and you control a Rabbit, create a token that's a copy of that creature, except it's 1/1.",
    ])("refuses %s", (text) => {
        expect(compileCard(spell(text)).state).toBe("unparsed");
    });

    it("refuses 'Sacrifice that token' at the next end step (no fixture)", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Probe Otter",
                typeLine: "Creature — Otter",
                oracleText:
                    "Whenever you cast an instant or sorcery spell, create a token that's a copy of this creature. Sacrifice that token at the beginning of the next end step.",
            })
        );
        expect(outcome.state).toBe("unparsed");
    });

    it("refuses 'that token' naming a returned card (CR 111.1)", () => {
        const outcome = compileCard(
            spell(
                "Return target creature card from your graveyard to the battlefield. Exile that token at the beginning of the next end step."
            )
        );
        expect(outcome.state).toBe("unparsed");
    });
});
