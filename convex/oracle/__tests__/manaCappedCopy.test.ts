// The as-enters copy of a battlefield creature capped by the mana spent to cast
// the entering permanent, with a subtype and keyword exception (CR 707.2,
// CR 614.1c, CR 400.7d, CR 707.9b — Mockingbird's line).
//
//  1. GOLDEN — Mockingbird compiled whole.
//  2. REFUSALS — the printed neighbours this rule must not read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const MOCKINGBIRD_TEXT =
    "Flying\nYou may have this creature enter as a copy of any creature on the battlefield with mana value less than or equal to the amount of mana spent to cast this creature, except it's a Bird in addition to its other types and it has flying.";

function mockingbirdWith(oracleText: string) {
    return oracleCard({
        oracleId: "b9df2cdf-397c-458d-89cf-911568737ffa",
        name: "Mockingbird",
        manaCost: "{X}{U}",
        typeLine: "Creature — Bird Bard",
        oracleText,
        power: "1",
        toughness: "1",
    });
}

describe("mana-capped as-enters copy — golden", () => {
    it("Mockingbird: copies a creature with mana value up to the mana spent, a Bird with flying (CR 400.7d, CR 707.9b)", () => {
        const outcome = compileCard(mockingbirdWith(MOCKINGBIRD_TEXT));
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") throw new Error("unparsed");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Mockingbird",
                types: ["Creature"],
                subtypes: ["Bird", "Bard"],
                manaCost: { X: "X", U: 1 },
                power: 1,
                toughness: 1,
                oracleText: MOCKINGBIRD_TEXT,
                staticAbilities: ["flying"],
                noteManaSpent: true,
                entersWith: {
                    asEnters: [
                        {
                            kind: "copy",
                            filter: { types: "Creature" },
                            manaValueAtMost: "manaSpentToCast",
                            opts: {
                                additionalSubtypes: ["Bird"],
                                additionalStaticAbilities: ["flying"],
                            },
                        },
                    ],
                },
            })
        );
    });
});

describe("mana-capped as-enters copy — refusals", () => {
    const refused = (line: string) =>
        compileCard(mockingbirdWith(`Flying\n${line}`)).state;

    it("refuses a subtype that is not a creature type", () => {
        expect(
            refused(
                "You may have this creature enter as a copy of any creature on the battlefield with mana value less than or equal to the amount of mana spent to cast this creature, except it's a Forest in addition to its other types and it has flying."
            )
        ).toBe("unparsed");
    });

    it("refuses a keyword the engine does not implement", () => {
        expect(
            refused(
                "You may have this creature enter as a copy of any creature on the battlefield with mana value less than or equal to the amount of mana spent to cast this creature, except it's a Bird in addition to its other types and it has wibble."
            )
        ).toBe("unparsed");
    });

    it("refuses a cap read off another object's mana", () => {
        expect(
            refused(
                "You may have this creature enter as a copy of any creature on the battlefield with mana value less than or equal to the amount of mana spent to cast that spell, except it's a Bird in addition to its other types and it has flying."
            )
        ).toBe("unparsed");
    });

    it("refuses Sakashima's Student's creature-types-only exception", () => {
        expect(
            refused(
                "You may have this creature enter as a copy of any creature on the battlefield, except it's a Ninja in addition to its other creature types."
            )
        ).toBe("unparsed");
    });
});
