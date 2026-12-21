// "Target player reveals their hand and discards all cards of each of the
// sacrificed creature's colors." — the colours of the permanent the spell's
// own additional cost sacrificed, read as last known information (CR 608.2h)
// and used as the discard filter (CR 105.2, CR 701.9a).
//
// Layers:
//
//  1. GOLDEN fixture — Mind Extraction compiled whole.
//  2. REFUSALS — the neighbours with no snapshot to read: no sacrifice cost,
//     a sacrifice cost of another type, an ability rather than a spell.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const MIND_EXTRACTION_TEXT =
    "As an additional cost to cast this spell, sacrifice a creature.\nTarget player reveals their hand and discards all cards of each of the sacrificed creature's colors.";

function spell(name: string, oracleText: string, typeLine = "Sorcery") {
    return oracleCard({
        name,
        manaCost: "{2}{B}",
        typeLine,
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

describe("discard by the sacrificed creature's colours — golden (CR 105.2, CR 608.2h)", () => {
    it("Mind Extraction", () => {
        const outcome = compileCard(
            spell("Mind Extraction", MIND_EXTRACTION_TEXT)
        );
        if (outcome.state === "unparsed")
            throw new Error(`unparsed: ${JSON.stringify(outcome.gaps)}`);
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Mind Extraction",
                types: ["Sorcery"],
                manaCost: { X: 2, B: 1 },
                oracleText: MIND_EXTRACTION_TEXT,
                additionalCosts: { sacrificeFilter: { types: ["Creature"] } },
                targetRequirement: { type: "player", count: 1 },
                effects: [
                    { op: "reveal", player: { target: 0 }, zone: "hand" },
                    {
                        op: "discard",
                        player: { target: 0 },
                        filter: { color: { sacrificed: { read: "colors" } } },
                    },
                ],
            })
        );
    });
});

describe("discard by the sacrificed creature's colours — refusals (fail-closed)", () => {
    const refused = (text: string, typeLine = "Sorcery") =>
        compileCard(spell("Probe", text, typeLine)).state === "unparsed";

    it("no additional cost sacrificed anything: there is no snapshot to read", () => {
        expect(
            refused(
                "Target player reveals their hand and discards all cards of each of the sacrificed creature's colors."
            )
        ).toBe(true);
    });

    it("the cost sacrificed an artifact, not the creature the sentence names", () => {
        expect(
            refused(
                "As an additional cost to cast this spell, sacrifice an artifact.\nTarget player reveals their hand and discards all cards of each of the sacrificed creature's colors."
            )
        ).toBe(true);
    });

    it("the cost paid life, a leg with no sacrificed object", () => {
        expect(
            refused(
                "As an additional cost to cast this spell, pay 3 life.\nTarget player reveals their hand and discards all cards of each of the sacrificed creature's colors."
            )
        ).toBe(true);
    });

    it("a permanent's ability has no cast-cost snapshot", () => {
        expect(
            refused(
                "{T}, Sacrifice a creature: Target player reveals their hand and discards all cards of each of the sacrificed creature's colors.",
                "Artifact"
            )
        ).toBe(true);
    });
});
