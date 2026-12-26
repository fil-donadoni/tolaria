// The counter threshold (CR 122.1): "… has four or more quest counters on it",
// read as the condition of a reflexive ability (CR 603.12 + CR 603.4, an
// intervening "if").
//
//  1. FORM — the reflexive one (Earthbender Ascension, the golden).
//  2. REFUSALS — a reflexive whose action is not a counter put on the source,
//     another object's tally.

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
    // Not quarantined: the script validates, `$source` in the reflexive body
    // included (CR 603.12 + CR 603.7e).
    expect(outcome).toMatchObject({ state: "ready" });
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

describe("counter threshold — form (CR 122.1)", () => {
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
});

describe("counter threshold — refusals", () => {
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
                "Landfall — Whenever a land you control enters, put a quest counter on this enchantment. When you do, if that creature has four or more quest counters on it, draw a card."
            )
        ).toBe(true);
    });
});
