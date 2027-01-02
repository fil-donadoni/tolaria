// "Excess damage is dealt to that creature's controller instead." — the rider
// of a damage sentence (CR 120.4a), with and without the condition "If the
// creature you control has trample,". It folds onto the `dealDamage` before it
// as `excessToController`; the condition is an `if` on the live dealer.
//
//  1. GOLDENS — real corpus cards compiled whole.
//  2. REFUSALS — the neighbours the rule must not read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const RIDER = "Excess damage is dealt to that creature's controller instead.";
const TRAMPLE_RIDER =
    "If the creature you control has trample, excess damage is dealt to that creature's controller instead.";
const BITE =
    "Target creature you control deals damage equal to its power to target creature you don't control.";

function spell(name: string, manaCost: string, typeLine: string, text: string) {
    return compileCard(
        oracleCard({
            name,
            manaCost,
            typeLine,
            oracleText: text,
            power: undefined,
            toughness: undefined,
        })
    );
}

function read(outcome: ReturnType<typeof compileCard>) {
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    const def = outcome.definition as unknown as Record<string, unknown>;
    return sortKeys({
        effects: def.effects,
        targetRequirement: def.targetRequirement,
        additionalTargetRequirements: def.additionalTargetRequirements,
    });
}

describe("excess damage to the creature's controller (CR 120.4a)", () => {
    it("golden — Ram Through: only if the dealer has trample", () => {
        const bite = {
            op: "dealDamage",
            amount: { ref: "$target0.power" },
            to: { target: 1 },
            source: { target: 0 },
        };
        expect(
            read(
                spell(
                    "Ram Through",
                    "{1}{G}",
                    "Instant",
                    `${BITE} ${TRAMPLE_RIDER}`
                )
            )
        ).toEqual(
            sortKeys({
                effects: [
                    {
                        op: "if",
                        predicate: {
                            objectMatchesFilter: { target: 0 },
                            filter: { hasAbility: "trample" },
                        },
                        then: [{ ...bite, excessToController: true }],
                        else: [bite],
                    },
                ],
                targetRequirement: {
                    type: "Creature",
                    count: 1,
                    controller: "you",
                },
                additionalTargetRequirements: [
                    { type: "Creature", count: 1, controller: "opponent" },
                ],
            })
        );
    });

    it.each([
        ["Pigment Storm", "{3}{R}{R}", "Sorcery", 5],
        ["Flame Spill", "{2}{R}", "Instant", 4],
    ])("golden — %s: a printed amount", (name, cost, typeLine, amount) => {
        expect(
            read(
                spell(
                    name,
                    cost,
                    typeLine,
                    `${name} deals ${amount} damage to target creature. ${RIDER}`
                )
            )
        ).toEqual(
            sortKeys({
                effects: [
                    {
                        op: "dealDamage",
                        amount,
                        to: { target: 0 },
                        excessToController: true,
                    },
                ],
                targetRequirement: { type: "Creature", count: 1 },
                additionalTargetRequirements: undefined,
            })
        );
    });

    it("golden — Gandalf's Sanction: a counted amount", () => {
        const compiled = read(
            spell(
                "Gandalf's Sanction",
                "{1}{U}{R}",
                "Sorcery",
                `Gandalf's Sanction deals X damage to target creature, where X is the number of instant and sorcery cards in your graveyard. ${RIDER}`
            )
        ) as { effects: Record<string, unknown>[] };
        expect(compiled.effects).toHaveLength(1);
        expect(compiled.effects[0]).toMatchObject({
            op: "dealDamage",
            amount: { count: { zone: "graveyard" } },
            to: { target: 0 },
            excessToController: true,
        });
    });

    it("golden — Ravenous Tyrannosaurus' attack trigger: its own power", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Ravenous Tyrannosaurus",
                manaCost: "{4}{R}{G}",
                typeLine: "Creature — Dinosaur",
                oracleText: `Whenever this creature attacks, it deals damage equal to its power to up to one other target creature. ${RIDER}`,
                power: "6",
                toughness: "6",
            })
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        const text = JSON.stringify(outcome.definition);
        expect(text).toContain('"excessToController":true');
        expect(text).toContain('"$source.power"');
    });

    it.each([
        ["a rider with no damage sentence before it", RIDER],
        [
            "a rider behind damage to any target",
            `Test Card deals 4 damage to any target. ${RIDER}`,
        ],
        [
            "a rider behind damage to a creature or planeswalker",
            `Test Card deals 4 damage to target creature or planeswalker. ${RIDER}`,
        ],
        [
            "a rider behind an intervening effect",
            `Test Card deals 4 damage to target creature. You gain 1 life. ${RIDER}`,
        ],
        [
            "a duplicated rider",
            `Test Card deals 4 damage to target creature. ${RIDER} ${RIDER}`,
        ],
        [
            "another recipient",
            "Test Card deals 4 damage to target creature. Excess damage is dealt to you instead.",
        ],
        [
            "the trample condition with no creature dealer",
            `Test Card deals 4 damage to target creature. ${TRAMPLE_RIDER}`,
        ],
        [
            "another keyword in the condition",
            `${BITE} If the creature you control has flying, excess damage is dealt to that creature's controller instead.`,
        ],
        [
            "a bite without the condition: two creatures named",
            `${BITE} ${RIDER}`,
        ],
    ])("refuses %s", (_form, text) => {
        expect(spell("Test Card", "{1}{G}", "Sorcery", text).state).toBe(
            "unparsed"
        );
    });
});
