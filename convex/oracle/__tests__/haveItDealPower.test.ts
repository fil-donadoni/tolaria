// "you may have it deal damage equal to its power to target creature. If you
// do, it assigns no combat damage this turn" (issue #13028).
//
// CR 608.2h + CR 120.1 — "have it deal" is the optional spelling of "it
// deals": the dealer is the creature the trigger head names, and "its power"
// is that creature's power as the ability resolves (last known if it left).
// CR 118.12 — "If you do" checks whether the player chose to have it deal the
// damage, regardless of what the damage event did: the gate is the answer.
// CR 510.1c — "it assigns no combat damage this turn" marks the same creature.
//
// The head decides who "it" is:
//   - "this creature attacks and isn't blocked" — the source itself
//     (Dwarven Vigilantes), dealing from the ability's own source;
//   - "a creature you control attacks and isn't blocked" — the one attacker
//     the firing names, `$event.combatant` (Gaze of Pain), the dealer named
//     on the Op and its power read off the event's live creature.
//
//  1. GOLDENS — both forms, the whole trigger compiled.
//  2. REFUSALS — the neighbours this rule must not read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const GAZE_LINE =
    "Until end of turn, whenever a creature you control attacks and isn't blocked, you may choose to have it deal damage equal to its power to a target creature. If you do, it assigns no combat damage this turn.";

const GAZE_OF_PAIN = oracleCard({
    oracleId: "b3a479d4-3e36-496b-abf8-b83231628d76",
    name: "Gaze of Pain",
    manaCost: "{1}{B}",
    typeLine: "Sorcery",
    oracleText: GAZE_LINE,
    power: undefined,
    toughness: undefined,
});

const VIGILANTES_LINE =
    "Whenever this creature attacks and isn't blocked, you may have it deal damage equal to its power to target creature. If you do, this creature assigns no combat damage this turn.";

const DWARVEN_VIGILANTES = oracleCard({
    oracleId: "b49baf80-237c-41ee-8a22-2b6a68a313e7",
    name: "Dwarven Vigilantes",
    manaCost: "{2}{R}",
    typeLine: "Creature — Dwarf",
    oracleText: VIGILANTES_LINE,
    power: "2",
    toughness: "2",
});

describe("have it deal damage equal to its power — goldens (CR 608.2h, 118.12, 510.1c)", () => {
    it("Gaze of Pain: the unblocked attacker the firing names deals its power, then assigns none", () => {
        const outcome = compileCard(GAZE_OF_PAIN);
        expect(outcome.state).not.toBe("unparsed");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Gaze of Pain",
                types: ["Sorcery"],
                manaCost: { X: 1, B: 1 },
                oracleText: GAZE_LINE,
                triggerDescriptors: [
                    {
                        id: "gaze-of-pain-trigger",
                        oracleText: GAZE_LINE,
                        head: { kind: "attacks-unblocked", scope: "yours" },
                        zone: "graveyard",
                        untilEndOfTurn: true,
                        targetRequirement: { type: "Creature", count: 1 },
                        effects: [
                            {
                                op: "mayPay",
                                player: "controller",
                                prompt: "Choose to have it deal damage equal to its power to a target creature?",
                                bind: "$may1",
                            },
                            {
                                op: "if",
                                predicate: { binding: "$may1" },
                                then: [
                                    {
                                        op: "dealDamage",
                                        amount: {
                                            ref: "$event.combatantPower",
                                        },
                                        to: { target: 0 },
                                        source: { ref: "$event.combatant" },
                                    },
                                    {
                                        op: "markAssignsNoCombatDamage",
                                        target: { ref: "$event.combatant" },
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Dwarven Vigilantes: the source deals its own power, then assigns none", () => {
        const outcome = compileCard(DWARVEN_VIGILANTES);
        expect(outcome.state).not.toBe("unparsed");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition.triggerDescriptors)).toEqual(
            sortKeys([
                {
                    id: "dwarven-vigilantes-trigger",
                    oracleText: VIGILANTES_LINE,
                    head: { kind: "attacks-unblocked" },
                    targetRequirement: { type: "Creature", count: 1 },
                    effects: [
                        {
                            op: "mayPay",
                            player: "controller",
                            prompt: "Have it deal damage equal to its power to target creature?",
                            bind: "$may1",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$may1" },
                            then: [
                                {
                                    op: "dealDamage",
                                    amount: { ref: "$source.power" },
                                    to: { target: 0 },
                                },
                                {
                                    op: "markAssignsNoCombatDamage",
                                    target: { ref: "$source" },
                                },
                            ],
                        },
                    ],
                },
            ])
        );
    });
});

/**
 * CR 608.2h + CR 208.1 — the same reading without the option: "it deals
 * damage equal to its power" behind the source's own head is the source's
 * power as the ability resolves, its last known power once it has died
 * (`$source.power` is seeded from last-known information).
 */
describe("it deals damage equal to its power — goldens (CR 608.2h, 208.1)", () => {
    const ownPowerTrigger = (
        card: Parameters<typeof oracleCard>[0],
        id: string
    ) => {
        const outcome = compileCard(oracleCard(card));
        expect(outcome.state).not.toBe("unparsed");
        if (outcome.state === "unparsed") return undefined;
        return sortKeys(
            outcome.definition.triggerDescriptors?.find((t) => t.id === id)
        );
    };

    it("Goblin Fireleaper: when it dies, it deals its last known power", () => {
        const line =
            "When this creature dies, it deals damage equal to its power to target creature an opponent controls.";
        expect(
            ownPowerTrigger(
                {
                    oracleId: "c5fa1631-8685-49e1-baad-86ef72a9499c",
                    name: "Goblin Fireleaper",
                    manaCost: "{1}{R}",
                    typeLine: "Creature — Goblin Warrior",
                    oracleText: `{1}{R}: This creature gets +1/+0 until end of turn.\n${line}`,
                    power: "1",
                    toughness: "1",
                },
                "goblin-fireleaper-trigger"
            )
        ).toEqual(
            sortKeys({
                id: "goblin-fireleaper-trigger",
                oracleText: line,
                head: { kind: "died", scope: "self" },
                targetRequirement: {
                    type: "Creature",
                    count: 1,
                    controller: "opponent",
                },
                effects: [
                    {
                        op: "dealDamage",
                        amount: { ref: "$source.power" },
                        to: { target: 0 },
                    },
                ],
            })
        );
    });

    it("Murderous Redcap: when it enters, it deals its power", () => {
        const line =
            "When this creature enters, it deals damage equal to its power to any target.";
        expect(
            ownPowerTrigger(
                {
                    oracleId: "a498bc70-36e7-4454-bc44-906893df38b8",
                    name: "Murderous Redcap",
                    manaCost: "{2}{B/R}{B/R}",
                    typeLine: "Creature — Goblin Assassin",
                    oracleText: `${line}\nPersist (When this creature dies, if it had no -1/-1 counters on it, return it to the battlefield under its owner's control with a -1/-1 counter on it.)`,
                    power: "2",
                    toughness: "2",
                },
                "murderous-redcap-trigger"
            )
        ).toEqual(
            sortKeys({
                id: "murderous-redcap-trigger",
                oracleText: line,
                head: { kind: "entered", scope: "self" },
                targetRequirement: { type: "any", count: 1 },
                effects: [
                    {
                        op: "dealDamage",
                        amount: { ref: "$source.power" },
                        to: { target: 0 },
                    },
                ],
            })
        );
    });
});

describe("have it deal damage equal to its power — refusals", () => {
    const vigilantes = (oracleText: string) =>
        compileCard(oracleCard({ ...DWARVEN_VIGILANTES, oracleText })).state;

    it("'have it' with another verb is not read", () => {
        expect(
            vigilantes(
                "Whenever this creature attacks and isn't blocked, you may have it fight target creature. If you do, this creature assigns no combat damage this turn."
            )
        ).toBe("unparsed");
    });

    it("'it' behind a head naming no one creature is not read (CR 603.2c)", () => {
        expect(
            compileCard(
                oracleCard({
                    ...DWARVEN_VIGILANTES,
                    oracleText:
                        "Whenever one or more creatures you control attack, you may have it deal damage equal to its power to target creature. If you do, it assigns no combat damage this turn.",
                })
            ).state
        ).toBe("unparsed");
    });

    it("'its toughness' has no fixture at this site", () => {
        expect(
            vigilantes(
                "Whenever this creature attacks and isn't blocked, you may have it deal damage equal to its toughness to target creature. If you do, this creature assigns no combat damage this turn."
            )
        ).toBe("unparsed");
    });
});
