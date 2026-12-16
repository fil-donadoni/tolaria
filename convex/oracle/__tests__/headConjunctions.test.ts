// Trigger unions of two full heads — "When you cycle this card and when this
// creature dies", "When this enchantment enters and at the beginning of your
// end step", "Whenever you cast a green spell and whenever a Forest you
// control enters" (issue #12380, ADR 0182).
//
// CR 603.1b — a triggered ability may have more than one trigger condition.
// Here each condition is printed whole, with its own opener and its own
// subject, and the two are joined by "and": ONE ability whose trigger event is
// either (CR 603.2), lowered to the union head the one-subject event unions
// already use.
//
//  1. GOLDENS — every accepted form on a real corpus card, compiled whole and
//     compared with `sortKeys` equality.
//  2. EACH HALF IS THE LONE HEAD — a half reads exactly as the same condition
//     printed alone; no row spells the pair.
//  3. REFUSALS — the neighbours the conjunction must NOT read.
//
// The engine half (the ONE expanded ability fires on both events) is
// `gre/__tests__/compiledTriggerUnions.bot.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { triggerHeadRule } from "../grammar/shared/triggerHead";
import type { OracleCard } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

const GOLDENS: readonly (readonly [string, OracleCard, object])[] = [
    [
        '"when" + "when": the source cycled, the source died (CR 702.29c + CR 700.4)',
        {
            oracleId: "0c59db70-9cb4-4edf-ba6e-12ffa7c06b7b",
            name: "Esper Sojourners",
            manaCost: "{W}{U}{B}",
            typeLine: "Artifact Creature — Vedalken Wizard",
            oracleText:
                "When you cycle this card and when this creature dies, you may tap or untap target permanent.\nCycling {2}{U} ({2}{U}, Discard this card: Draw a card.)",
            power: "2",
            toughness: "3",
            layout: "normal",
        },
        {
            name: "Esper Sojourners",
            types: ["Artifact", "Creature"],
            subtypes: ["Vedalken", "Wizard"],
            manaCost: {
                W: 1,
                U: 1,
                B: 1,
            },
            power: 2,
            toughness: 3,
            oracleText:
                "When you cycle this card and when this creature dies, you may tap or untap target permanent.\nCycling {2}{U} ({2}{U}, Discard this card: Draw a card.)",
            activatedAbilities: [
                {
                    id: "cycling",
                    oracleText:
                        "Cycling {2}{U} ({2}{U}, Discard this card: Draw a card.)",
                    cost: {
                        mana: {
                            generic: 2,
                            U: 1,
                        },
                        discardThis: true,
                        cyclingCost: true,
                    },
                    activateFromHand: true,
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
            triggerDescriptors: [
                {
                    id: "esper-sojourners-trigger",
                    oracleText:
                        "When you cycle this card and when this creature dies, you may tap or untap target permanent.",
                    head: {
                        kind: "union",
                        heads: [
                            {
                                kind: "cycled",
                            },
                            {
                                kind: "died",
                                scope: "self",
                            },
                        ],
                    },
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
                    },
                    effects: [
                        {
                            op: "optionChoice",
                            prompt: "Tap or untap the target?",
                            modes: [
                                {
                                    id: "tap",
                                    label: "Tap",
                                    effects: [
                                        {
                                            op: "tapUntap",
                                            action: "tap",
                                            target: {
                                                target: 0,
                                            },
                                        },
                                    ],
                                },
                                {
                                    id: "untap",
                                    label: "Untap",
                                    effects: [
                                        {
                                            op: "tapUntap",
                                            action: "untap",
                                            target: {
                                                target: 0,
                                            },
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    ],
    [
        '"when" + "at": the source entered, your end step began (CR 603.6a + CR 603.2b)',
        {
            oracleId: "4b072fbb-5e61-4009-bcb1-d493eb4a1be4",
            name: "Quantum Entanglement",
            manaCost: "{1}{W}",
            typeLine: "Enchantment",
            oracleText:
                "Flash\nWhen this enchantment enters and at the beginning of your end step, you may pay {1}{W}. When you do, exile target creature you control, then return that card to the battlefield under its owner's control.",
            layout: "normal",
        },
        {
            name: "Quantum Entanglement",
            types: ["Enchantment"],
            manaCost: {
                X: 1,
                W: 1,
            },
            oracleText:
                "Flash\nWhen this enchantment enters and at the beginning of your end step, you may pay {1}{W}. When you do, exile target creature you control, then return that card to the battlefield under its owner's control.",
            staticAbilities: ["flash"],
            triggerDescriptors: [
                {
                    id: "quantum-entanglement-trigger",
                    oracleText:
                        "When this enchantment enters and at the beginning of your end step, you may pay {1}{W}. When you do, exile target creature you control, then return that card to the battlefield under its owner's control.",
                    head: {
                        kind: "union",
                        heads: [
                            {
                                kind: "entered",
                                scope: "self",
                            },
                            {
                                kind: "phase",
                                phase: "END_STEP",
                                scope: "your",
                            },
                        ],
                    },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            cost: {
                                X: 1,
                                W: 1,
                            },
                            prompt: "You may pay {1}{W}. When you do, exile target creature you control, then return that card to the battlefield under its owner's control",
                            bind: "$paid2",
                        },
                        {
                            op: "if",
                            predicate: {
                                binding: "$paid2",
                            },
                            then: [
                                {
                                    op: "reflexiveTrigger",
                                    oracleText:
                                        "When you do, exile target creature you control, then return that card to the battlefield under its owner's control.",
                                    targetRequirement: {
                                        type: "Creature",
                                        count: 1,
                                        controller: "you",
                                    },
                                    effects: [
                                        {
                                            op: "exile",
                                            target: {
                                                target: 0,
                                            },
                                            bind: "$that1",
                                        },
                                        {
                                            op: "moveZone",
                                            target: {
                                                ref: "$that1",
                                            },
                                            from: "exile",
                                            to: "battlefield",
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    ],
    [
        '"whenever" + "whenever", two subjects: a spell cast, a Forest entered (CR 601.2i + CR 603.6a)',
        {
            oracleId: "9f970385-e7c6-40bf-999e-7015693c2250",
            name: "Necklace of Girion",
            manaCost: "{2}{G}",
            typeLine: "Legendary Artifact",
            oracleText:
                "Whenever you cast a green spell and whenever a Forest you control enters, put a +1/+1 counter on target creature you control.\n{T}: Add {G}.",
            layout: "normal",
        },
        {
            name: "Necklace of Girion",
            types: ["Artifact"],
            supertypes: ["Legendary"],
            manaCost: {
                X: 2,
                G: 1,
            },
            oracleText:
                "Whenever you cast a green spell and whenever a Forest you control enters, put a +1/+1 counter on target creature you control.\n{T}: Add {G}.",
            activatedAbilities: [
                {
                    id: "necklace-of-girion-mana",
                    oracleText: "{T}: Add {G}.",
                    cost: {
                        tap: true,
                    },
                    useStack: false,
                    manaProduced: {
                        G: 1,
                    },
                },
            ],
            triggerDescriptors: [
                {
                    id: "necklace-of-girion-trigger",
                    oracleText:
                        "Whenever you cast a green spell and whenever a Forest you control enters, put a +1/+1 counter on target creature you control.",
                    head: {
                        kind: "union",
                        heads: [
                            {
                                kind: "spell-cast",
                                scope: "you",
                                filter: {
                                    colors: ["G"],
                                },
                            },
                            {
                                kind: "entered",
                                scope: "yours",
                                filter: {
                                    subtypes: ["Forest"],
                                },
                            },
                        ],
                    },
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "you",
                    },
                    effects: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: {
                                target: 0,
                            },
                            count: 1,
                        },
                    ],
                },
            ],
        },
    ],
    [
        "the source or another, and a second subject (CR 201.5 + CR 109.2)",
        {
            oracleId: "c629fa91-e13c-494b-a95f-a91b7c52035a",
            name: "Giott, King of the Dwarves",
            manaCost: "{R}{W}",
            typeLine: "Legendary Creature — Dwarf Noble",
            oracleText:
                "Double strike\nWhenever Giott or another Dwarf you control enters and whenever an Equipment you control enters, you may discard a card. If you do, draw a card.",
            power: "1",
            toughness: "1",
            layout: "normal",
        },
        {
            name: "Giott, King of the Dwarves",
            types: ["Creature"],
            supertypes: ["Legendary"],
            subtypes: ["Dwarf", "Noble"],
            manaCost: {
                W: 1,
                R: 1,
            },
            power: 1,
            toughness: 1,
            oracleText:
                "Double strike\nWhenever Giott or another Dwarf you control enters and whenever an Equipment you control enters, you may discard a card. If you do, draw a card.",
            staticAbilities: ["double strike"],
            triggerDescriptors: [
                {
                    id: "giott-king-of-the-dwarves-trigger",
                    oracleText:
                        "Whenever Giott or another Dwarf you control enters and whenever an Equipment you control enters, you may discard a card. If you do, draw a card.",
                    head: {
                        kind: "union",
                        heads: [
                            {
                                kind: "entered",
                                scope: "yours",
                                filter: {
                                    subtypes: ["Dwarf"],
                                },
                            },
                            {
                                kind: "entered",
                                scope: "yours",
                                filter: {
                                    subtypes: ["Equipment"],
                                },
                            },
                        ],
                    },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            cost: {
                                hand: {
                                    action: "discard",
                                    requirements: [
                                        {
                                            filter: {},
                                            count: 1,
                                        },
                                    ],
                                },
                            },
                            prompt: "Discard a card?",
                            bind: "$paid1",
                        },
                        {
                            op: "if",
                            predicate: {
                                binding: "$paid1",
                            },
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
        },
    ],
];

describe("trigger head conjunctions — goldens (CR 603.1b + CR 603.2)", () => {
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

describe("trigger head conjunctions — each half is the lone head", () => {
    it.each([
        ["When you cycle this card", "when this creature dies"],
        ["When this enchantment enters", "at the beginning of your end step"],
        [
            "Whenever you cast a green spell",
            "whenever a Forest you control enters",
        ],
        [
            "Whenever {self} or another Dwarf you control enters",
            "whenever an Equipment you control enters",
        ],
    ])("%s and %s", (first, second) => {
        const lone = [head(first), head(second)];
        expect(lone).not.toContain(null);
        expect(head(`${first} and ${second}`)).toEqual({
            kind: "union",
            heads: lone,
        });
    });

    it("lowers the pair to ONE descriptor, never one per condition", () => {
        const outcome = compileCard(
            oracleCard({
                oracleText:
                    "When this creature enters and whenever you gain life, you gain 1 life.",
            })
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.definition.triggerDescriptors).toHaveLength(1);
        expect(outcome.definition.triggerDescriptors?.[0]?.head.kind).toBe(
            "union"
        );
    });

    it("an exact two-condition row keeps its own kind (CR 603.2)", () => {
        expect(
            head(
                "When this creature enters and at the beginning of your upkeep"
            )
        ).toEqual({ kind: "enters-or-upkeep" });
    });
});

describe("trigger head conjunctions — refused neighbours (ADR 0105 § 2)", () => {
    it.each([
        // A condition no head rule reads stays refused, whatever its partner.
        [
            "a half no rule reads",
            "When this creature enters and whenever you fully unlock a Room",
        ],
        // Three conditions are not two.
        [
            "three conditions",
            "When this creature enters and whenever you gain life and whenever an opponent draws a card",
        ],
        // …even where one split leaves a second half an exact row reads.
        [
            "three conditions, two of them an exact row",
            "When this creature dies and when this creature enters and when you sacrifice it",
        ],
        // A union's halves are heads of their own kinds, never a union.
        [
            "a half that is itself a union",
            "When this creature enters or dies and whenever you gain life",
        ],
        // One event with a count, not two conditions.
        [
            "an attack with company",
            "Whenever this creature and at least two other creatures attack",
        ],
    ])("%s: %s", (_form, span) => {
        expect(head(span)).toBeNull();
        expect(
            compileCard(oracleCard({ oracleText: `${span}, you gain 1 life.` }))
                .state
        ).toBe("unparsed");
    });
});
