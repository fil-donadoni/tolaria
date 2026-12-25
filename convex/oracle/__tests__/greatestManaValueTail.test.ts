// CR 107.3 + CR 202.3 + CR 608.2h — "…, where X is the greatest mana value
// among cards in your graveyard": the X a pump prints, read once as the pump
// is applied, as the largest mana value among the cards in the controller's
// own graveyard. Lowered to the `greatestManaValue` EffectValue.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const WICKS_PATROL_TEXT =
    "When this creature enters, mill three cards. When you do, target creature an opponent controls gets -X/-X until end of turn, where X is the greatest mana value among cards in your graveyard.";

const WICKS_PATROL = oracleCard({
    oracleId: "29423a9a-31a6-4605-8b49-a75895038a3a",
    name: "Wick's Patrol",
    manaCost: "{4}{B}{B}",
    typeLine: "Creature — Rat Warlock",
    oracleText: WICKS_PATROL_TEXT,
    power: "5",
    toughness: "3",
});

describe("where X is the greatest mana value among cards in your graveyard — golden (CR 107.3, CR 202.3)", () => {
    it("Wick's Patrol: the reflexive shrink reads the controller's graveyard, whole", () => {
        const outcome = compileCard(WICKS_PATROL);
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        const x = {
            greatestManaValue: { zone: "graveyard", of: "controller" },
        };
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Wick's Patrol",
                types: ["Creature"],
                subtypes: ["Rat", "Warlock"],
                manaCost: { X: 4, B: 2 },
                power: 5,
                toughness: 3,
                oracleText: WICKS_PATROL_TEXT,
                triggerDescriptors: [
                    {
                        id: "wick-s-patrol-trigger",
                        oracleText: WICKS_PATROL_TEXT,
                        head: { kind: "entered", scope: "self" },
                        effects: [
                            { op: "mill", player: "controller", count: 3 },
                            {
                                op: "reflexiveTrigger",
                                oracleText:
                                    "When you do, target creature an opponent controls gets -X/-X until end of turn, where X is the greatest mana value among cards in your graveyard.",
                                targetRequirement: {
                                    type: "Creature",
                                    count: 1,
                                    controller: "opponent",
                                },
                                effects: [
                                    {
                                        op: "pump",
                                        target: { target: 0 },
                                        power: { negate: x },
                                        toughness: { negate: x },
                                        duration: { phase: "end-of-turn" },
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

describe("greatest mana value — refusals (fail-closed neighbours)", () => {
    const refused = [
        // Another player's graveyard: a zone owner this rule has no fixture for.
        "When this creature enters, target creature an opponent controls gets -X/-X until end of turn, where X is the greatest mana value among cards in target opponent's graveyard.",
        // A narrowed set of cards: a filter this rule does not read.
        "When this creature enters, target creature an opponent controls gets -X/-X until end of turn, where X is the greatest mana value among creature cards in your graveyard.",
        // Another zone.
        "When this creature enters, target creature an opponent controls gets -X/-X until end of turn, where X is the greatest mana value among cards in your hand.",
    ];
    for (const oracleText of refused)
        it(`refuses "${oracleText}"`, () => {
            const outcome = compileCard(
                oracleCard({
                    name: "Probe",
                    manaCost: "{4}{B}{B}",
                    typeLine: "Creature — Rat Warlock",
                    oracleText,
                    power: "5",
                    toughness: "3",
                })
            );
            expect(outcome.state).toBe("unparsed");
        });
});
