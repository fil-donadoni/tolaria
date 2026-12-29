// Counter placement and the gates around it — the Bloomburrow cluster's forms
// (CR 122.1, CR 122.6, CR 508.3a, CR 601.2a, CR 608.2c, CR 608.2h).
//
//  1. GOLDENS — one real corpus card per accepted form, compiled whole and
//     compared with `sortKeys` equality:
//       - "Whenever a creature you control with a +1/+1 counter on it
//         attacks" — the per-creature attack head narrowed by a counter
//         (Tenured Inkcaster);
//       - "Whenever you put one or more +1/+1 counters on a creature you
//         control" — the `counters-put` head (Stocking the Pantry);
//       - "If you control that creature, <effect>" — the that-creature gate
//         over the ONE announced creature target (Dreamdew Entrancer).
//     Two more forms are `GOLDEN_FIXTURES` rows, whose amount or object the
//     canned smoke scenario cannot stage; here they must reach `ready` and
//     equal their fixture:
//       - "If that creature had power 2 or less" behind an exile-until-leaves
//         (Driftgloom Coyote — `that creature gate`);
//       - "If this spell was cast from anywhere other than your hand"
//         (Otterball Antics — `conditional follow-up`).
//  2. REFUSALS — the neighbours each rule must NOT read.
//
// The engine halves: `gre/__tests__/compiledAttackerCounterTrigger.test.ts`,
// `compiledCountersPutTrigger.test.ts`, `compiledThatCreatureGates.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { FOLLOW_UP } from "../grammar/shared/followUpSentence";
import { THAT_CREATURE_GATE } from "../grammar/shared/verbFrames";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const TENURED_INKCASTER: OracleCard = {
    oracleId: "780536da-2923-48e7-916a-61c701382d28",
    name: "Tenured Inkcaster",
    manaCost: "{4}{B}",
    typeLine: "Creature — Vampire Warlock",
    oracleText:
        "When this creature enters, put a +1/+1 counter on target creature.\nWhenever a creature you control with a +1/+1 counter on it attacks, each opponent loses 1 life and you gain 1 life.",
    power: "2",
    toughness: "2",
    layout: "normal",
};

const STOCKING_THE_PANTRY: OracleCard = {
    oracleId: "068b370f-a358-4244-8050-6c81680c55c7",
    name: "Stocking the Pantry",
    manaCost: "{G}",
    typeLine: "Enchantment",
    oracleText:
        "Whenever you put one or more +1/+1 counters on a creature you control, put a supply counter on this enchantment.\n{2}, Remove a supply counter from this enchantment: Draw a card.",
    layout: "normal",
};

const DREAMDEW_ENTRANCER: OracleCard = {
    oracleId: "b6b2d63f-5b8c-47ee-8712-58596e0e9e94",
    name: "Dreamdew Entrancer",
    manaCost: "{2}{G}{U}",
    typeLine: "Creature — Frog Wizard",
    oracleText:
        "Reach\nWhen this creature enters, tap up to one target creature and put three stun counters on it. If you control that creature, draw two cards.",
    power: "3",
    toughness: "4",
    layout: "normal",
};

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

function sorcery(oracleText: string) {
    return oracleCard({
        name: "Test Sorcery",
        manaCost: "{1}{U}",
        typeLine: "Sorcery",
        oracleText,
    });
}

const refused = (card: OracleCard) => compileCard(card).state === "unparsed";

function definitionOf(card: OracleCard) {
    const outcome = compileCard(card);
    expect(outcome.state).toBe("ready");
    if (outcome.state === "unparsed") throw new Error("unparsed");
    return sortKeys(outcome.definition);
}

describe("counter-narrowed attack head — golden (CR 122.1, CR 508.3a)", () => {
    it("Tenured Inkcaster: 'a creature you control with a +1/+1 counter on it attacks' is `attacks` + `withCounter`", () => {
        expect(definitionOf(TENURED_INKCASTER)).toEqual(
            sortKeys({
                name: "Tenured Inkcaster",
                types: ["Creature"],
                subtypes: ["Vampire", "Warlock"],
                manaCost: { X: 4, B: 1 },
                power: 2,
                toughness: 2,
                oracleText: TENURED_INKCASTER.oracleText,
                triggerDescriptors: [
                    {
                        id: "tenured-inkcaster-trigger",
                        oracleText:
                            "When this creature enters, put a +1/+1 counter on target creature.",
                        head: { kind: "entered", scope: "self" },
                        targetRequirement: { type: "Creature", count: 1 },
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
                        id: "tenured-inkcaster-trigger-2",
                        oracleText:
                            "Whenever a creature you control with a +1/+1 counter on it attacks, each opponent loses 1 life and you gain 1 life.",
                        head: {
                            kind: "attacks",
                            scope: "yours",
                            withCounter: "+1/+1",
                        },
                        effects: [
                            {
                                op: "loseLife",
                                player: "opponent",
                                amount: 1,
                            },
                            {
                                op: "gainLife",
                                player: "controller",
                                amount: 1,
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("'you put counters' head — golden (CR 122.6, CR 603.2)", () => {
    it("Stocking the Pantry: the head is `counters-put` placed by you, on a creature you control", () => {
        expect(definitionOf(STOCKING_THE_PANTRY)).toEqual(
            sortKeys({
                name: "Stocking the Pantry",
                types: ["Enchantment"],
                manaCost: { G: 1 },
                oracleText: STOCKING_THE_PANTRY.oracleText,
                activatedAbilities: [
                    {
                        id: "stocking-the-pantry-ability",
                        oracleText:
                            "{2}, Remove a supply counter from this enchantment: Draw a card.",
                        cost: {
                            mana: { X: 2 },
                            removeCounter: { type: "supply", count: 1 },
                        },
                        useStack: true,
                        effects: [
                            { op: "draw", player: "controller", count: 1 },
                        ],
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "stocking-the-pantry-trigger",
                        oracleText:
                            "Whenever you put one or more +1/+1 counters on a creature you control, put a supply counter on this enchantment.",
                        head: {
                            kind: "counters-put",
                            placedBy: "you",
                            scope: "yours",
                            counterType: "+1/+1",
                        },
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "supply",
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

describe("'If you control that creature' gate — golden (CR 608.2c, CR 110.2)", () => {
    it("Dreamdew Entrancer: the gate reads the one announced target's controller", () => {
        expect(definitionOf(DREAMDEW_ENTRANCER)).toEqual(
            sortKeys({
                name: "Dreamdew Entrancer",
                types: ["Creature"],
                subtypes: ["Frog", "Wizard"],
                manaCost: { X: 2, U: 1, G: 1 },
                power: 3,
                toughness: 4,
                oracleText: DREAMDEW_ENTRANCER.oracleText,
                staticAbilities: ["reach"],
                triggerDescriptors: [
                    {
                        id: "dreamdew-entrancer-trigger",
                        oracleText:
                            "When this creature enters, tap up to one target creature and put three stun counters on it. If you control that creature, draw two cards.",
                        head: { kind: "entered", scope: "self" },
                        targetRequirement: {
                            type: "Creature",
                            count: { min: 0, max: 1 },
                        },
                        effects: [
                            {
                                op: "tapUntap",
                                action: "tap",
                                target: { target: 0 },
                            },
                            {
                                op: "counters",
                                action: "add",
                                counter: "stun",
                                target: { target: 0 },
                                count: 3,
                            },
                            {
                                op: "if",
                                predicate: {
                                    objectMatchesFilter: { target: 0 },
                                    filter: {},
                                    controlledBy: "controller",
                                },
                                then: [
                                    {
                                        op: "draw",
                                        player: "controller",
                                        count: 2,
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

describe("gates behind GOLDEN_FIXTURES rows (CR 608.2h, CR 601.2a)", () => {
    for (const [name, rule] of [
        ["Driftgloom Coyote", THAT_CREATURE_GATE],
        ["Otterball Antics", FOLLOW_UP],
    ] as const) {
        it(`${name}: a \`${rule}\` fixture, reaching ready with exactly its expected definition`, () => {
            const fixture = GOLDEN_FIXTURES.find((f) => f.card.name === name);
            expect(fixture?.rule).toBe(rule);
            expect(definitionOf(fixture!.card)).toEqual(
                sortKeys(fixture!.expected)
            );
        });
    }
});

describe("refused neighbours (fail-closed, ADR 0105 § 2)", () => {
    it("the attack head reads a +1/+1 counter only, on any creature you control", () => {
        expect(
            refused(
                creature(
                    "Whenever a creature you control with a -1/-1 counter on it attacks, you gain 1 life."
                )
            )
        ).toBe(true);
        expect(
            refused(
                creature(
                    "Whenever another creature you control with a +1/+1 counter on it attacks, you gain 1 life."
                )
            )
        ).toBe(true);
    });

    it("the 'you put' head reads +1/+1 counters on a creature, nothing wider", () => {
        expect(
            refused(
                creature(
                    "Whenever you put one or more counters on a creature you control, you gain 1 life."
                )
            )
        ).toBe(true);
        expect(
            refused(
                creature(
                    "Whenever you put one or more +1/+1 counters on a permanent you control, you gain 1 life."
                )
            )
        ).toBe(true);
    });

    it("'If you control that creature' refuses a second announced target and a head that named another creature", () => {
        expect(
            refused(
                creature(
                    "When this creature enters, tap target creature and put a stun counter on it. Tap target artifact. If you control that creature, draw a card."
                )
            )
        ).toBe(true);
        expect(
            refused(
                creature(
                    "Whenever a creature you control attacks, tap up to one target creature. If you control that creature, draw a card."
                )
            )
        ).toBe(true);
    });

    it("'If that creature had power N or less' needs an exile-until-leaves antecedent, and reads 'or less' only", () => {
        expect(
            refused(
                creature(
                    "When this creature enters, tap target creature. If that creature had power 2 or less, draw a card."
                )
            )
        ).toBe(true);
        expect(
            refused(
                creature(
                    "When this creature enters, destroy target creature. If that creature had power 2 or less, draw a card."
                )
            )
        ).toBe(true);
        expect(
            refused(
                creature(
                    "When this creature enters, exile target creature an opponent controls until this creature leaves the battlefield. If that creature had power 2 or greater, draw a card."
                )
            )
        ).toBe(true);
    });

    it("'If this spell was cast from anywhere other than your hand' is a spell's line only", () => {
        expect(
            refused(
                creature(
                    "When this creature enters, create a 1/1 white Soldier creature token. If this spell was cast from anywhere other than your hand, put a +1/+1 counter on that creature."
                )
            )
        ).toBe(true);
        expect(
            refused(
                sorcery(
                    "Create a 1/1 white Soldier creature token. If this spell was cast from anywhere other than your graveyard, put a +1/+1 counter on that creature."
                )
            )
        ).toBe(true);
    });
});
