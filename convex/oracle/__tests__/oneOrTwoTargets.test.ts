// "one or two target …" (CR 601.2c, CR 115.1) and the owner-scoped group,
// "… you own" (CR 108.3), issue #14372.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function spell(
    name: string,
    manaCost: string,
    typeLine: string,
    oracleText: string
) {
    return oracleCard({
        name,
        manaCost,
        oracleText,
        typeLine,
        power: undefined,
        toughness: undefined,
    });
}

function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome.definition;
}

const BOUNCE_TWO = [
    { op: "moveZone", target: { target: 0 }, to: "hand" },
    { op: "moveZone", target: { target: 1 }, to: "hand" },
];

describe("one or two target … (CR 601.2c)", () => {
    it("reads permanents to their owners' hands — Counterintelligence", () => {
        const text =
            "Return one or two target creatures to their owners' hands.";
        expect(
            sortKeys(
                compiled(
                    spell("Counterintelligence", "{2}{U}{U}", "Sorcery", text)
                )
            )
        ).toEqual(
            sortKeys({
                name: "Counterintelligence",
                types: ["Sorcery"],
                manaCost: { X: 2, U: 2 },
                oracleText: text,
                effects: BOUNCE_TWO,
                targetRequirement: {
                    type: "Creature",
                    count: { min: 1, max: 2 },
                },
            })
        );
    });

    it("reads the whole modal spell — Get Out", () => {
        const counter = "Counter target creature or enchantment spell.";
        const bounce =
            "Return one or two target creatures and/or enchantments you own to your hand.";
        const text = `Choose one —\n• ${counter}\n• ${bounce}`;
        expect(
            sortKeys(compiled(spell("Get Out", "{U}{U}", "Instant", text)))
        ).toEqual(
            sortKeys({
                name: "Get Out",
                types: ["Instant"],
                manaCost: { U: 2 },
                oracleText: text,
                modes: [
                    {
                        id: "get-out-mode-1",
                        label: counter.slice(0, -1),
                        oracleText: counter,
                        effects: [{ op: "counter", target: { target: 0 } }],
                        targetRequirement: {
                            type: "spell",
                            count: 1,
                            spellTypeFilter: ["Creature", "Enchantment"],
                        },
                    },
                    {
                        id: "get-out-mode-2",
                        label: bounce.slice(0, -1),
                        oracleText: bounce,
                        effects: BOUNCE_TWO,
                        targetRequirement: {
                            type: ["Creature", "Enchantment"],
                            count: { min: 1, max: 2 },
                            owner: "you",
                        },
                    },
                ],
            })
        );
    });

    it.each([
        // "you own" is read of a counted battlefield group only.
        "Return target creature you own to your hand.",
        "Return one or two target creature cards you own from your graveyard to your hand.",
        "Destroy all creatures you own.",
        // A permanent you only control is not yours to take to your hand.
        "Return one or two target creatures you control to your hand.",
    ])("refuses %s", (text) => {
        const card = spell("Probe", "{U}{U}", "Instant", text);
        expect(compileCard(card).state).toBe("unparsed");
    });
});
