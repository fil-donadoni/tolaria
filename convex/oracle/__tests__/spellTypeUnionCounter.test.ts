// Counter targets of two or three card types (CR 701.6a, CR 112.1, CR 205.2a,
// issue #14372): "Counter target <type> or <type> spell".

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function instant(name: string, manaCost: string, oracleText: string) {
    return oracleCard({
        name,
        manaCost,
        oracleText,
        typeLine: "Instant",
        power: undefined,
        toughness: undefined,
    });
}

/** The counter's announced requirement, or the refusal. */
function requirementOf(oracleText: string) {
    const outcome = compileCard(instant("Probe", "{U}{U}", oracleText));
    if (outcome.state === "unparsed") return "unparsed";
    return outcome.definition.targetRequirement;
}

describe("counter target <type> or <type> spell", () => {
    it("reads a two-type union — Mystic Denial", () => {
        const outcome = compileCard(
            instant(
                "Mystic Denial",
                "{1}{U}{U}",
                "Counter target creature or sorcery spell."
            )
        );
        if (outcome.state === "unparsed") throw new Error("unparsed");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Mystic Denial",
                types: ["Instant"],
                manaCost: { X: 1, U: 2 },
                oracleText: "Counter target creature or sorcery spell.",
                effects: [{ op: "counter", target: { target: 0 } }],
                targetRequirement: {
                    type: "spell",
                    count: 1,
                    spellTypeFilter: ["Creature", "Sorcery"],
                },
            })
        );
    });

    it.each([
        ["creature or enchantment", ["Creature", "Enchantment"]],
        ["artifact or creature", ["Artifact", "Creature"]],
        ["creature or planeswalker", ["Creature", "Planeswalker"]],
        [
            "artifact, creature, or planeswalker",
            ["Artifact", "Creature", "Planeswalker"],
        ],
        [
            "enchantment, instant, or sorcery",
            ["Enchantment", "Instant", "Sorcery"],
        ],
    ])("reads 'target %s spell'", (words, types) => {
        expect(requirementOf(`Counter target ${words} spell.`)).toEqual({
            type: "spell",
            count: 1,
            spellTypeFilter: types,
        });
    });

    it.each([
        // A subtype and a supertype are not card types (CR 205.2a).
        "creature or Aura",
        "creature or legendary",
        "creature or creature",
        "creature, or sorcery",
    ])("refuses 'target %s spell'", (words) => {
        expect(requirementOf(`Counter target ${words} spell.`)).toBe(
            "unparsed"
        );
    });
});
