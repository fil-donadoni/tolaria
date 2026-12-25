// "Return target creature card from your graveyard to the battlefield tapped
// and attacking" — the moveZone frame's "tapped and attacking" entry rider
// (CR 508.4, CR 110.5b), issue #14612.
//
//  1. GOLDENS — real corpus rows, one per accepted form of the announced
//     graveyard card's reanimation:
//     - Yore-Tiller Nephilim: the plain attack-trigger return (a
//       `GOLDEN_FIXTURES` row — the moveZone is a card-dependent smoke form);
//     - Alesha, Who Smiles at Death: behind "you may pay … If you do", with a
//       power-narrowed target;
//     - Grim Reaper, Lethal Legionnaire: inside a reflexive trigger, beside
//       the finality-counter entry rider (a `GOLDEN_FIXTURES` row, its own
//       smoke form).
//  2. REFUSALS — neighbours the rider must not read: a card CHOSEN out of the
//     hand (the engine's `attacking` rides only the `target` shape).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function fixture(name: string) {
    const row = GOLDEN_FIXTURES.find((f) => f.card.name === name);
    if (row === undefined) throw new Error(`no golden fixture for ${name}`);
    return row;
}

function compiled(card: Parameters<typeof compileCard>[0]) {
    const out = compileCard(card);
    if (out.state === "unparsed")
        throw new Error(`did not compile: ${JSON.stringify(out.gaps)}`);
    return out.definition;
}

const ALESHA = oracleCard({
    oracleId: "6969a7e2-6866-4001-a139-24b3be13deae",
    name: "Alesha, Who Smiles at Death",
    manaCost: "{2}{R}",
    typeLine: "Legendary Creature — Human Warrior",
    oracleText:
        "First strike\nWhenever Alesha attacks, you may pay {W/B}{W/B}. If you do, return target creature card with power 2 or less from your graveyard to the battlefield tapped and attacking.",
    power: "3",
    toughness: "2",
});

const PREEMINENT_CAPTAIN = oracleCard({
    oracleId: "b6801429-3995-4571-92f9-ef211675c5d5",
    name: "Preeminent Captain",
    manaCost: "{2}{W}",
    typeLine: "Creature — Kithkin Soldier",
    oracleText:
        "First strike (This creature deals combat damage before creatures without first strike.)\nWhenever this creature attacks, you may put a Soldier creature card from your hand onto the battlefield tapped and attacking.",
    power: "2",
    toughness: "2",
});

describe("reanimation tapped and attacking — goldens (CR 508.4)", () => {
    it("Yore-Tiller Nephilim: the announced graveyard card enters tapped and attacking", () => {
        const { card, expected } = fixture("Yore-Tiller Nephilim");
        const definition = compiled(card);
        expect(sortKeys(definition)).toEqual(sortKeys(expected));
        expect(definition.triggerDescriptors![0]!.effects).toEqual([
            {
                op: "moveZone",
                target: { target: 0 },
                to: "battlefield",
                tapped: true,
                attacking: true,
            },
        ]);
    });

    it("Alesha, Who Smiles at Death: the return behind a paid optional cost", () => {
        const definition = compiled(ALESHA);
        expect(sortKeys(definition)).toEqual(
            sortKeys({
                name: "Alesha, Who Smiles at Death",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Human", "Warrior"],
                manaCost: { X: 2, R: 1 },
                power: 3,
                toughness: 2,
                oracleText: ALESHA.oracleText,
                staticAbilities: ["first strike"],
                triggerDescriptors: [
                    {
                        id: "alesha-who-smiles-at-death-trigger",
                        oracleText:
                            "Whenever Alesha attacks, you may pay {W/B}{W/B}. If you do, return target creature card with power 2 or less from your graveyard to the battlefield tapped and attacking.",
                        head: { kind: "attacks" },
                        targetRequirement: {
                            type: "Creature",
                            count: 1,
                            powerFilter: { max: 2 },
                            zone: "graveyard",
                            controller: "you",
                        },
                        effects: [
                            {
                                op: "mayPay",
                                player: "controller",
                                cost: {
                                    hybrid: [
                                        ["W", "B"],
                                        ["W", "B"],
                                    ],
                                },
                                prompt: "You may pay {W/B}{W/B}. If you do, return target creature card with power 2 or less from your graveyard to the battlefield tapped and attacking",
                                bind: "$paid1",
                            },
                            {
                                op: "if",
                                predicate: { binding: "$paid1" },
                                then: [
                                    {
                                        op: "moveZone",
                                        target: { target: 0 },
                                        to: "battlefield",
                                        tapped: true,
                                        attacking: true,
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Grim Reaper, Lethal Legionnaire: tapped and attacking beside the finality counter, in a reflexive trigger", () => {
        const { card, expected } = fixture("Grim Reaper, Lethal Legionnaire");
        const definition = compiled(card);
        expect(sortKeys(definition)).toEqual(sortKeys(expected));
        const reflexive = definition.triggerDescriptors![0]!.effects![1]!;
        expect(reflexive).toMatchObject({
            op: "if",
            then: [
                {
                    op: "reflexiveTrigger",
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        zone: "graveyard",
                        controller: "you",
                    },
                    effects: [
                        {
                            op: "moveZone",
                            target: { target: 0 },
                            to: "battlefield",
                            tapped: true,
                            attacking: true,
                            entersWithCounters: { finality: 1 },
                        },
                    ],
                },
            ],
        });
    });
});

describe("reanimation tapped and attacking — refusals (fail-closed)", () => {
    it("Preeminent Captain: a card chosen from the hand is not read tapped and attacking", () => {
        expect(compileCard(PREEMINENT_CAPTAIN).state).toBe("unparsed");
    });
});
