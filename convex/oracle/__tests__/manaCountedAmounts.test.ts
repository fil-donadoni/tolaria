// Mana produced in counted amounts (issue #14032): the amount is read off the
// game as the ability resolves (CR 608.2h), and the colour is the
// controller's pick (CR 608.2d).
//
//  1. GOLDENS — one real corpus card per accepted form, whole:
//     - "X mana of any one color, where X is <self>'s power" and the CR 106.6
//       rider naming a mana value or an {X} (Helga, Skittish Seer);
//     - "Choose a color. Add an amount of mana of that color equal to the
//       number of <permanents>", "of the chosen type" included (Three Tree
//       City);
//     - "add {R} or {G} for each <permanent>", one pick per permanent (Muerra,
//       Trash Tactician);
//     - "you <A>, <B>, and <C>", one printed subject (Helga again; The
//       Charitable Kids' and Robot Domination's lines).
//  2. REFUSALS — the neighbours each form must not read (ADR 0105 § 2).
//
// The engine half is `gre/__tests__/countedManaAmounts.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { CompiledDefinition, OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

function compiledOf(card: OracleCard): CompiledDefinition {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(
            `${card.name} did not reach ready: ${outcome.state} — ${JSON.stringify(
                outcome.state === "unparsed" ? outcome.gaps : outcome.reasons
            )}`
        );
    return outcome.definition;
}

const ANY_COLOR = [{ W: 1 }, { U: 1 }, { B: 1 }, { R: 1 }, { G: 1 }];

const HELGA_TRIGGER =
    "Whenever you cast a creature spell with mana value 4 or greater, you draw a card, gain 1 life, and put a +1/+1 counter on Helga.";
const HELGA_MANA =
    "{T}: Add X mana of any one color, where X is Helga's power. Spend this mana only to cast creature spells with mana value 4 or greater or creature spells with {X} in their mana costs.";

const HELGA: OracleCard = oracleCard({
    oracleId: "0a0d25a8-4f28-453b-9270-4d449fe0ca65",
    name: "Helga, Skittish Seer",
    manaCost: "{G}{W}{U}",
    typeLine: "Legendary Creature — Frog Druid",
    oracleText: `${HELGA_TRIGGER}\n${HELGA_MANA}`,
    power: "1",
    toughness: "3",
});

const TREE_CITY_MANA =
    "{2}, {T}: Choose a color. Add an amount of mana of that color equal to the number of creatures you control of the chosen type.";

function land(oracleText: string, name = "Counted Land"): OracleCard {
    return oracleCard({
        name,
        manaCost: "",
        typeLine: "Land",
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

function creature(oracleText: string): OracleCard {
    return oracleCard({
        name: "Counted Creature",
        manaCost: "{2}{G}",
        typeLine: "Creature — Elf Druid",
        oracleText,
        power: "2",
        toughness: "2",
    });
}

describe("golden — mana in counted amounts", () => {
    it("Helga, Skittish Seer — the source's power, one colour, and the CR 106.6 rider", () => {
        expect(sortKeys(compiledOf(HELGA))).toEqual(
            sortKeys({
                name: "Helga, Skittish Seer",
                manaCost: { G: 1, W: 1, U: 1 },
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Frog", "Druid"],
                power: 1,
                toughness: 3,
                oracleText: HELGA.oracleText,
                triggerDescriptors: [
                    {
                        id: "helga-skittish-seer-trigger",
                        oracleText: HELGA_TRIGGER,
                        head: {
                            kind: "spell-cast",
                            scope: "you",
                            filter: {
                                types: ["Creature"],
                                manaValueAtLeast: 4,
                            },
                        },
                        effects: [
                            { op: "draw", player: "controller", count: 1 },
                            { op: "gainLife", player: "controller", amount: 1 },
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
                activatedAbilities: [
                    {
                        id: "helga-skittish-seer-mana",
                        oracleText: HELGA_MANA,
                        cost: { tap: true },
                        useStack: false,
                        manaChoices: ANY_COLOR,
                        manaAmountSource: { characteristic: "source-power" },
                        manaRestriction: "creature-spell-mv4-or-x",
                    },
                ],
            })
        );
    });

    it("Three Tree City — one chosen colour, creatures of the chosen type counted", () => {
        const { entersWith, ...compiled } = compiledOf(
            oracleCard({
                oracleId: "da3b17a2-e1e1-44e9-b9b1-ae54a92037db",
                name: "Three Tree City",
                manaCost: "",
                typeLine: "Legendary Land",
                oracleText: `As Three Tree City enters, choose a creature type.\n{T}: Add {C}.\n${TREE_CITY_MANA}`,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(entersWith?.asEnters?.map((e) => e.kind)).toEqual(["subtypes"]);
        expect(sortKeys(compiled)).toEqual(
            sortKeys({
                name: "Three Tree City",
                types: ["Land"],
                supertypes: ["Legendary"],
                oracleText: `As Three Tree City enters, choose a creature type.\n{T}: Add {C}.\n${TREE_CITY_MANA}`,
                activatedAbilities: [
                    {
                        id: "three-tree-city-mana",
                        oracleText: "{T}: Add {C}.",
                        cost: { tap: true },
                        useStack: false,
                        manaProduced: { C: 1 },
                    },
                    {
                        id: "three-tree-city-mana-2",
                        oracleText: TREE_CITY_MANA,
                        cost: { mana: { X: 2 }, tap: true },
                        useStack: false,
                        manaChoices: ANY_COLOR,
                        manaAmountSource: {
                            filter: {
                                types: ["Creature"],
                                subtypeChosenBySource: true,
                                controllerRelation: "you",
                            },
                        },
                    },
                ],
            })
        );
    });

    it("Muerra, Trash Tactician — {R} or {G} picked once per Raccoon", () => {
        const compiled = compiledOf(
            oracleCard({
                oracleId: "c115159c-6991-4812-b3b6-6ed80221cab4",
                name: "Muerra, Trash Tactician",
                manaCost: "{1}{R}{G}",
                typeLine: "Legendary Creature — Raccoon Warrior",
                oracleText:
                    "At the beginning of your first main phase, add {R} or {G} for each Raccoon you control.\nWhenever you expend 4, you gain 3 life. (You expend 4 as you spend your fourth total mana to cast spells during a turn.)\nWhenever you expend 8, exile the top two cards of your library. Until the end of your next turn, you may play those cards.",
                power: "2",
                toughness: "4",
            })
        );
        expect(compiled.triggerDescriptors).toHaveLength(3);
        expect(sortKeys(compiled.triggerDescriptors![0])).toEqual(
            sortKeys({
                id: "muerra-trash-tactician-trigger",
                oracleText:
                    "At the beginning of your first main phase, add {R} or {G} for each Raccoon you control.",
                head: { kind: "phase", phase: "PRECOMBAT_MAIN", scope: "your" },
                effects: [
                    {
                        op: "forEach",
                        select: {
                            set: "permanents",
                            zone: "battlefield",
                            controller: "controller",
                            filter: { subtype: "Raccoon" },
                        },
                        effects: [
                            {
                                op: "optionChoice",
                                prompt: "Muerra, Trash Tactician: add mana of which color?",
                                modes: [
                                    {
                                        id: "R",
                                        label: "Red",
                                        color: "R",
                                        effects: [
                                            { op: "addMana", mana: { R: 1 } },
                                        ],
                                    },
                                    {
                                        id: "G",
                                        label: "Green",
                                        color: "G",
                                        effects: [
                                            { op: "addMana", mana: { G: 1 } },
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

    it.each([
        [
            "The Charitable Kids",
            "you draw a card, gain 2 life, and put two +1/+1 counters on this creature.",
            [
                { op: "draw", player: "controller", count: 1 },
                { op: "gainLife", player: "controller", amount: 2 },
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: { ref: "$source" },
                    count: 2,
                },
            ],
        ],
        [
            "Robot Domination",
            "you draw a card, lose 1 life, and put a plan counter on this creature.",
            [
                { op: "draw", player: "controller", count: 1 },
                { op: "loseLife", player: "controller", amount: 1 },
                {
                    op: "counters",
                    action: "add",
                    counter: "plan",
                    target: { ref: "$source" },
                    count: 1,
                },
            ],
        ],
    ])(
        "%s's clause — three instructions under one 'you', in order (CR 608.2c)",
        (_name, clause, effects) => {
            const outcome = compileCard(
                creature(`When this creature enters, ${clause}`)
            );
            if (outcome.state === "unparsed")
                throw new Error(JSON.stringify(outcome.gaps));
            expect(
                sortKeys(outcome.definition.triggerDescriptors![0]!.effects)
            ).toEqual(sortKeys(effects));
        }
    );
});

describe("refusals — the neighbours stay unparsed (ADR 0105 § 2)", () => {
    const RIDER_REST = "or creature spells with {X} in their mana costs.";
    it.each<[string, OracleCard]>([
        [
            "another object's power",
            creature(
                "{T}: Add X mana of any one color, where X is the greatest power among creatures you control."
            ),
        ],
        [
            "any COMBINATION of colors",
            creature(
                "{T}: Add X mana in any combination of colors, where X is this creature's power."
            ),
        ],
        [
            "a source with no power (CR 208.1)",
            land(
                "{T}: Add X mana of any one color, where X is this land's power."
            ),
        ],
        [
            "another mana-value floor",
            creature(
                `{T}: Add X mana of any one color, where X is this creature's power. Spend this mana only to cast creature spells with mana value 5 or greater ${RIDER_REST}`
            ),
        ],
        [
            "an unread rider (Redshift)",
            creature(
                "{T}: Add X mana of any one color, where X is this creature's power. Spend this mana only to activate abilities."
            ),
        ],
        [
            "devotion to the picked color (Nykthos)",
            land(
                "{2}, {T}: Choose a color. Add an amount of mana of that color equal to your devotion to that color."
            ),
        ],
        [
            "a set that names no controller",
            land(
                "{T}: Choose a color. Add an amount of mana of that color equal to the number of creatures."
            ),
        ],
        [
            "the chosen type with no as-enters choice (CR 607.2d)",
            land(TREE_CITY_MANA),
        ],
        [
            "a cost that removes a counted permanent",
            land(
                "{T}, Sacrifice a creature: Choose a color. Add an amount of mana of that color equal to the number of creatures you control."
            ),
        ],
        [
            "a cost with no {T} for the source's power",
            creature(
                "{1}: Add X mana of any one color, where X is this creature's power."
            ),
        ],
        [
            "an X the cost already defines (CR 107.3i)",
            creature(
                "{X}, {T}: Add X mana of any one color, where X is this creature's power."
            ),
        ],
        [
            "per permanent destroyed this way (Culling Ritual)",
            oracleCard({
                name: "Counted Ritual",
                manaCost: "{2}{B}{G}",
                typeLine: "Sorcery",
                oracleText:
                    "Destroy each nonland permanent with mana value 2 or less. Add {B} or {G} for each permanent destroyed this way.",
                power: undefined,
                toughness: undefined,
            }),
        ],
        [
            "one unreadable member of the three",
            creature(
                "When this creature enters, you draw a card, gain 1 life, and juggle."
            ),
        ],
    ])("%s", (_label, card) => {
        expect(compileCard(card).state).toBe("unparsed");
    });
});
