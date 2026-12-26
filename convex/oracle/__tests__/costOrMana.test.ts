// "As an additional cost to cast this spell, <cost> or pay {…}" (CR 601.2b) —
// the caster announces which of two additional costs they pay.
//
//  1. GOLDEN fixtures — real corpus cards compiled whole, one per accepted
//     form: a discard (Lightning Axe) and a sacrifice (Lash of the Balrog,
//     Eaten Alive with coloured mana), and the mana-first order, printed only
//     with a sacrifice (Deadly Precision).
//  2. REFUSALS — the neighbours no fixture reads: a mana-first discard, a
//     reveal, a life payment against mana, a filtered discard, and a right
//     half that is not mana.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function compiled(overrides: Parameters<typeof oracleCard>[0]) {
    const outcome = compileCard(oracleCard(overrides));
    expect(outcome.state).toBe("ready");
    return sortKeys(outcome.state === "ready" ? outcome.definition : {});
}

describe("<cost> or pay {…} — golden fixtures (CR 601.2b)", () => {
    it("Lightning Axe: discard a card or pay {5} is two announced legs", () => {
        const oracleText =
            "As an additional cost to cast this spell, discard a card or pay {5}.\nLightning Axe deals 5 damage to target creature.";
        expect(
            compiled({
                name: "Lightning Axe",
                manaCost: "{R}",
                typeLine: "Instant",
                oracleText,
                power: undefined,
                toughness: undefined,
            })
        ).toEqual(
            sortKeys({
                name: "Lightning Axe",
                types: ["Instant"],
                manaCost: { R: 1 },
                oracleText,
                effects: [{ op: "dealDamage", amount: 5, to: { target: 0 } }],
                targetRequirement: { type: "Creature", count: 1 },
                additionalCosts: {
                    oneOf: [
                        {
                            id: "discard",
                            label: "Discard a card",
                            discard: { filter: {}, count: 1 },
                        },
                        {
                            id: "pay-mana",
                            label: "Pay {5}",
                            mana: { X: 5 },
                        },
                    ],
                },
            })
        );
    });

    it("Lash of the Balrog: sacrifice a creature or pay {4}", () => {
        const oracleText =
            "As an additional cost to cast this spell, sacrifice a creature or pay {4}.\nDestroy target creature.";
        expect(
            compiled({
                name: "Lash of the Balrog",
                manaCost: "{B}",
                typeLine: "Sorcery",
                oracleText,
                power: undefined,
                toughness: undefined,
            })
        ).toMatchObject({
            additionalCosts: {
                oneOf: [
                    {
                        id: "sacrifice",
                        label: "Sacrifice a creature",
                        sacrificeFilter: { types: ["Creature"] },
                    },
                    { id: "pay-mana", label: "Pay {4}", mana: { X: 4 } },
                ],
            },
        });
    });

    it("Eaten Alive: the mana leg keeps its coloured pip", () => {
        const oracleText =
            "As an additional cost to cast this spell, sacrifice a creature or pay {3}{B}.\nExile target creature or planeswalker.";
        expect(
            compiled({
                name: "Eaten Alive",
                manaCost: "{B}",
                typeLine: "Sorcery",
                oracleText,
                power: undefined,
                toughness: undefined,
            })
        ).toMatchObject({
            additionalCosts: {
                oneOf: [
                    { id: "sacrifice" },
                    { id: "pay-mana", mana: { X: 3, B: 1 } },
                ],
            },
        });
    });

    it("Deadly Precision: pay {4} or sacrifice keeps the printed leg order", () => {
        const oracleText =
            "As an additional cost to cast this spell, pay {4} or sacrifice an artifact or creature.\nDestroy target creature.";
        expect(
            compiled({
                name: "Deadly Precision",
                manaCost: "{B}",
                typeLine: "Sorcery",
                oracleText,
                power: undefined,
                toughness: undefined,
            })
        ).toEqual(
            sortKeys({
                name: "Deadly Precision",
                types: ["Sorcery"],
                manaCost: { B: 1 },
                oracleText,
                effects: [{ op: "destroy", target: { target: 0 } }],
                targetRequirement: { type: "Creature", count: 1 },
                additionalCosts: {
                    oneOf: [
                        { id: "pay-mana", label: "Pay {4}", mana: { X: 4 } },
                        {
                            id: "sacrifice",
                            label: "Sacrifice an artifact or creature",
                            sacrificeFilter: {
                                types: ["Artifact", "Creature"],
                            },
                        },
                    ],
                },
            })
        );
    });
});

describe("<cost> or pay {…} — refused neighbours (fail-closed)", () => {
    it.each([
        "pay {4} or discard a card",
        "pay {4} or pay {2}",
        "reveal a Goblin card from your hand or pay {3}",
        "pay 5 life or pay {2}",
        "discard a creature card or pay {2}",
        "discard a card or pay 3 life",
    ])("refuses %s", (cost) => {
        const outcome = compileCard(
            oracleCard({
                manaCost: "{B}",
                typeLine: "Instant",
                oracleText: `As an additional cost to cast this spell, ${cost}.\nDestroy target creature.`,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});
