// The counter threshold (CR 122.1): "… has four or more quest counters on it",
// read as the condition of a reflexive ability (CR 603.12 + CR 603.4, an
// intervening "if") and as the gate of a later sentence (CR 608.2c).
//
//  1. FORMS — the reflexive one (Earthbender Ascension, the golden) and the
//     sentence gate naming the source.
//  2. REFUSALS — an "it" with no counter put on the source before it, a
//     reflexive whose action is not that put, another object's tally.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function enchantment(oracleText: string) {
    return oracleCard({
        name: "Test Ascension",
        manaCost: "{2}{G}",
        typeLine: "Enchantment",
        oracleText,
    });
}

function effectsOf(oracleText: string) {
    const outcome = compileCard(enchantment(oracleText));
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome.definition.triggerDescriptors?.[0]?.effects;
}

function refused(oracleText: string): boolean {
    return compileCard(enchantment(oracleText)).state === "unparsed";
}

const SOURCE = { ref: "$source" };
const FOUR_QUEST = {
    left: { counters: { of: SOURCE, type: "quest" } },
    op: "ge",
    right: 4,
};

describe("counter threshold — forms (CR 122.1)", () => {
    it("reflexive intervening-if: checked as it triggers and as it resolves (CR 603.4)", () => {
        const effects = effectsOf(
            "Landfall — Whenever a land you control enters, put a quest counter on this enchantment. When you do, if it has four or more quest counters on it, put a +1/+1 counter on target creature you control. It gains trample until end of turn."
        );
        expect(effects).toEqual([
            {
                op: "counters",
                action: "add",
                counter: "quest",
                target: SOURCE,
                count: 1,
                bindCount: "$placed1",
            },
            {
                op: "if",
                predicate: {
                    left: { ref: "$placed1" },
                    op: "ge",
                    right: 1,
                },
                then: [
                    {
                        op: "if",
                        predicate: FOUR_QUEST,
                        then: [
                            expect.objectContaining({
                                op: "reflexiveTrigger",
                                effects: [
                                    {
                                        op: "if",
                                        predicate: FOUR_QUEST,
                                        then: [
                                            expect.objectContaining({
                                                op: "counters",
                                                counter: "+1/+1",
                                                target: { target: 0 },
                                            }),
                                            expect.objectContaining({
                                                target: { target: 0 },
                                            }),
                                        ],
                                    },
                                ],
                            }),
                        ],
                    },
                ],
            },
        ]);
    });

    it("sentence gate naming the source (CR 608.2c)", () => {
        const effects = effectsOf(
            "Landfall — Whenever a land you control enters, put a quest counter on this enchantment. Then if this enchantment has four or more quest counters on it, draw a card."
        );
        expect(effects).toEqual([
            expect.objectContaining({ op: "counters", counter: "quest" }),
            {
                op: "if",
                predicate: FOUR_QUEST,
                then: [expect.objectContaining({ op: "draw" })],
            },
        ]);
    });
});

describe("counter threshold — refusals", () => {
    it('a sentence-gate "it" with no antecedent is refused', () => {
        expect(
            refused(
                "Landfall — Whenever a land you control enters, you gain 1 life. Then if it has four or more quest counters on it, draw a card."
            )
        ).toBe(true);
    });

    it('a reflexive "it" after an action other than the source\'s own put is refused', () => {
        expect(
            refused(
                "Landfall — Whenever a land you control enters, you may sacrifice a creature. When you do, if it has four or more quest counters on it, draw a card."
            )
        ).toBe(true);
    });

    it("another object's tally is refused", () => {
        expect(
            refused(
                "Landfall — Whenever a land you control enters, put a quest counter on this enchantment. Then if that creature has four or more quest counters on it, draw a card."
            )
        ).toBe(true);
    });
});
