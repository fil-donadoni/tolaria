// "Whenever another nontoken creature you control enters" — the creature head
// of yours narrowed by CR 111.1's "nontoken".
//
//  1. GOLDEN — the accepted form on a real corpus card, compiled whole and
//     compared with `sortKeys` equality.
//  2. REFUSALS — the neighbouring heads the rule must NOT read, each behind a
//     body the accepted head compiles, so the refusal is the head's own.
//
// The engine half (an `entered` head whose filter carries `isToken: false`
// skips a token) is the subtype head's, `compiledSubtypeTriggers.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

describe("another nontoken creature you control enters — golden (CR 603.6a, 111.1)", () => {
    it("Soul of the Harvest compiles whole", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Soul of the Harvest",
                manaCost: "{4}{G}{G}",
                typeLine: "Creature — Elemental",
                oracleText:
                    "Trample\nWhenever another nontoken creature you control enters, you may draw a card.",
                power: "6",
                toughness: "6",
                oracleId: "6b9194dd-2296-4879-ac5e-f89b18431df6",
                layout: "normal",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Soul of the Harvest",
                types: ["Creature"],
                subtypes: ["Elemental"],
                manaCost: { X: 4, G: 2 },
                power: 6,
                toughness: 6,
                oracleText:
                    "Trample\nWhenever another nontoken creature you control enters, you may draw a card.",
                staticAbilities: ["trample"],
                compiledTriggeredAbilities: [
                    {
                        id: "soul-of-the-harvest-trigger",
                        oracleText:
                            "Whenever another nontoken creature you control enters, you may draw a card.",
                        head: {
                            kind: "entered",
                            scope: "another-yours",
                            filter: { types: ["Creature"], isToken: false },
                        },
                        effects: [
                            {
                                op: "mayPay",
                                player: "controller",
                                prompt: "Draw a card?",
                                bind: "$may1",
                            },
                            {
                                op: "if",
                                predicate: { binding: "$may1" },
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

/** A body the accepted head compiles, so a refusal is the head's own. */
const BODY = ", put a +1/+1 counter on this creature.";

const REFUSED: readonly (readonly [string, string])[] = [
    // No "another": the source itself would qualify, a scope with no fixture.
    [
        'a nontoken creature of yours without "another"',
        "Whenever a nontoken creature you control enters",
    ],
    // No controller relation: any player's creature, a scope with no fixture.
    [
        "another nontoken creature of any controller",
        "Whenever another nontoken creature enters",
    ],
];

describe("another nontoken creature you control enters — refused neighbours (ADR 0105 § 2)", () => {
    for (const [label, head] of REFUSED)
        it(label, () => {
            const outcome = compileCard(
                oracleCard({
                    name: "Refusal Probe",
                    manaCost: "{G}",
                    typeLine: "Creature — Squirrel",
                    oracleText: head + BODY,
                    power: "1",
                    toughness: "1",
                })
            );
            expect(outcome.state).toBe("unparsed");
        });
});
