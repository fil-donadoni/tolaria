// "When you next cast an instant or sorcery spell this turn, copy that spell.
// You may choose new targets for the copy." (CR 603.7a, CR 603.7b, CR 707.10),
// issue #11607.
//
//  1. GOLDEN — real corpus cards compiled whole.
//  2. REFUSALS — the neighbours this rule must NOT read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const COPY =
    "When you next cast an instant or sorcery spell this turn, copy that spell.";
const OFFER = "You may choose new targets for the copy.";

const EFFECTS = [
    {
        op: "delayedTrigger",
        timing: "this-turn-next-instant-sorcery-cast",
        oracleText: `${COPY} ${OFFER}`,
        effects: [
            {
                op: "copySpell",
                target: { ref: "$event.spell" },
                newTargets: true,
            },
        ],
    },
];

describe("copy the next instant or sorcery you cast this turn", () => {
    it("compiles Galvanic Iteration whole, flashback included", () => {
        const text = `${COPY} ${OFFER}\nFlashback {1}{U}{R} (You may cast this card from your graveyard for its flashback cost. Then exile it.)`;
        const outcome = compileCard(
            oracleCard({
                name: "Galvanic Iteration",
                manaCost: "{U}{R}",
                typeLine: "Instant",
                oracleText: text,
            })
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Galvanic Iteration",
                types: ["Instant"],
                manaCost: { U: 1, R: 1 },
                oracleText: text,
                effects: EFFECTS,
                flashback: { X: 1, U: 1, R: 1 },
            })
        );
    });

    it.each([
        ["no new-targets offer", COPY],
        ["two copies", `${COPY.replace("spell.", "spell twice.")} ${OFFER}`],
        [
            "another spell class",
            `${COPY.replace("an instant or sorcery", "a creature")} ${OFFER}`,
        ],
        [
            "a mana value restriction",
            `${COPY.replace("spell this turn", "spell with mana value 3 or less this turn")} ${OFFER}`,
        ],
        ["the offer twice", `${COPY} ${OFFER} ${OFFER}`],
    ])("refuses %s", (_label, text) => {
        const outcome = compileCard(
            oracleCard({
                name: "Test Refusal",
                manaCost: "{R}",
                typeLine: "Instant",
                oracleText: text,
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});
