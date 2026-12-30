// A bare second-person draw as a trigger body — "you draw a card", "you draw
// two cards", "you draw that many cards" (issue #15308).
//
// CR 109.5 — the explicit "you" names the ability's controller, the same
// drawer the imperative "Draw a card" leaves implicit. The grammar reads both
// spellings as one draw clause (CR 121.1).
//
//  1. GOLDENS — one real corpus card per accepted form, compiled whole and
//     compared with `sortKeys` equality. Robe of the Archmagi's restricted
//     Equip line is another gap, so its golden keeps the trigger and the plain
//     Equip line.
//  2. REFUSALS — neighbours the rule must NOT read: a count the noun does not
//     agree with, an "additional" draw away from the draw step, and "that
//     many" behind a head that carries no amount.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function definitionOf(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const INSIGHT_LINE =
    "Whenever an opponent casts a green spell, you draw a card.";
const BEQUEATHAL_LINE = "When enchanted creature dies, you draw two cards.";
const ROBE_LINE =
    "Whenever equipped creature deals combat damage to a player, you draw that many cards.";

describe("you draw N cards — goldens (CR 121.1)", () => {
    it("you draw a card — Insight", () => {
        const card = oracleCard({
            oracleId: "c77afbeb-cc9b-4770-9a48-e7460562895f",
            name: "Insight",
            manaCost: "{2}{U}",
            typeLine: "Enchantment",
            oracleText: INSIGHT_LINE,
        });
        expect(sortKeys(definitionOf(card))).toEqual(
            sortKeys({
                name: "Insight",
                types: ["Enchantment"],
                manaCost: { X: 2, U: 1 },
                oracleText: INSIGHT_LINE,
                triggerDescriptors: [
                    {
                        id: "insight-trigger",
                        oracleText: INSIGHT_LINE,
                        head: {
                            kind: "spell-cast",
                            scope: "opponent",
                            filter: { colors: ["G"] },
                        },
                        effects: [
                            { op: "draw", player: "controller", count: 1 },
                        ],
                    },
                ],
            })
        );
    });

    it("you draw two cards — Bequeathal", () => {
        const oracleText = `Enchant creature\n${BEQUEATHAL_LINE}`;
        const card = oracleCard({
            oracleId: "2a9054ce-7276-4030-901a-cf6aa18f2b62",
            name: "Bequeathal",
            manaCost: "{G}",
            typeLine: "Enchantment — Aura",
            oracleText,
        });
        expect(sortKeys(definitionOf(card))).toEqual(
            sortKeys({
                name: "Bequeathal",
                types: ["Enchantment"],
                subtypes: ["Aura"],
                manaCost: { G: 1 },
                oracleText,
                targetRequirement: { type: "Creature", count: 1 },
                triggerDescriptors: [
                    {
                        id: "bequeathal-trigger",
                        oracleText: BEQUEATHAL_LINE,
                        head: { kind: "died", scope: "host" },
                        effects: [
                            { op: "draw", player: "controller", count: 2 },
                        ],
                    },
                ],
            })
        );
    });

    it("you draw that many cards — Robe of the Archmagi", () => {
        const oracleText = `${ROBE_LINE}\nEquip {4}`;
        const card = oracleCard({
            oracleId: "570de99a-7c65-4052-bc4b-cfb8caef40b3",
            name: "Robe of the Archmagi",
            manaCost: "{2}{U}",
            typeLine: "Artifact — Equipment",
            oracleText,
        });
        expect(sortKeys(definitionOf(card))).toEqual(
            sortKeys({
                name: "Robe of the Archmagi",
                types: ["Artifact"],
                subtypes: ["Equipment"],
                manaCost: { X: 2, U: 1 },
                oracleText,
                activatedAbilities: [
                    {
                        id: "robe-of-the-archmagi-equip",
                        oracleText: "Equip {4}",
                        cost: { mana: { generic: 4 } },
                        sorcerySpeedOnly: true,
                        targetRequirement: {
                            type: "Creature",
                            count: 1,
                            controller: "you",
                        },
                        useStack: true,
                        effects: [{ op: "attach", target: { target: 0 } }],
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "robe-of-the-archmagi-trigger",
                        oracleText: ROBE_LINE,
                        head: {
                            kind: "damage-dealt",
                            source: "host",
                            recipient: "player",
                            combat: true,
                        },
                        effects: [
                            {
                                op: "draw",
                                player: "controller",
                                count: { ref: "$event.amount" },
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("you draw N cards — inside a granted ability (CR 121.1)", () => {
    // Quicksilver Dagger's hand-written twin is a closure, so the gold harness
    // cannot compare it (`data/gold-incomparable.json`): this golden proves
    // the compiled definition instead.
    it("you draw a card — Quicksilver Dagger", () => {
        const granted =
            "{T}: This creature deals 1 damage to target player or planeswalker. You draw a card.";
        const oracleText = `Enchant creature\nEnchanted creature has "${granted}"`;
        const card = oracleCard({
            oracleId: "5c77bf76-bb0f-4e44-babe-0e7b7b555e1f",
            name: "Quicksilver Dagger",
            manaCost: "{1}{U}{R}",
            typeLine: "Enchantment — Aura",
            oracleText,
        });
        expect(sortKeys(definitionOf(card))).toEqual(
            sortKeys({
                name: "Quicksilver Dagger",
                types: ["Enchantment"],
                subtypes: ["Aura"],
                manaCost: { X: 1, U: 1, R: 1 },
                oracleText,
                targetRequirement: { type: "Creature", count: 1 },
                compiledStaticEffects: [
                    {
                        kind: "activated-grant",
                        appliesTo: "host",
                        abilityId: "quicksilver-dagger-granted",
                    },
                ],
                grantTemplates: [
                    {
                        id: "quicksilver-dagger-granted",
                        oracleText: granted,
                        cost: { tap: true },
                        useStack: true,
                        targetRequirement: {
                            type: ["player", "Planeswalker"],
                            count: 1,
                        },
                        effects: [
                            { op: "dealDamage", amount: 1, to: { target: 0 } },
                            { op: "draw", player: "controller", count: 1 },
                        ],
                    },
                ],
            })
        );
    });
});

describe("you draw N cards — refused neighbours (ADR 0105 § 2)", () => {
    it.each([
        // The count and the noun disagree.
        ["a plural noun on one card", "you draw a cards"],
        ["a singular noun on two cards", "you draw two card"],
        // "Additional" names the draw step's draw: a cast head is not one.
        [
            "an additional draw away from the draw step",
            "you draw an additional card",
        ],
        // "That many" needs a head carrying an amount; a cast carries none.
        ["that many behind a head with no amount", "you draw that many cards"],
    ])("%s: %s", (_form, body) => {
        const outcome = compileCard(
            oracleCard({
                name: "Insight",
                manaCost: "{2}{U}",
                typeLine: "Enchantment",
                oracleText: `Whenever an opponent casts a green spell, ${body}.`,
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});
