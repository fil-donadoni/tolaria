// "they lose N life" (CR 119.3): the plural pronoun as a life
// subject, naming the ONE player the trigger head named — the caster of the
// spell, the player whose upkeep it is. The same referent as "that player",
// resolved by the same lowering site; a head that names no player gives the
// pronoun no referent and the line is refused.
//
//  1. GOLDEN — the two corpus forms, each a real card compiled whole.
//  2. REFUSED — the neighbours the rule does not read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const HAVOC = oracleCard({
    name: "Havoc",
    manaCost: "{1}{R}",
    typeLine: "Enchantment",
    oracleText: "Whenever an opponent casts a white spell, they lose 2 life.",
    power: undefined,
    toughness: undefined,
    oracleId: "d95aeeb0-b722-4f70-85fc-6866be4854bd",
});

const SHRIEKING_AFFLICTION = oracleCard({
    name: "Shrieking Affliction",
    manaCost: "{B}",
    typeLine: "Enchantment",
    oracleText:
        "At the beginning of each opponent's upkeep, if that player has one or fewer cards in hand, they lose 3 life.",
    power: undefined,
    toughness: undefined,
    oracleId: "9e3f5d0b-103f-40e2-beb5-26b1fcb136f3",
});

describe("golden (CR 119.3)", () => {
    it("Havoc — they are the caster a spell-cast head named", () => {
        const outcome = compileCard(HAVOC);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Havoc",
                types: ["Enchantment"],
                manaCost: { X: 1, R: 1 },
                oracleText: HAVOC.oracleText,
                triggerDescriptors: [
                    {
                        id: "havoc-trigger",
                        oracleText: HAVOC.oracleText,
                        head: {
                            kind: "spell-cast",
                            scope: "opponent",
                            filter: { colors: ["W"] },
                        },
                        effects: [
                            {
                                op: "loseLife",
                                player: { ref: "$event.caster" },
                                amount: 2,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Shrieking Affliction — they are the player whose upkeep it is", () => {
        const outcome = compileCard(SHRIEKING_AFFLICTION);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Shrieking Affliction",
                types: ["Enchantment"],
                manaCost: { B: 1 },
                oracleText: SHRIEKING_AFFLICTION.oracleText,
                triggerDescriptors: [
                    {
                        id: "shrieking-affliction-trigger",
                        oracleText: SHRIEKING_AFFLICTION.oracleText,
                        head: {
                            kind: "phase",
                            phase: "UPKEEP",
                            scope: "opponents",
                        },
                        condition: {
                            kind: "hand-count",
                            player: { eventField: "activePlayerId" },
                            atMost: 1,
                        },
                        effects: [
                            {
                                op: "loseLife",
                                player: { ref: "$event.activePlayerId" },
                                amount: 3,
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("refused neighbours (fail-closed)", () => {
    it.each([
        // A head that names no player: the pronoun has no referent.
        [
            "a head naming no player",
            "At the beginning of your upkeep, they lose 2 life.",
        ],
        // A spell has no head at all.
        ["a spell", "They lose 2 life."],
        // The corpus prints the pronoun only losing life.
        [
            "the pronoun gaining life",
            "Whenever an opponent casts a white spell, they gain 2 life.",
        ],
        // The singular verb disagrees with the plural pronoun.
        [
            "a singular verb",
            "Whenever an opponent casts a white spell, they loses 2 life.",
        ],
    ])("refuses %s", (_what, oracleText) => {
        const outcome = compileCard(oracleCard({ ...HAVOC, oracleText }));
        expect(outcome.state).toBe("unparsed");
    });
});
