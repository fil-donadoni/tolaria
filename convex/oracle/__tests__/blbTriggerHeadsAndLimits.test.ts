// BLB trigger heads and per-turn trigger limits (issue #14052).
//
//   - "This ability triggers only once each turn" behind a "one or more
//     <permanents> enter / die" head (CR 603.2c): the cap counts the batch
//     firings on the watching permanent;
//   - "Whenever one or more <creatures> leave the battlefield without dying"
//     (CR 603.2c + CR 700.4): one firing per batch, every exit but the
//     graveyard;
//   - "Whenever a player / an opponent casts their second spell each turn"
//     (CR 601.2i): each caster's own tally;
//   - "you may sacrifice three other nonland permanents. If you do, …"
//     (CR 118.12 + CR 118.3): a `mayPay` permanent leg, paid in full or not
//     at all; the picked graveyard card enters with its counter (CR 122.6).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { oracleCard } from "./oracle.fixture";

type Outcome = ReturnType<typeof compileCard>;

function definitionOf(outcome: Outcome) {
    if (outcome.state === "unparsed")
        throw new Error(`unparsed: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition;
}

function stateOf(oracleText: string, typeLine = "Creature — Bear"): string {
    return compileCard(oracleCard({ name: "Probe", typeLine, oracleText }))
        .state;
}

describe("a per-turn trigger limit behind a batch head (CR 603.2c)", () => {
    it("golden: Caretaker's Talent — the once-each-turn cap behind 'one or more tokens you control enter'", () => {
        const outcome = compileCard({
            oracleId: "c97957a2-8310-4cff-8aad-871b7901d124",
            name: "Caretaker's Talent",
            manaCost: "{2}{W}",
            typeLine: "Enchantment — Class",
            oracleText:
                "(Gain the next level as a sorcery to add its ability.)\nWhenever one or more tokens you control enter, draw a card. This ability triggers only once each turn.\n{W}: Level 2\nWhen this Class becomes level 2, create a token that's a copy of target token you control.\n{3}{W}: Level 3\nCreature tokens you control get +2/+2.",
            layout: "class",
        });
        expect(outcome.state).toBe("ready");
        expect(sortKeys(definitionOf(outcome))).toEqual(
            sortKeys({
                name: "Caretaker's Talent",
                types: ["Enchantment"],
                subtypes: ["Class"],
                manaCost: { X: 2, W: 1 },
                oracleText:
                    "(Gain the next level as a sorcery to add its ability.)\nWhenever one or more tokens you control enter, draw a card. This ability triggers only once each turn.\n{W}: Level 2\nWhen this Class becomes level 2, create a token that's a copy of target token you control.\n{3}{W}: Level 3\nCreature tokens you control get +2/+2.",
                triggerDescriptors: [
                    {
                        id: "caretaker-s-talent-trigger",
                        oracleText:
                            "Whenever one or more tokens you control enter, draw a card. This ability triggers only once each turn.",
                        head: {
                            kind: "entered",
                            scope: "yours",
                            filter: { isToken: true },
                            oncePerEventBatch: true,
                        },
                        maxTriggersPerTurn: 1,
                        effects: [
                            { op: "draw", player: "controller", count: 1 },
                        ],
                    },
                ],
                classLevelBars: [
                    {
                        level: 2,
                        cost: { W: 1 },
                        costLabel: "{W}",
                        triggerDescriptors: [
                            {
                                id: "caretaker-s-talent-trigger-level-2",
                                oracleText:
                                    "When this Class becomes level 2, create a token that's a copy of target token you control.",
                                head: { kind: "class-level-gained", level: 2 },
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
                                    isToken: true,
                                    controller: "you",
                                },
                                effects: [
                                    {
                                        op: "createTokenCopy",
                                        source: { target: 0 },
                                        controller: "controller",
                                    },
                                ],
                            },
                        ],
                    },
                    {
                        level: 3,
                        cost: { X: 3, W: 1 },
                        costLabel: "{3}{W}",
                        compiledStaticEffects: [
                            {
                                kind: "pt-buff",
                                filter: {
                                    types: ["Creature"],
                                    controllerRelation: "you",
                                    isToken: true,
                                },
                                power: 2,
                                toughness: 2,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("refusal: the cap behind the source's own entry is not read", () => {
        expect(
            stateOf(
                "When this creature enters, draw a card. This ability triggers only once each turn."
            )
        ).toBe("unparsed");
    });
});

describe("one or more creatures leave the battlefield without dying (CR 603.2c + CR 700.4)", () => {
    it("golden: Dour Port-Mage — one firing per batch of non-graveyard exits", () => {
        const outcome = compileCard({
            oracleId: "cf58e309-00e8-438e-813e-2e1c1002db23",
            name: "Dour Port-Mage",
            manaCost: "{1}{U}",
            typeLine: "Creature — Frog Wizard",
            oracleText:
                "Whenever one or more other creatures you control leave the battlefield without dying, draw a card.\n{1}{U}, {T}: Return another target creature you control to its owner's hand.",
            layout: "normal",
            power: "1",
            toughness: "3",
        });
        expect(outcome.state).toBe("ready");
        expect(sortKeys(definitionOf(outcome))).toEqual(
            sortKeys({
                name: "Dour Port-Mage",
                types: ["Creature"],
                subtypes: ["Frog", "Wizard"],
                manaCost: { X: 1, U: 1 },
                power: 1,
                toughness: 3,
                oracleText:
                    "Whenever one or more other creatures you control leave the battlefield without dying, draw a card.\n{1}{U}, {T}: Return another target creature you control to its owner's hand.",
                activatedAbilities: [
                    {
                        id: "dour-port-mage-ability",
                        oracleText:
                            "{1}{U}, {T}: Return another target creature you control to its owner's hand.",
                        cost: { mana: { X: 1, U: 1 }, tap: true },
                        useStack: true,
                        effects: [
                            {
                                op: "moveZone",
                                target: { target: 0 },
                                to: "hand",
                            },
                        ],
                        targetRequirement: {
                            type: "Creature",
                            count: 1,
                            controller: "you",
                            excludeSource: true,
                        },
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "dour-port-mage-trigger",
                        oracleText:
                            "Whenever one or more other creatures you control leave the battlefield without dying, draw a card.",
                        head: {
                            kind: "left",
                            scope: "another-yours",
                            filter: { types: ["Creature"] },
                            toZone: ["exile", "hand", "library"],
                            oncePerEventBatch: true,
                        },
                        effects: [
                            { op: "draw", player: "controller", count: 1 },
                        ],
                    },
                ],
            })
        );
    });
});

describe("a player casts their second spell each turn (CR 601.2i)", () => {
    it("golden: Hearthborn Battler — any caster's second spell", () => {
        const outcome = compileCard({
            oracleId: "beb02f49-95a6-49bf-b176-4e4b2ab5b651",
            name: "Hearthborn Battler",
            manaCost: "{2}{R}",
            typeLine: "Creature — Lizard Warlock",
            oracleText:
                "Haste\nWhenever a player casts their second spell each turn, this creature deals 2 damage to target opponent.",
            layout: "normal",
            power: "2",
            toughness: "3",
        });
        expect(outcome.state).toBe("ready");
        expect(sortKeys(definitionOf(outcome))).toEqual(
            sortKeys({
                name: "Hearthborn Battler",
                types: ["Creature"],
                subtypes: ["Lizard", "Warlock"],
                manaCost: { X: 2, R: 1 },
                power: 2,
                toughness: 3,
                oracleText:
                    "Haste\nWhenever a player casts their second spell each turn, this creature deals 2 damage to target opponent.",
                staticAbilities: ["haste"],
                triggerDescriptors: [
                    {
                        id: "hearthborn-battler-trigger",
                        oracleText:
                            "Whenever a player casts their second spell each turn, this creature deals 2 damage to target opponent.",
                        head: {
                            kind: "spell-cast",
                            scope: "any",
                            nthSpellThisTurn: 2,
                        },
                        targetRequirement: {
                            type: "player",
                            count: 1,
                            controller: "opponent",
                        },
                        effects: [
                            {
                                op: "dealDamage",
                                amount: 2,
                                to: { player: { target: 0 } },
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("refusal: a third spell is not a head this grammar reads", () => {
        expect(
            stateOf(
                "Whenever a player casts their third spell each turn, draw a card."
            )
        ).toBe("unparsed");
    });
});

describe("an optional multi-permanent sacrifice is a paid cost (CR 118.12 + CR 118.3)", () => {
    const fixture = GOLDEN_FIXTURES.find(
        (row) => row.card.name === "Scavenger's Talent"
    )!;

    it("golden: Scavenger's Talent — compiles to its golden fixture", () => {
        expect(sortKeys(definitionOf(compileCard(fixture.card)))).toEqual(
            sortKeys(fixture.expected)
        );
    });

    it("refusal: a sacrifice filter clause the cost leg cannot carry is refused", () => {
        expect(
            stateOf(
                "At the beginning of your end step, you may sacrifice two tapped creatures. If you do, draw a card."
            )
        ).toBe("unparsed");
    });
});
