// Two printed wordings of a delayed removal or return at the next end step
// (CR 603.7a), read by the same sentences as "Sacrifice it …" and "Return it
// to its owner's hand …":
//
//  1. GOLDEN — the whole Compiled Definition:
//     - Cauldron Dance (its GOLDEN_FIXTURES row): "Return it to your hand …" after a targeted return
//       (CR 400.3 — a card goes to its owner's hand), and "Its controller
//       sacrifices it …" after the optional hand drop (CR 701.21a — the
//       permanent's controller sacrifices it).
//     - Celestial Sword: "Its controller sacrifices it …" naming the ONE
//       announced target of the pump before it (CR 608.2h).
//  2. REFUSALS — the neighbours stay unparsed: "your hand" on the cleanup
//     step or on "that card", "Its controller sacrifices it" behind two
//     announced targets, and "Its controller exiles it".

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import type { CompiledDefinition, OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

function fixture(oracleId: string) {
    const found = GOLDEN_FIXTURES.find((f) => f.card.oracleId === oracleId);
    if (found === undefined) throw new Error(`no fixture ${oracleId}`);
    return found;
}

function expectGolden(card: OracleCard, expected: CompiledDefinition) {
    const outcome = compileCard(card);
    expect(outcome.state).toBe("ready");
    if (outcome.state === "unparsed") return;
    expect(sortKeys(outcome.definition)).toEqual(sortKeys(expected));
}

function instant(oracleText: string) {
    return oracleCard({
        name: "Probe",
        manaCost: "{2}{B}",
        typeLine: "Instant",
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

const CAULDRON_DANCE_TEXT =
    "Cast this spell only during combat.\nReturn target creature card from your graveyard to the battlefield. That creature gains haste. Return it to your hand at the beginning of the next end step.\nYou may put a creature card from your hand onto the battlefield. That creature gains haste. Its controller sacrifices it at the beginning of the next end step.";

const CELESTIAL_SWORD_TEXT =
    "{3}, {T}: Target creature you control gets +3/+3 until end of turn. Its controller sacrifices it at the beginning of the next end step.";

describe("delayed next-end-step wordings — golden (CR 603.7a)", () => {
    it('Cauldron Dance: "Return it to your hand" and "Its controller sacrifices it" (CR 400.3, CR 701.21a)', () => {
        // The GOLDEN_FIXTURES row clears the form's smoke skip (the
        // sacrifice reads a choice binding); its expected is the golden.
        const { card, expected } = fixture(
            "e9784eb4-96f2-409e-a7b5-eb6478644943"
        );
        expect(card.oracleText).toBe(CAULDRON_DANCE_TEXT);
        expectGolden(card, expected);
    });

    it('Celestial Sword: "it" names the one announced target the pump read (CR 608.2h)', () => {
        expectGolden(
            oracleCard({
                oracleId: "8f64c3d4-8ed6-43be-9583-33de4b7761fa",
                name: "Celestial Sword",
                manaCost: "{6}",
                typeLine: "Artifact",
                oracleText: CELESTIAL_SWORD_TEXT,
                power: undefined,
                toughness: undefined,
            }),
            {
                name: "Celestial Sword",
                types: ["Artifact"],
                manaCost: { X: 6 },
                oracleText: CELESTIAL_SWORD_TEXT,
                activatedAbilities: [
                    {
                        id: "celestial-sword-ability",
                        oracleText: CELESTIAL_SWORD_TEXT,
                        cost: { mana: { X: 3 }, tap: true },
                        useStack: true,
                        effects: [
                            {
                                op: "pump",
                                target: { target: 0 },
                                power: 3,
                                toughness: 3,
                                duration: { phase: "end-of-turn" },
                            },
                            {
                                op: "delayedTrigger",
                                timing: "next-end-step",
                                oracleText:
                                    "Its controller sacrifices it at the beginning of the next end step.",
                                capture: { $captured: { target: 0 } },
                                effects: [
                                    {
                                        op: "sacrifice",
                                        target: { ref: "$captured" },
                                    },
                                ],
                            },
                        ],
                        targetRequirement: {
                            type: "Creature",
                            count: 1,
                            controller: "you",
                        },
                    },
                ],
            }
        );
    });
});

describe("delayed next-end-step wordings — refused neighbours (fail-closed)", () => {
    it('"your hand" is read on the end step only', () => {
        expect(
            compileCard(
                instant(
                    "Return target creature card from your graveyard to the battlefield. Return it to your hand at the beginning of the next cleanup step."
                )
            ).state
        ).toBe("unparsed");
    });

    it('"your hand" is read after "it" only, never "that card"', () => {
        expect(
            compileCard(
                instant(
                    "Return target creature card from your graveyard to the battlefield. Return that card to your hand at the beginning of the next end step."
                )
            ).state
        ).toBe("unparsed");
    });

    it('"Return it to your hand" naming a target that never moved is not read', () => {
        expect(
            compileCard(
                instant(
                    "Target creature you control gets +3/+3 until end of turn. Return it to your hand at the beginning of the next end step."
                )
            ).state
        ).toBe("unparsed");
    });

    // Each first sentence compiles alone ("Tap two target creatures." and
    // the two pumps are `ready`): only the delayed sentence's lowering
    // refuses the card.
    it('"Its controller sacrifices it" behind one announcement of two targets names no one object', () => {
        expect(
            compileCard(
                instant(
                    "Tap two target creatures. Its controller sacrifices it at the beginning of the next end step."
                )
            ).state
        ).toBe("unparsed");
    });

    it('"Its controller sacrifices it" behind two announced targets names no one object', () => {
        expect(
            compileCard(
                instant(
                    "Target creature gets +2/+2 until end of turn. Target creature gets -2/-2 until end of turn. Its controller sacrifices it at the beginning of the next end step."
                )
            ).state
        ).toBe("unparsed");
    });

    it('"Its controller exiles it" has no fixture', () => {
        expect(
            compileCard(
                instant(
                    "You may put a creature card from your hand onto the battlefield. Its controller exiles it at the beginning of the next end step."
                )
            ).state
        ).toBe("unparsed");
    });
});
