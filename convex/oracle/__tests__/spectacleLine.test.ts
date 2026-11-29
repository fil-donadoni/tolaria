// The "Spectacle [cost]" keyword line (CR 702.137a, issue #10529).
//
//  1. GOLDEN fixtures — a real corpus card per accepted cost form, compiled
//     whole: the cost lands on one `CardDefinition.alternativeCosts` entry
//     gated by the `opponent-lost-life-this-turn` condition, the shape
//     `alternativeCostConditionMet` reads.
//  2. REFUSALS — the neighbours the rule must NOT read (ADR 0105 § 2).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { keywordLineSlot } from "../grammar/slots/keywordLine";
import { oracleCard, parseContext } from "./oracle.fixture";

const REMINDER =
    "(You may cast this spell for its spectacle cost rather than its mana cost if an opponent lost life this turn.)";

function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

describe("Spectacle [cost] — goldens (CR 702.137a)", () => {
    it("Skewer the Critics: a coloured spectacle cost beside a spell line", () => {
        const oracleText = `Spectacle {R} ${REMINDER}\nSkewer the Critics deals 3 damage to any target.`;
        expect(
            compiled(
                oracleCard({
                    name: "Skewer the Critics",
                    manaCost: "{2}{R}",
                    typeLine: "Sorcery",
                    oracleText,
                    power: undefined,
                    toughness: undefined,
                })
            )
        ).toMatchObject({
            name: "Skewer the Critics",
            types: ["Sorcery"],
            manaCost: { X: 2, R: 1 },
            alternativeCosts: [
                {
                    id: "spectacle",
                    description: "Spectacle {R}",
                    mana: { R: 1 },
                    condition: { kind: "opponent-lost-life-this-turn" },
                },
            ],
        });
    });

    it("Spikewheel Acrobat: a generic-and-coloured spectacle cost on a creature", () => {
        const oracleText = `Spectacle {2}{R} ${REMINDER}`;
        expect(
            compiled(
                oracleCard({
                    name: "Spikewheel Acrobat",
                    manaCost: "{3}{R}",
                    typeLine: "Creature — Human Rogue",
                    oracleText,
                    power: "5",
                    toughness: "2",
                })
            )
        ).toEqual({
            name: "Spikewheel Acrobat",
            types: ["Creature"],
            subtypes: ["Human", "Rogue"],
            manaCost: { X: 3, R: 1 },
            power: 5,
            toughness: 2,
            oracleText,
            alternativeCosts: [
                {
                    id: "spectacle",
                    description: "Spectacle {2}{R}",
                    mana: { X: 2, R: 1 },
                    condition: { kind: "opponent-lost-life-this-turn" },
                },
            ],
        });
    });

    it("Hackrobat: a two-colour spectacle cost", () => {
        const read = keywordLineSlot.run("Spectacle {B}{R}", parseContext());
        expect(read.ok).toBe(true);
        if (read.ok)
            expect(read.value).toEqual({
                kind: "spectacle",
                cost: { B: 1, R: 1 },
                description: "Spectacle {B}{R}",
            });
    });
});

describe("Spectacle [cost] — refusals (fail-closed)", () => {
    const refused = [
        // {X} on an alternative cost's mana leg: exercised by no card.
        "Spectacle {X}{R}",
        // A Phyrexian or hybrid pip: printed on no spectacle line.
        "Spectacle {R/P}",
        "Spectacle {B/R}",
        // A non-mana cost.
        "Spectacle—Pay 2 life.",
    ];
    for (const line of refused) {
        it(`REFUSES "${line}"`, () => {
            expect(keywordLineSlot.run(line, parseContext()).ok).toBe(false);
        });
    }

    it("a second spectacle line is a lowering refusal", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Spikewheel Acrobat",
                manaCost: "{3}{R}",
                typeLine: "Creature — Human Rogue",
                oracleText: "Spectacle {2}{R}\nSpectacle {R}",
                power: "5",
                toughness: "2",
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});
