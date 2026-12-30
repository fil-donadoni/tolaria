// "Exile target spell." / "Exile any number of target spells." (CR 701.13a):
// a spell is on the stack, so the exile is the stack departure
// `moveSpellFromStack` — not the battlefield `exile` Op and not a counter
// (CR 701.6a). The open-ended count announces a variable number of spells into
// one requirement (CR 601.2c), iterated by `forEach { set: "targets", zone:
// "stack" }`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function instant(oracleText: string) {
    return oracleCard({
        name: "Probe",
        manaCost: "{2}{U}{U}",
        oracleText,
        typeLine: "Instant",
        power: undefined,
        toughness: undefined,
    });
}

function compiledFields(oracleText: string) {
    const outcome = compileCard(instant(oracleText));
    if (outcome.state === "unparsed")
        throw new Error(`unparsed: ${JSON.stringify(outcome.gaps)}`);
    const { targetRequirement, effects } = outcome.definition as {
        targetRequirement?: unknown;
        effects?: unknown;
    };
    return sortKeys({ targetRequirement, effects });
}

describe("exile target spells (CR 701.13a, CR 601.2c)", () => {
    it("any number of target spells: one requirement from zero, each exiled", () => {
        expect(compiledFields("Exile any number of target spells.")).toEqual(
            sortKeys({
                targetRequirement: { type: "spell", count: { min: 0 } },
                effects: [
                    {
                        op: "forEach",
                        select: { set: "targets", zone: "stack" },
                        effects: [
                            {
                                op: "moveSpellFromStack",
                                target: { ref: "$each" },
                                destination: "exile",
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("target spell: the one announced spell, exiled", () => {
        expect(compiledFields("Exile target spell.")).toEqual(
            sortKeys({
                targetRequirement: { type: "spell", count: 1 },
                effects: [
                    {
                        op: "moveSpellFromStack",
                        target: { target: 0 },
                        destination: "exile",
                    },
                ],
            })
        );
    });

    it.each([
        ["Exile any number of target creatures."],
        [
            "Exile any number of target spells, then return them to their owners' hands.",
        ],
        [
            "Exile any number of target spells. Draw a card for each spell exiled this way.",
        ],
    ])("refused: %s", (line) => {
        expect(compileCard(instant(line)).state).toBe("unparsed");
    });
});
