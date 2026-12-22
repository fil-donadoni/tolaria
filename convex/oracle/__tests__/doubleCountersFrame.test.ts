// The double-counters Verb Frame (CR 701.10e): "double the number of <kind>
// counters on it" puts on the object as many counters of that kind as it
// already has — the `counters` Op sized by a `counters` value read off the
// same object.
//
//  1. GOLDEN — real Oracle cards compiled whole must produce exactly this
//     Compiled Definition (`sortKeys` equality). The argument class is the
//     anaphor "it", bound by the trigger head: the attacking creature. The
//     smoke generator does not seed the counter count the put is sized by,
//     so Byrke is also the `GOLDEN_FIXTURES` row clearing that form.
//  2. REFUSALS — the neighbours the frame does not read stay `unparsed`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const BYRKE_TEXT =
    "Vigilance\nWhen Byrke enters, put a +1/+1 counter on each of up to two target creatures.\nWhenever a creature you control with a +1/+1 counter on it attacks, double the number of +1/+1 counters on it.";

const SEISMIC_TUTELAGE_TEXT =
    "Enchant creature\nWhen this Aura enters, put a +1/+1 counter on enchanted creature.\nWhenever enchanted creature attacks, double the number of +1/+1 counters on it.";

/** CR 701.10e — the doubling Ops on the attacking creature. */
const DOUBLE_ON_ATTACKER = [
    {
        op: "counters",
        action: "add",
        counter: "+1/+1",
        target: { ref: "$event.combatant" },
        count: {
            counters: { of: { ref: "$event.combatant" }, type: "+1/+1" },
        },
    },
];

describe("double-counters frame — golden (CR 701.10e)", () => {
    it("Byrke, Long Ear of the Law: an attacking creature you control doubles its own +1/+1 counters", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Byrke, Long Ear of the Law",
                manaCost: "{4}{G}{W}",
                typeLine: "Legendary Creature — Rabbit Soldier",
                oracleText: BYRKE_TEXT,
                power: "4",
                toughness: "4",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Byrke, Long Ear of the Law",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Rabbit", "Soldier"],
                manaCost: { X: 4, G: 1, W: 1 },
                power: 4,
                toughness: 4,
                oracleText: BYRKE_TEXT,
                staticAbilities: ["vigilance"],
                triggerDescriptors: [
                    {
                        id: "byrke-long-ear-of-the-law-trigger",
                        oracleText:
                            "When Byrke enters, put a +1/+1 counter on each of up to two target creatures.",
                        head: { kind: "entered", scope: "self" },
                        targetRequirement: {
                            type: "Creature",
                            count: { min: 0, max: 2 },
                        },
                        effects: [
                            {
                                op: "forEach",
                                select: { set: "targets" },
                                effects: [
                                    {
                                        op: "counters",
                                        action: "add",
                                        counter: "+1/+1",
                                        target: { ref: "$each" },
                                        count: 1,
                                    },
                                ],
                            },
                        ],
                    },
                    {
                        id: "byrke-long-ear-of-the-law-trigger-2",
                        oracleText:
                            "Whenever a creature you control with a +1/+1 counter on it attacks, double the number of +1/+1 counters on it.",
                        head: {
                            kind: "attacks",
                            scope: "yours",
                            withCounter: "+1/+1",
                        },
                        effects: DOUBLE_ON_ATTACKER,
                    },
                ],
            })
        );
    });

    it("Seismic Tutelage: the enchanted creature doubles its +1/+1 counters as it attacks", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Seismic Tutelage",
                manaCost: "{3}{G}",
                typeLine: "Enchantment — Aura",
                oracleText: SEISMIC_TUTELAGE_TEXT,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Seismic Tutelage",
                types: ["Enchantment"],
                subtypes: ["Aura"],
                manaCost: { X: 3, G: 1 },
                oracleText: SEISMIC_TUTELAGE_TEXT,
                targetRequirement: { type: "Creature", count: 1 },
                triggerDescriptors: [
                    {
                        id: "seismic-tutelage-trigger",
                        oracleText:
                            "When this Aura enters, put a +1/+1 counter on enchanted creature.",
                        head: { kind: "entered", scope: "self" },
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "+1/+1",
                                target: { ref: "$host" },
                                count: 1,
                            },
                        ],
                    },
                    {
                        id: "seismic-tutelage-trigger-2",
                        oracleText:
                            "Whenever enchanted creature attacks, double the number of +1/+1 counters on it.",
                        head: { kind: "attacks", scope: "host" },
                        effects: DOUBLE_ON_ATTACKER,
                    },
                ],
            })
        );
    });
});

describe("double-counters frame — refusals", () => {
    function creatureLine(oracleText: string) {
        return compileCard(
            oracleCard({ oracleText, typeLine: "Creature — Hydra" })
        );
    }

    it('refuses "each kind of counter" — every kind is not one named kind', () => {
        expect(
            creatureLine(
                "Whenever a modified creature you control attacks, double the number of each kind of counter on it."
            ).state
        ).toBe("unparsed");
    });

    it('refuses a mass subject — only the anaphor "it" is read', () => {
        expect(
            creatureLine(
                "Whenever this creature attacks, double the number of +1/+1 counters on each creature you control."
            ).state
        ).toBe("unparsed");
    });

    it('refuses an announced target — only the anaphor "it" is read', () => {
        expect(
            creatureLine(
                "Whenever this creature attacks, double the number of +1/+1 counters on target creature."
            ).state
        ).toBe("unparsed");
    });
});
