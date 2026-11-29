// "That creature gains haste" after an effect put the creature onto the
// battlefield, and the delayed removal that follows it (issue #11116).
//
//  1. GOLDEN — the whole Compiled Definition:
//     - Goryo's Vengeance: CR 611.2a — a grant printing no duration is
//       indefinite; CR 400.7j — the creature a TARGETED return put there is
//       what the delayed "Exile it" names (CR 603.7a).
//     - Through the Breach: the optional hand drop's pick is what "That
//       creature" and "Sacrifice that creature …" name.
//     - Planebound Accomplice: the same drop at an activated ability, "it"
//       naming a planeswalker (no creature needed for "it").
//  2. REFUSALS — the neighbours stay unparsed: a durationless grant on any
//     subject but "that creature", "Exile that creature …" (no fixture), a
//     delayed "that creature" naming a non-creature or an announced target
//     that never moved, and a grant after a gated return.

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

const PLANEBOUND_ACCOMPLICE_TEXT =
    "{R}: You may put a planeswalker card from your hand onto the battlefield. Sacrifice it at the beginning of the next end step.";

describe("that creature gains haste — golden (CR 611.2a, CR 603.7a)", () => {
    it("Goryo's Vengeance: indefinite haste, then the delayed exile of the returned creature (CR 400.7j)", () => {
        const { card, expected } = fixture(
            "3ea3c681-f0ad-45a2-bc25-2813efd8d560"
        );
        expectGolden(card, expected);
    });

    it("Through the Breach: the hand drop's pick gains haste and is sacrificed", () => {
        const { card, expected } = fixture(
            "c207aaee-0b67-4520-ad02-2c289228be2a"
        );
        expectGolden(card, expected);
    });

    it('Planebound Accomplice: "it" names the planeswalker the activated drop put there', () => {
        expectGolden(
            oracleCard({
                oracleId: "01076e04-3106-4968-8ef4-b26fc3786699",
                name: "Planebound Accomplice",
                manaCost: "{2}{R}",
                typeLine: "Creature — Human Wizard",
                oracleText: PLANEBOUND_ACCOMPLICE_TEXT,
                power: "1",
                toughness: "3",
            }),
            {
                name: "Planebound Accomplice",
                types: ["Creature"],
                subtypes: ["Human", "Wizard"],
                manaCost: { X: 2, R: 1 },
                power: 1,
                toughness: 3,
                oracleText: PLANEBOUND_ACCOMPLICE_TEXT,
                activatedAbilities: [
                    {
                        id: "planebound-accomplice-ability",
                        oracleText: PLANEBOUND_ACCOMPLICE_TEXT,
                        cost: { mana: { R: 1 } },
                        useStack: true,
                        effects: [
                            {
                                op: "choice",
                                kind: "choose-hand-card",
                                player: "controller",
                                zone: "hand",
                                filter: { type: "Planeswalker" },
                                count: { min: 0, max: 1 },
                                prompt: "You may put a planeswalker card from your hand onto the battlefield.",
                                bind: "$picked",
                            },
                            {
                                op: "moveZone",
                                cards: { ref: "$picked" },
                                player: "controller",
                                from: "hand",
                                to: "battlefield",
                                bind: "$that1",
                            },
                            {
                                op: "delayedTrigger",
                                timing: "next-end-step",
                                oracleText:
                                    "Sacrifice it at the beginning of the next end step.",
                                capture: { $captured: { ref: "$that1" } },
                                effects: [
                                    {
                                        op: "sacrifice",
                                        target: { ref: "$captured" },
                                    },
                                ],
                            },
                        ],
                    },
                ],
            }
        );
    });
});

describe("that creature gains haste — refused neighbours (fail-closed)", () => {
    it("a durationless grant on an announced target is not read", () => {
        expect(compileCard(instant("Target creature gains haste.")).state).toBe(
            "unparsed"
        );
    });

    it('"Exile that creature …" has no fixture', () => {
        expect(
            compileCard(
                instant(
                    "You may put a creature card from your hand onto the battlefield. That creature gains haste. Exile that creature at the beginning of the next end step."
                )
            ).state
        ).toBe("unparsed");
    });

    it('a delayed "that creature" names no non-creature the drop put there', () => {
        expect(
            compileCard(
                instant(
                    "You may put an artifact card from your hand onto the battlefield. Sacrifice that creature at the beginning of the next end step."
                )
            ).state
        ).toBe("unparsed");
    });

    it('a delayed "that creature" naming a target that never moved is not read (Lowland Oaf)', () => {
        expect(
            compileCard(
                oracleCard({
                    name: "Lowland Oaf",
                    manaCost: "{3}{R}",
                    typeLine: "Creature — Giant Warrior",
                    oracleText:
                        "{T}: Target Goblin creature you control gets +1/+0 and gains flying until end of turn. Sacrifice that creature at the beginning of the next end step.",
                    power: "3",
                    toughness: "3",
                })
            ).state
        ).toBe("unparsed");
    });

    it("a grant after an optional (gated) return is not read", () => {
        expect(
            compileCard(
                instant(
                    "You may return target creature card from your graveyard to the battlefield. That creature gains haste."
                )
            ).state
        ).toBe("unparsed");
    });
});
