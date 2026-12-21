// "You may pay {cost}. If you do, <effect>" (CR 118.12 + CR 608.2c) and
// "<effect> and this creature assigns no combat damage this turn" (CR 510.1c),
// issue #6205. Behavioural layer over the golden fixture: the forms this rule
// reads, and the neighbours it must keep refusing. The fixed cost is mana pips
// or energy symbols (CR 107.14), and its payoff is "If you do" or the
// reflexive "When you do" (CR 603.12) — one golden per argument class.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function creature(oracleText: string) {
    return oracleCard({
        name: "Test Raider",
        manaCost: "{R}",
        oracleText,
        typeLine: "Creature — Goblin",
    });
}

function effectsOf(oracleText: string) {
    const outcome = compileCard(creature(oracleText));
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome.definition.triggerDescriptors![0]!;
}

describe("fixed mana payment gates its payoff (CR 118.12)", () => {
    it("lowers to a mayPay on the mana cost and an if on its bind", () => {
        const ability = effectsOf(
            "Whenever this creature attacks, you may pay {R}. If you do, draw a card."
        );
        expect(ability.effects).toHaveLength(2);
        const [pay, gate] = ability.effects;
        expect(pay).toMatchObject({ op: "mayPay", cost: { R: 1 } });
        const bind = pay!.op === "mayPay" ? pay!.bind : "";
        expect(gate).toMatchObject({
            op: "if",
            predicate: { binding: bind },
            then: [{ op: "draw" }],
        });
    });

    it("refuses a payment that feeds no 'If you do'", () => {
        const outcome = compileCard(
            creature("Whenever this creature attacks, you may pay {R}.")
        );
        expect(outcome.state).toBe("unparsed");
    });
});

describe("the source's own assignment suppression (CR 510.1c)", () => {
    it("rides after the head effect, on the source", () => {
        const ability = effectsOf(
            "Whenever this creature attacks, destroy target artifact defending player controls and this creature assigns no combat damage this turn."
        );
        expect(ability.effects).toMatchObject([
            { op: "destroy", target: { target: 0 } },
            { op: "markAssignsNoCombatDamage", target: { ref: "$source" } },
        ]);
        expect(ability.targetRequirement).toMatchObject({
            type: "Artifact",
            controller: "opponent",
        });
    });

    it("refuses a subject that is not the source", () => {
        const outcome = compileCard(
            creature(
                "Whenever this creature attacks, destroy target artifact and target creature assigns no combat damage this turn."
            )
        );
        expect(outcome.state).toBe("unparsed");
    });
});

describe('"defending player controls" is read only behind the source\'s own attack (CR 508.5)', () => {
    it.each([
        "Whenever a creature you control attacks, destroy target artifact defending player controls.",
        "When this creature dies, destroy target artifact defending player controls.",
    ])("refuses %s", (text) => {
        expect(compileCard(creature(text)).state).toBe("unparsed");
    });

    it("reads it behind attacks-and-isn't-blocked", () => {
        const ability = effectsOf(
            "Whenever this creature attacks and isn't blocked, destroy target artifact defending player controls."
        );
        expect(ability.targetRequirement).toMatchObject({
            controller: "opponent",
        });
    });
});

describe("the fixed payment keeps refusing neighbouring shapes", () => {
    it.each([
        "Whenever this creature attacks, you may pay {R} to draw a card.",
    ])("refuses %s", (text) => {
        expect(compileCard(creature(text)).state).toBe("unparsed");
    });
});

describe("hybrid pips in a fixed mana payment (CR 107.4e + CR 118.12)", () => {
    it("keeps each {W/B} pip as a hybrid pair on the mayPay cost", () => {
        const ability = effectsOf(
            "Whenever this creature attacks, you may pay {W/B}{W/B}. If you do, draw a card."
        );
        expect(ability.effects[0]).toMatchObject({
            op: "mayPay",
            cost: {
                hybrid: [
                    ["W", "B"],
                    ["W", "B"],
                ],
            },
        });
    });

    it("reads generic beside hybrid (Yasova Dragonclaw's {1}{U/R}{U/R})", () => {
        const ability = effectsOf(
            "At the beginning of combat on your turn, you may pay {1}{U/R}{U/R}. If you do, draw a card."
        );
        expect(ability.effects[0]).toMatchObject({
            op: "mayPay",
            cost: {
                X: 1,
                hybrid: [
                    ["U", "R"],
                    ["U", "R"],
                ],
            },
        });
    });

    it.each([
        ["a monocolour hybrid pip", "{2/W}"],
        ["a Phyrexian pip", "{R/P}"],
        ["a three-way hybrid", "{W/U/B}"],
    ])("keeps refusing %s", (_label, pip) => {
        const outcome = compileCard(
            creature(
                `Whenever this creature attacks, you may pay ${pip}. If you do, draw a card.`
            )
        );
        expect(outcome.state).toBe("unparsed");
    });
});

describe("golden: a fixed energy payment gates its payoff (CR 107.14 + CR 118.12)", () => {
    it('Thriving Skyclaw — {E}{E}{E} is a mayPay energy leg, "If you do" its gate', () => {
        const outcome = compileCard(
            oracleCard({
                name: "Thriving Skyclaw",
                manaCost: "{2}{R}{R}",
                typeLine: "Creature — Cat Dragon",
                oracleText:
                    "Flying\nWhen this creature enters, you get {E}{E}{E} (three energy counters).\nWhenever this creature attacks, you may pay {E}{E}{E}. If you do, put a +1/+1 counter on it.",
                power: "3",
                toughness: "2",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Thriving Skyclaw",
                manaCost: { R: 2, X: 2 },
                oracleText:
                    "Flying\nWhen this creature enters, you get {E}{E}{E} (three energy counters).\nWhenever this creature attacks, you may pay {E}{E}{E}. If you do, put a +1/+1 counter on it.",
                types: ["Creature"],
                subtypes: ["Cat", "Dragon"],
                power: 3,
                toughness: 2,
                staticAbilities: ["flying"],
                triggerDescriptors: [
                    {
                        id: "thriving-skyclaw-trigger",
                        oracleText:
                            "When this creature enters, you get {E}{E}{E} .",
                        head: { kind: "entered", scope: "self" },
                        effects: [
                            {
                                op: "addPlayerCounter",
                                player: "controller",
                                counter: "energy",
                                amount: 3,
                            },
                        ],
                    },
                    {
                        id: "thriving-skyclaw-trigger-2",
                        oracleText:
                            "Whenever this creature attacks, you may pay {E}{E}{E}. If you do, put a +1/+1 counter on it.",
                        head: { kind: "attacks" },
                        effects: [
                            {
                                op: "mayPay",
                                player: "controller",
                                cost: { energy: 3 },
                                prompt: "You may pay {E}{E}{E}. If you do, put a +1/+1 counter on it",
                                bind: "$paid1",
                            },
                            {
                                op: "if",
                                predicate: { binding: "$paid1" },
                                then: [
                                    {
                                        op: "counters",
                                        action: "add",
                                        counter: "+1/+1",
                                        count: 1,
                                        target: { ref: "$source" },
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it.each([
        ["{E}", 1],
        ["{E}{E}", 2],
        ["{E}{E}{E}{E}", 4],
    ])("counts %s as %i energy", (symbols, energy) => {
        const ability = effectsOf(
            `Whenever this creature attacks, you may pay ${symbols}. If you do, draw a card.`
        );
        expect(ability.effects[0]).toMatchObject({
            op: "mayPay",
            cost: { energy },
        });
    });
});

describe('golden: "When you do" after a fixed payment is a reflexive trigger (CR 603.12)', () => {
    it("Thousand Moons Crackshot — the paid gate holds a reflexiveTrigger announcing its own target", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Thousand Moons Crackshot",
                manaCost: "{1}{W}",
                typeLine: "Creature — Human Soldier",
                oracleText:
                    "Whenever this creature attacks, you may pay {2}{W}. When you do, tap target creature.",
                power: "2",
                toughness: "2",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Thousand Moons Crackshot",
                manaCost: { W: 1, X: 1 },
                oracleText:
                    "Whenever this creature attacks, you may pay {2}{W}. When you do, tap target creature.",
                types: ["Creature"],
                subtypes: ["Human", "Soldier"],
                power: 2,
                toughness: 2,
                triggerDescriptors: [
                    {
                        id: "thousand-moons-crackshot-trigger",
                        oracleText:
                            "Whenever this creature attacks, you may pay {2}{W}. When you do, tap target creature.",
                        head: { kind: "attacks" },
                        effects: [
                            {
                                op: "mayPay",
                                player: "controller",
                                cost: { W: 1, X: 2 },
                                prompt: "You may pay {2}{W}. When you do, tap target creature",
                                bind: "$paid1",
                            },
                            {
                                op: "if",
                                predicate: { binding: "$paid1" },
                                then: [
                                    {
                                        op: "reflexiveTrigger",
                                        oracleText:
                                            "When you do, tap target creature.",
                                        targetRequirement: {
                                            type: "Creature",
                                            count: 1,
                                        },
                                        effects: [
                                            {
                                                op: "tapUntap",
                                                action: "tap",
                                                target: { target: 0 },
                                            },
                                        ],
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("an energy payment feeds the same reflexive trigger, the target left off the trigger itself", () => {
        const ability = effectsOf(
            "Whenever this creature attacks, you may pay {E}{E}{E}. When you do, tap target creature."
        );
        expect(ability.targetRequirement).toBeUndefined();
        expect(ability.effects).toMatchObject([
            { op: "mayPay", cost: { energy: 3 } },
            {
                op: "if",
                then: [
                    {
                        op: "reflexiveTrigger",
                        targetRequirement: { type: "Creature" },
                    },
                ],
            },
        ]);
    });
});

describe("the fixed energy payment keeps refusing neighbouring shapes", () => {
    it.each([
        // A payment that feeds nothing.
        "Whenever this creature attacks, you may pay {E}{E}.",
        // A leg mixing mana and energy: no printed trigger clause pays one.
        "Whenever this creature attacks, you may pay {E}{R}. If you do, draw a card.",
        // A mandatory payment with an "If you can't" consequence is another form.
        "When this creature enters, pay {E}{E}. If you can't, return this creature to its owner's hand.",
        // A follower of "When you do" joins the reflexive body only as a plain
        // effect sentence (CR 603.12); a modifier has nothing there to modify.
        "Whenever this creature attacks, you may pay {E}{E}{E}. When you do, tap target creature. It can't be regenerated.",
        // Neither payoff: the payment gates nothing it names.
        "Whenever this creature attacks, you may pay {E}{E}. Then draw a card.",
    ])("refuses %s", (text) => {
        expect(compileCard(creature(text)).state).toBe("unparsed");
    });
});

describe("a fixed mana payment with a life leg (CR 118.12 + CR 119.4)", () => {
    it.each([
        ["{1} and 1 life", { mana: { X: 1 }, life: 1 }],
        ["{W}{B} and 2 life", { mana: { W: 1, B: 1 }, life: 2 }],
        ["{4} and 2 life", { mana: { X: 4 }, life: 2 }],
    ])("reads %s as one mayPay with both legs", (payment, cost) => {
        const ability = effectsOf(
            `Whenever this creature attacks, you may pay ${payment}. If you do, draw a card.`
        );
        expect(ability.effects).toMatchObject([
            { op: "mayPay", cost },
            { op: "if", then: [{ op: "draw" }] },
        ]);
        expect(ability.effects[0]).toEqual(expect.objectContaining({ cost }));
    });

    it.each([
        // The life leg alone is another payment this rule has no fixture for.
        "Whenever this creature attacks, you may pay 2 life. If you do, draw a card.",
        // Life before mana: no printed trigger clause orders the legs so.
        "Whenever this creature attacks, you may pay 2 life and {1}. If you do, draw a card.",
        // An energy leg beside life: no printed trigger clause pays one.
        "Whenever this creature attacks, you may pay {E} and 1 life. If you do, draw a card.",
        // A variable mana leg beside life: the {X} payment is its own form.
        "Whenever this creature attacks, you may pay {X} and 1 life. If you do, draw a card.",
        // A count that is no number.
        "Whenever this creature attacks, you may pay {1} and X life. If you do, draw a card.",
        // Zero life is no life leg.
        "Whenever this creature attacks, you may pay {1} and 0 life. If you do, draw a card.",
        // A payment that feeds nothing.
        "Whenever this creature attacks, you may pay {1} and 1 life.",
    ])("refuses %s", (text) => {
        expect(compileCard(creature(text)).state).toBe("unparsed");
    });
});

describe("golden: a mana-and-life payment gates its payoff (CR 118.12 + CR 119.4)", () => {
    it("Miara, Thorn of the Glade — {1} and 1 life is one mayPay over both legs", () => {
        const oracleText =
            "Whenever Miara or another Elf you control dies, you may pay {1} and 1 life. If you do, draw a card.\nPartner (You can have two commanders if both have partner.)";
        const outcome = compileCard(
            oracleCard({
                name: "Miara, Thorn of the Glade",
                manaCost: "{1}{B}",
                typeLine: "Legendary Creature — Elf Scout",
                oracleText,
                power: "1",
                toughness: "2",
            })
        );
        // Partner is a planned keyword: the card stops in quarantine on it,
        // never on the payment.
        expect(outcome.state).toBe("quarantine");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Miara, Thorn of the Glade",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Elf", "Scout"],
                manaCost: { X: 1, B: 1 },
                power: 1,
                toughness: 2,
                oracleText,
                staticAbilities: ["partner"],
                triggerDescriptors: [
                    {
                        id: "miara-thorn-of-the-glade-trigger",
                        oracleText:
                            "Whenever Miara or another Elf you control dies, you may pay {1} and 1 life. If you do, draw a card.",
                        head: {
                            kind: "died",
                            scope: "yours",
                            filter: { subtypes: ["Elf"] },
                        },
                        effects: [
                            {
                                op: "mayPay",
                                player: "controller",
                                cost: { mana: { X: 1 }, life: 1 },
                                prompt: "You may pay {1} and 1 life. If you do, draw a card",
                                bind: "$paid1",
                            },
                            {
                                op: "if",
                                predicate: { binding: "$paid1" },
                                then: [
                                    {
                                        op: "draw",
                                        player: "controller",
                                        count: 1,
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
