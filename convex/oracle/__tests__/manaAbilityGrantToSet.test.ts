// Mana ability granted to a set — '<plural descriptor> have "{T}: Add …"'
// (CR 113.1a, CR 605.1a, CR 613.1f), with the spending restriction its own
// sentence may print (CR 106.6).
//
//  1. GOLDEN fixtures — a real corpus row per accepted form, compiled to the
//     WHOLE Compiled Definition: a creature-type set with a two-colour choice
//     under the creature-spell permission (Clement), a card-type set with any
//     colour under the instant-or-sorcery permission (Galazeth), a fixed
//     production (Citanul Hierophants), a land set (Joiner Adept), every
//     Sliver on the battlefield (Gemhide Sliver), and every
//     permanent but the source (A Realm Reborn).
//  2. REFUSALS — a cost beyond {T}, a restriction no reader names, a
//     production that reads its own source or the board.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { CompiledDefinition, OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const NO_PT = { power: undefined, toughness: undefined };

function definitionOf(card: OracleCard): CompiledDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(`unparsed: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition;
}

const ANY_COLOR = [{ W: 1 }, { U: 1 }, { B: 1 }, { R: 1 }, { G: 1 }];

describe("mana ability granted to a set — golden fixtures", () => {
    it("a creature-type set, a colour choice, creature spells only: Clement, the Worrywort", () => {
        const quote =
            "{T}: Add {G} or {U}. Spend this mana only to cast a creature spell.";
        const trigger =
            "Whenever Clement or another creature you control enters, return up to one target creature you control with lesser mana value to its owner's hand.";
        const oracleText = `Vigilance\n${trigger}\nFrogs you control have "${quote}"`;
        const compiled = definitionOf(
            oracleCard({
                name: "Clement, the Worrywort",
                manaCost: "{1}{G}{U}",
                typeLine: "Legendary Creature — Frog Druid",
                power: "3",
                toughness: "3",
                oracleText,
            })
        );
        const { triggerDescriptors, ...rest } = compiled;
        expect(triggerDescriptors).toHaveLength(1);
        expect(sortKeys(rest)).toEqual(
            sortKeys({
                name: "Clement, the Worrywort",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Frog", "Druid"],
                manaCost: { X: 1, G: 1, U: 1 },
                power: 3,
                toughness: 3,
                oracleText,
                staticAbilities: ["vigilance"],
                compiledStaticEffects: [
                    {
                        kind: "activated-grant",
                        filter: {
                            types: ["Creature"],
                            subtypes: ["Frog"],
                            controllerRelation: "you",
                        },
                        abilityId: "clement-the-worrywort-granted",
                    },
                ],
                grantTemplates: [
                    {
                        id: "clement-the-worrywort-granted",
                        oracleText: quote,
                        cost: { tap: true },
                        useStack: false,
                        manaChoices: [{ G: 1 }, { U: 1 }],
                        manaRestriction: "creature-spell",
                    },
                ],
            })
        );
    });

    it("a card-type set, any colour, instant or sorcery spells only: Galazeth Prismari", () => {
        const quote =
            "{T}: Add one mana of any color. Spend this mana only to cast an instant or sorcery spell.";
        const compiled = definitionOf(
            oracleCard({
                name: "Galazeth Prismari",
                manaCost: "{2}{U}{R}",
                typeLine: "Legendary Creature — Elder Dragon",
                power: "3",
                toughness: "4",
                oracleText: `Flying\nWhen Galazeth Prismari enters, create a Treasure token.\nArtifacts you control have "${quote}"`,
            })
        );
        expect(compiled.compiledStaticEffects).toEqual([
            {
                kind: "activated-grant",
                filter: { types: ["Artifact"], controllerRelation: "you" },
                abilityId: "galazeth-prismari-granted",
            },
        ]);
        expect(compiled.grantTemplates).toEqual([
            {
                id: "galazeth-prismari-granted",
                oracleText: quote,
                cost: { tap: true },
                useStack: false,
                manaChoices: ANY_COLOR,
                manaRestriction: "instant-or-sorcery-spell",
            },
        ]);
    });

    it("a fixed production with no restriction: Citanul Hierophants", () => {
        const oracleText = 'Creatures you control have "{T}: Add {G}."';
        expect(
            sortKeys(
                definitionOf(
                    oracleCard({
                        name: "Citanul Hierophants",
                        manaCost: "{3}{G}",
                        typeLine: "Creature — Human Druid",
                        power: "3",
                        toughness: "2",
                        oracleText,
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Citanul Hierophants",
                types: ["Creature"],
                subtypes: ["Human", "Druid"],
                manaCost: { X: 3, G: 1 },
                power: 3,
                toughness: 2,
                oracleText,
                compiledStaticEffects: [
                    {
                        kind: "activated-grant",
                        filter: {
                            types: ["Creature"],
                            controllerRelation: "you",
                        },
                        abilityId: "citanul-hierophants-granted",
                    },
                ],
                grantTemplates: [
                    {
                        id: "citanul-hierophants-granted",
                        oracleText: "{T}: Add {G}.",
                        cost: { tap: true },
                        useStack: false,
                        manaProduced: { G: 1 },
                    },
                ],
            })
        );
    });

    it("a land set, any colour: Joiner Adept", () => {
        const oracleText =
            'Lands you control have "{T}: Add one mana of any color."';
        expect(
            sortKeys(
                definitionOf(
                    oracleCard({
                        name: "Joiner Adept",
                        manaCost: "{1}{G}",
                        typeLine: "Creature — Elf Druid",
                        power: "2",
                        toughness: "1",
                        oracleText,
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Joiner Adept",
                types: ["Creature"],
                subtypes: ["Elf", "Druid"],
                manaCost: { X: 1, G: 1 },
                power: 2,
                toughness: 1,
                oracleText,
                compiledStaticEffects: [
                    {
                        kind: "activated-grant",
                        filter: { types: ["Land"], controllerRelation: "you" },
                        abilityId: "joiner-adept-granted",
                    },
                ],
                grantTemplates: [
                    {
                        id: "joiner-adept-granted",
                        oracleText: "{T}: Add one mana of any color.",
                        cost: { tap: true },
                        useStack: false,
                        manaChoices: ANY_COLOR,
                    },
                ],
            })
        );
    });

    it("a set on every side of the board: Gemhide Sliver", () => {
        const oracleText = 'All Slivers have "{T}: Add one mana of any color."';
        expect(
            sortKeys(
                definitionOf(
                    oracleCard({
                        name: "Gemhide Sliver",
                        manaCost: "{1}{G}",
                        typeLine: "Creature — Sliver",
                        power: "1",
                        toughness: "1",
                        oracleText,
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Gemhide Sliver",
                types: ["Creature"],
                subtypes: ["Sliver"],
                manaCost: { X: 1, G: 1 },
                power: 1,
                toughness: 1,
                oracleText,
                compiledStaticEffects: [
                    {
                        kind: "activated-grant",
                        filter: { types: ["Creature"], subtypes: ["Sliver"] },
                        abilityId: "gemhide-sliver-granted",
                    },
                ],
                grantTemplates: [
                    {
                        id: "gemhide-sliver-granted",
                        oracleText: "{T}: Add one mana of any color.",
                        cost: { tap: true },
                        useStack: false,
                        manaChoices: ANY_COLOR,
                    },
                ],
            })
        );
    });

    it("every permanent but the source: A Realm Reborn", () => {
        const oracleText =
            'Other permanents you control have "{T}: Add one mana of any color."';
        expect(
            sortKeys(
                definitionOf(
                    oracleCard({
                        name: "A Realm Reborn",
                        manaCost: "{4}{G}{G}",
                        typeLine: "Enchantment",
                        ...NO_PT,
                        oracleText,
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "A Realm Reborn",
                types: ["Enchantment"],
                manaCost: { X: 4, G: 2 },
                oracleText,
                compiledStaticEffects: [
                    {
                        kind: "activated-grant",
                        filter: {
                            types: [
                                "Artifact",
                                "Battle",
                                "Creature",
                                "Enchantment",
                                "Land",
                                "Planeswalker",
                            ],
                            controllerRelation: "you",
                            excludeSource: true,
                        },
                        abilityId: "a-realm-reborn-granted",
                    },
                ],
                grantTemplates: [
                    {
                        id: "a-realm-reborn-granted",
                        oracleText: "{T}: Add one mana of any color.",
                        cost: { tap: true },
                        useStack: false,
                        manaChoices: ANY_COLOR,
                    },
                ],
            })
        );
    });
});

describe("mana ability granted to a set — refusals", () => {
    const enchantment = (oracleText: string) =>
        compileCard(
            oracleCard({
                name: "Probe",
                manaCost: "{1}{G}",
                typeLine: "Enchantment",
                ...NO_PT,
                oracleText,
            })
        ).state;

    it.each([
        [
            "a sacrifice cost (Goldspan Dragon)",
            'Treasures you control have "{T}, Sacrifice this artifact: Add two mana of any one color."',
        ],
        [
            "a sacrifice cost with no tap (Basal Sliver)",
            'All Slivers have "Sacrifice this permanent: Add {B}{B}."',
        ],
        [
            "a life cost (Forgotten Monument)",
            'Other Caves you control have "{T}, Pay 1 life: Add one mana of any color."',
        ],
        [
            "a restriction with a second purpose (Sorcerer Class)",
            'Creatures you control have "{T}: Add {U} or {R}. Spend this mana only to cast an instant or sorcery spell or to gain a Class level."',
        ],
        [
            "a restriction on the zone cast from (Mm'menon)",
            'Artifacts you control have "{T}: Add {U}. Spend this mana only to cast a spell from anywhere other than your hand."',
        ],
        [
            "a restriction naming ability costs (Ambulatory Reactor)",
            'Artifact creatures you control have "{T}: Add {C}. Spend this mana only to cast an artifact spell or activate an ability of an artifact source."',
        ],
        [
            "a production read off the recipient (Katilda)",
            'Human creatures you control have "{T}: Add one mana of any of this creature\'s colors."',
        ],
        [
            "a production counted off the board",
            'Creatures you control have "{T}: Add {G} for each creature you control."',
        ],
        [
            "a rider that is no spending restriction",
            'Lands you control have "{T}: Add {C}{C}. This land deals 2 damage to you."',
        ],
        [
            "a keyword beside the quote (Inga and Esika)",
            'Creatures you control have vigilance and "{T}: Add one mana of any color. Spend this mana only to cast a creature spell."',
        ],
        [
            "an activated ability that is no mana ability",
            'Creatures you control have "{T}: Draw a card."',
        ],
        ["a singular subject", 'Creature you control have "{T}: Add {G}."'],
    ])("%s", (_label, oracleText) => {
        expect(enchantment(oracleText)).toBe("unparsed");
    });
});
