// A chosen number read back as a mana value (CR 107.1c + CR 202.3):
// "Choose a number. Destroy all artifacts and creatures with mana value equal
// to that number. Then target player reveals their hand and discards all
// nonland cards with mana value equal to the number." (Void).
//
//  1. GOLDEN — Void compiled whole: the nomination binds `$n`, the sweep's
//     filter and the hand discard's filter both read it as `manaValueEquals`.
//  2. REFUSALS — the nomination with no reader, a reader with no nomination,
//     and an anaphor in the position the corpus does not print it.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const CHOOSE = "Choose a number.";
const SWEEP =
    "Destroy all artifacts and creatures with mana value equal to that number.";
const DISCARD =
    "Then target player reveals their hand and discards all nonland cards with mana value equal to the number.";

function sorcery(oracleText: string) {
    return oracleCard({
        oracleId: "fdb28fd3-70fb-43c3-b367-9cf0d2c46e06",
        name: "Void",
        manaCost: "{3}{B}{R}",
        oracleText,
        typeLine: "Sorcery",
        power: undefined,
        toughness: undefined,
    });
}

describe("a chosen number read as a mana value (CR 107.1c + CR 202.3)", () => {
    it("golden — Void", () => {
        const text = `${CHOOSE} ${SWEEP} ${DISCARD}`;
        const result = compileCard(sorcery(text));
        expect(result.state).toBe("ready");
        if (result.state !== "ready") return;
        expect(sortKeys(result.definition)).toEqual(
            sortKeys({
                name: "Void",
                types: ["Sorcery"],
                manaCost: { X: 3, B: 1, R: 1 },
                oracleText: text,
                effects: [
                    {
                        op: "chooseNumber",
                        player: "controller",
                        prompt: "Choose a number.",
                        bind: "$n",
                    },
                    {
                        op: "forEach",
                        select: {
                            set: "permanents",
                            zone: "battlefield",
                            filter: {
                                type: ["Artifact", "Creature"],
                                manaValueEquals: { ref: "$n" },
                            },
                        },
                        effects: [{ op: "destroy", target: { ref: "$each" } }],
                    },
                    { op: "reveal", player: { target: 0 }, zone: "hand" },
                    {
                        op: "discard",
                        player: { target: 0 },
                        filter: {
                            excludeType: "Land",
                            manaValueEquals: { ref: "$n" },
                        },
                    },
                ],
                targetRequirement: { type: "player", count: 1 },
            })
        );
    });

    it.each([
        ["the nomination alone", CHOOSE],
        [
            "the nomination before an effect that never reads it",
            `${CHOOSE} Draw a card.`,
        ],
        ["the sweep with no nomination", SWEEP],
        ["the discard with no nomination", DISCARD],
        [
            "the sweep's anaphor as the discard prints it",
            `${CHOOSE} Destroy all artifacts and creatures with mana value equal to the number.`,
        ],
        [
            "the discard's anaphor as the sweep prints it",
            `${CHOOSE} Then target player reveals their hand and discards all nonland cards with mana value equal to that number.`,
        ],
        [
            "a revealer the frame does not name",
            `${CHOOSE} Target opponent reveals their hand and discards all nonland cards with mana value equal to the number.`,
        ],
        [
            "a discard of a card set the frame does not name",
            `${CHOOSE} Target player reveals their hand and discards all creature cards with mana value equal to the number.`,
        ],
    ])("refuses %s", (_label, text) => {
        expect(compileCard(sorcery(text)).state).toBe("unparsed");
    });
});
