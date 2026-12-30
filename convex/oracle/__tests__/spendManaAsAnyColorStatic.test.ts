// "<You|Players> may spend mana as though it were mana of any color"
// (CR 609.4b / 105.1, issue #14430): the battlefield `mana-substitution` static
// at "any color" breadth, for the source's controller (CR 109.5) or for every
// player.
//
// The "Players" golden is Mycosynth Lattice's whole definition
// (`colorlessSetStatic.test.ts`); this file pins the "You" form on Chromatic
// Orrery's line and the scoped neighbours the frame must not read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const CHROMATIC_ORRERY_FIXING =
    "You may spend mana as though it were mana of any color.";

function compileLine(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Test Orrery",
            manaCost: "{7}",
            typeLine: "Legendary Artifact",
            power: undefined,
            toughness: undefined,
            oracleText,
        })
    );
}

describe("spend mana as though it were mana of any color — goldens (CR 609.4b)", () => {
    it("You: the controller's any-colour fixing (Chromatic Orrery's line)", () => {
        const outcome = compileLine(CHROMATIC_ORRERY_FIXING);
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.definition.compiledStaticEffects).toEqual([
            { kind: "mana-substitution", breadth: "any-color" },
        ]);
    });

    it("Chromatic Orrery keeps only its draw line as a gap", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Chromatic Orrery",
                manaCost: "{7}",
                typeLine: "Legendary Artifact",
                power: undefined,
                toughness: undefined,
                oracleText: `${CHROMATIC_ORRERY_FIXING}\n{T}: Add {C}{C}{C}{C}{C}.\n{5}, {T}: Draw a card for each color among permanents you control.`,
            })
        );
        const gaps =
            outcome.state === "unparsed"
                ? outcome.gaps.map((gap) => gap.fragment)
                : [];
        expect(gaps).not.toContain(CHROMATIC_ORRERY_FIXING);
    });
});

describe("spend mana as though it were mana of any color — refusals (fail-closed)", () => {
    it.each([
        // Scoped to one cost: each its own form (CR 609.4b's "to …" tail).
        "You may spend mana as though it were mana of any color to activate abilities of creatures you control.",
        "You may spend mana as though it were mana of any color to cast planeswalker spells.",
        // Any TYPE: no static card prints it on its own.
        "You may spend mana as though it were mana of any type.",
        // A coloured source mana: Sunglasses of Urza's pair form.
        "You may spend white mana as though it were mana of any color.",
        // Another player set.
        "Each opponent may spend mana as though it were mana of any color.",
    ])("%s", (line) => {
        expect(compileLine(line).state).toBe("unparsed");
    });
});
