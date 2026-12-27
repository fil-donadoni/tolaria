// The "remove a counter from <permanent>" Verb Frame, no kind printed
// (CR 122.1), and "that player controls" behind a combat-damage head.
//
//  1. GOLDENS — the source (Leatherhead, Swamp Stalker's `GOLDEN_FIXTURES`
//     row), an announced target (Medicine Runner, here).
//  2. "that player controls" behind "deals combat damage to a player"
//     (Trygon Predator).
//  3. REFUSALS — neighbours the rules do not read stay `unparsed`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const LEATHERHEAD_TEXT =
    "Trample\nLeatherhead enters with a hexproof counter on her.\nWhenever Leatherhead deals combat damage to a player, you may remove a counter from her. When you do, destroy target artifact or enchantment that player controls.";

const PREDATOR_TRIGGER =
    "Whenever this creature deals combat damage to a player, you may destroy target artifact or enchantment that player controls.";

const WALKER_TEXT =
    "This creature enters with two -1/-1 counters on it.\nAt the beginning of your end step, you may remove a counter from this creature. When you do, return target creature card with power 2 or less from your graveyard to the battlefield.";

const RUNNER_TEXT =
    "When this creature enters, you may remove a counter from target permanent.";

describe("remove-any-counter frame — goldens (CR 122.1)", () => {
    // The whole definition is her `GOLDEN_FIXTURES` row, which clears the
    // `$source` form's quarantine; here, that she and a second card printing
    // the form reach `ready` with the gate on the count removed (CR 118.12).
    it.each([
        ["Leatherhead, Swamp Stalker", LEATHERHEAD_TEXT],
        ["Slumbering Walker", WALKER_TEXT],
    ])(
        "%s: from the source, `ready`, gated on the count removed",
        (name, text) => {
            const outcome = compileCard(
                oracleCard({
                    name,
                    typeLine: "Legendary Creature — Giant",
                    oracleText: text,
                    power: "5",
                    toughness: "4",
                })
            );
            expect(outcome.state).toBe("ready");
            if (outcome.state === "unparsed") return;
            const script = JSON.stringify(
                outcome.definition.triggerDescriptors
            );
            const removal =
                /"op":"removeAnyCounter","target":{"ref":"\$source"},"bindCount":"(\$removed\d+)"/.exec(
                    script
                );
            expect(removal).not.toBeNull();
            expect(script).toContain(
                `"predicate":{"left":{"ref":"${removal![1]}"},"op":"ge","right":1},"then":[{"op":"reflexiveTrigger"`
            );
        }
    );

    it("Medicine Runner: from an announced target permanent", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Medicine Runner",
                manaCost: "{1}{G/W}",
                typeLine: "Creature — Elf Cleric",
                oracleText: RUNNER_TEXT,
                power: "2",
                toughness: "1",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Medicine Runner",
                types: ["Creature"],
                subtypes: ["Elf", "Cleric"],
                manaCost: { X: 1, hybrid: [["G", "W"]] },
                power: 2,
                toughness: 1,
                oracleText: RUNNER_TEXT,
                triggerDescriptors: [
                    {
                        id: "medicine-runner-trigger",
                        oracleText: RUNNER_TEXT,
                        head: { kind: "entered", scope: "self" },
                        targetRequirement: {
                            type: [
                                "Artifact",
                                "Battle",
                                "Creature",
                                "Enchantment",
                                "Land",
                                "Planeswalker",
                            ],
                            count: 1,
                        },
                        effects: [
                            {
                                op: "mayPay",
                                player: "controller",
                                prompt: "Remove a counter from target permanent?",
                                bind: "$may1",
                            },
                            {
                                op: "if",
                                predicate: { binding: "$may1" },
                                then: [
                                    {
                                        op: "removeAnyCounter",
                                        target: { target: 0 },
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe('"that player controls" behind a combat-damage head (CR 506.2 / 102.2)', () => {
    it("Trygon Predator: the target is the damaged player's", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Trygon Predator",
                manaCost: "{1}{G}{U}",
                typeLine: "Creature — Beast",
                oracleText: `Flying\n${PREDATOR_TRIGGER}`,
                power: "2",
                toughness: "3",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(
            outcome.definition.triggerDescriptors?.[0]?.targetRequirement
        ).toEqual({
            type: ["Artifact", "Enchantment"],
            count: 1,
            controller: "opponent",
        });
    });
});

describe("refused neighbours", () => {
    const creatureLine = (oracleText: string) =>
        compileCard(oracleCard({ oracleText, typeLine: "Creature — Hydra" }));

    it.each([
        [
            "a permanent the controller chooses, untargeted (Hungry Hungry Heifer)",
            "When this creature enters, you may remove a counter from a permanent you control. If you do, draw a card.",
        ],
        [
            "several counters of any kind",
            "When this creature enters, remove two counters from target permanent.",
        ],
        [
            "every permanent of a set",
            "When this creature enters, remove a counter from each creature you control.",
        ],
        [
            '"that opponent controls" behind "to a player": the head names no opponent',
            "Whenever this creature deals combat damage to a player, destroy target artifact that opponent controls.",
        ],
        [
            '"that player controls" behind a head naming no player',
            "When this creature enters, destroy target artifact that player controls.",
        ],
    ])("%s", (_name, line) => {
        expect(creatureLine(line).state).toBe("unparsed");
    });
});
