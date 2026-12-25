// CR 602.5 (issue #14040) — the Oracle compiler reads "Activate only if …" over
// what happened this turn or over the source's own power into the declarative
// `ActivatedAbility.activationCondition`:
//
//  - "an opponent lost life this turn" (CR 119.3);
//  - "<self>'s power is N or greater" (CR 208.1), the source printed as "this
//    creature" or by its own shortened name (CR 201.5c);
//  - "a Bird, Frog, Otter, or Rat entered the battlefield under your control
//    this turn" (CR 603.6a), and its "you had … enter …" word order.
//
//  1. GOLDENS — real corpus cards, one per accepted form.
//  2. REFUSALS — neighbours a per-turn record or a lower bound cannot answer.
//
// The engine half is `gre/__tests__/activationConditionTurnEvents.test.ts`.
import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { sentenceRule } from "../grammar/shared/effectClause";
import type { OracleCard } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

/** The restriction a span reads as, or `undefined` when it reads as none. */
function restrictionsOf(span: string): unknown {
    const parsed = sentenceRule.run(span, parseContext());
    return parsed.ok && parsed.value.role === "restriction"
        ? parsed.value.restrictions
        : undefined;
}

function definitionOf(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    expect(outcome.state).toBe("ready");
    return outcome.definition;
}

const HIRED_CLAW = oracleCard({
    oracleId: "031cfc7d-8bda-454b-b88a-15d3f5fe47e2",
    name: "Hired Claw",
    manaCost: "{R}",
    typeLine: "Creature — Lizard Mercenary",
    oracleText:
        "Whenever you attack with one or more Lizards, this creature deals 1 damage to target opponent.\n{1}{R}: Put a +1/+1 counter on this creature. Activate only if an opponent lost life this turn and only once each turn.",
    power: "1",
    toughness: "2",
});

const LILYPAD_VILLAGE = oracleCard({
    oracleId: "5bb06e6f-e3af-4caa-b66d-77248ad46b61",
    name: "Lilypad Village",
    manaCost: "",
    typeLine: "Land",
    oracleText:
        "{T}: Add {C}.\n{T}: Add {U}. Spend this mana only to cast a creature spell.\n{U}, {T}: Surveil 2. Activate only if a Bird, Frog, Otter, or Rat entered the battlefield under your control this turn.",
    power: undefined,
    toughness: undefined,
});

const KITSA = oracleCard({
    oracleId: "16414460-11ce-481d-ab54-6f0e0ea7d83d",
    name: "Kitsa, Otterball Elite",
    manaCost: "{1}{U}",
    typeLine: "Legendary Creature — Otter Wizard",
    oracleText:
        "Vigilance\nProwess (Whenever you cast a noncreature spell, this creature gets +1/+1 until end of turn.)\n{T}: Draw a card, then discard a card.\n{2}, {T}: Copy target instant or sorcery spell you control. You may choose new targets for the copy. Activate only if Kitsa's power is 3 or greater.",
    power: "1",
    toughness: "3",
});

describe("turn-event activation restriction — golden fixtures (CR 602.5)", () => {
    it("an opponent lost life this turn, once each turn (Hired Claw), the whole definition", () => {
        expect(sortKeys(definitionOf(HIRED_CLAW))).toEqual(
            sortKeys({
                name: "Hired Claw",
                types: ["Creature"],
                subtypes: ["Lizard", "Mercenary"],
                manaCost: { R: 1 },
                power: 1,
                toughness: 2,
                oracleText: HIRED_CLAW.oracleText,
                activatedAbilities: [
                    {
                        id: "hired-claw-ability",
                        oracleText:
                            "{1}{R}: Put a +1/+1 counter on this creature. Activate only if an opponent lost life this turn and only once each turn.",
                        cost: { mana: { X: 1, R: 1 } },
                        useStack: true,
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "+1/+1",
                                target: { ref: "$source" },
                                count: 1,
                            },
                        ],
                        activationCondition: {
                            left: { lifeLostThisTurn: { of: "opponent" } },
                            op: "ge",
                            right: 1,
                        },
                        oncePerTurn: true,
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "hired-claw-trigger",
                        oracleText:
                            "Whenever you attack with one or more Lizards, this creature deals 1 damage to target opponent.",
                        head: {
                            kind: "attacks",
                            scope: "yours",
                            filter: { subtypes: ["Lizard"] },
                            oncePerEventBatch: true,
                        },
                        targetRequirement: {
                            type: "player",
                            count: 1,
                            controller: "opponent",
                        },
                        effects: [
                            {
                                op: "dealDamage",
                                amount: 1,
                                to: { player: { target: 0 } },
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("a listed subtype entered this turn (Lilypad Village), the whole definition", () => {
        expect(sortKeys(definitionOf(LILYPAD_VILLAGE))).toEqual(
            sortKeys({
                name: "Lilypad Village",
                types: ["Land"],
                oracleText: LILYPAD_VILLAGE.oracleText,
                activatedAbilities: [
                    {
                        id: "lilypad-village-mana",
                        oracleText: "{T}: Add {C}.",
                        cost: { tap: true },
                        useStack: false,
                        manaProduced: { C: 1 },
                    },
                    {
                        id: "lilypad-village-mana-2",
                        oracleText:
                            "{T}: Add {U}. Spend this mana only to cast a creature spell.",
                        cost: { tap: true },
                        useStack: false,
                        manaProduced: { U: 1 },
                        manaRestriction: "creature-spell",
                    },
                    {
                        id: "lilypad-village-ability-3",
                        oracleText:
                            "{U}, {T}: Surveil 2. Activate only if a Bird, Frog, Otter, or Rat entered the battlefield under your control this turn.",
                        cost: { mana: { U: 1 }, tap: true },
                        useStack: true,
                        effects: [
                            {
                                op: "scryReorder",
                                player: "controller",
                                count: 2,
                                destination: "graveyard",
                            },
                        ],
                        activationCondition: {
                            left: {
                                enteredThisTurn: {
                                    of: "controller",
                                    filter: {
                                        subtype: [
                                            "Bird",
                                            "Frog",
                                            "Otter",
                                            "Rat",
                                        ],
                                    },
                                },
                            },
                            op: "ge",
                            right: 1,
                        },
                    },
                ],
            })
        );
    });

    it("the source's power, named by its shortened name (Kitsa) and as this creature (Greenhilt Trainee)", () => {
        const powerAtLeast = (right: number) => ({
            left: { sourcePower: true },
            op: "ge",
            right,
        });
        const kitsa = definitionOf(KITSA).activatedAbilities!;
        expect(kitsa.map((a) => a.activationCondition)).toEqual([
            undefined,
            powerAtLeast(3),
        ]);
        const trainee = definitionOf(
            oracleCard({
                name: "Greenhilt Trainee",
                manaCost: "{3}{G}",
                typeLine: "Creature — Elf Warrior",
                oracleText:
                    "{T}: Target creature gets +4/+4 until end of turn. Activate only if this creature's power is 4 or greater.",
                power: "2",
                toughness: "3",
            })
        );
        expect(trainee.activatedAbilities![0]!.activationCondition).toEqual(
            powerAtLeast(4)
        );
    });

    it.each([
        [
            "a card type (Fixer, Techno Terror)",
            "Activate only if an artifact entered the battlefield under your control this turn",
            { types: ["Artifact"] },
            1,
        ],
        [
            "a count (Diamond City)",
            "Activate only if two or more creatures entered the battlefield under your control this turn",
            { types: ["Creature"] },
            2,
        ],
        [
            "the other word order (Zhalfirin Decoy)",
            "Activate only if you had a creature enter the battlefield under your control this turn",
            { types: ["Creature"] },
            1,
        ],
        [
            "a subtype pair (Cleaving Reaper)",
            "Activate only if you had an Angel or Berserker enter the battlefield under your control this turn",
            { subtypes: ["Angel", "Berserker"] },
            1,
        ],
    ])("%s", (_label, span, filter, count) => {
        expect(restrictionsOf(span)).toEqual([
            {
                kind: "entered-under-your-control-at-least",
                filter,
                count,
            },
        ]);
    });
});

describe("turn-event activation restriction — refused neighbours (fail-closed)", () => {
    const ENTERED = "entered the battlefield under your control this turn";
    it.each([
        ["a colour the record does not keep", `a red creature ${ENTERED}`],
        ["token status", `a nontoken artifact ${ENTERED}`],
        ["a supertype", `a legendary creature ${ENTERED}`],
        ["a power bound", `a creature with power 3 or greater ${ENTERED}`],
        ["another permanent", `another creature ${ENTERED}`],
        [
            "the source or another (Master's Manufactory)",
            `this artifact or another artifact ${ENTERED}`,
        ],
        ["the source alone (Mirrex)", "this land entered this turn"],
        ["one permanent with both subtypes", `an Elf Warrior ${ENTERED}`],
        ["one entry of each", `a Bird and a Frog ${ENTERED}`],
        [
            "an opponent's entries",
            "a creature entered the battlefield under an opponent's control this turn",
        ],
        ["an amount of life", "an opponent lost 3 or more life this turn"],
        ["your own life loss", "you lost life this turn"],
        ["an upper bound", "this creature's power is 3 or less"],
        [
            "another object's power",
            "enchanted creature's power is 3 or greater",
        ],
        ["another card's name", "Kitsa's power is 3 or greater"],
        [
            "a total (Atarka Pummeler)",
            "creatures you control have total power 8 or greater",
        ],
    ])("%s", (_label, clause) => {
        expect(restrictionsOf(`Activate only if ${clause}`)).toBeUndefined();
    });
});
