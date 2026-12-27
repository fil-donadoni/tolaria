// Damage equal to a counted set, recipient last — "Whenever {self} attacks,
// he deals damage equal to the number of Treasures you control to any target"
// (issue #14322, CR 107.1 / 120.1).
//
//  1. GOLDEN — Smaug the Magnificent's real Oracle row, whole definition.
//  2. REFUSALS — neighbours the grammar must NOT read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const smaug = (line: string) =>
    oracleCard({
        name: "Smaug the Magnificent",
        manaCost: "{2}{R}{R}",
        typeLine: "Legendary Creature — Dragon",
        power: "4",
        toughness: "3",
        oracleText: `Flying, haste\n${line}\nAt the beginning of your upkeep, create a Treasure token.`,
    });

const SMAUG_LINE =
    "Whenever Smaug attacks, he deals damage equal to the number of Treasures you control to any target.";

describe("damage equal to the number of <permanents> you control, recipient last", () => {
    it("Smaug the Magnificent compiles ready with a counted dealDamage", () => {
        const outcome = compileCard(smaug(SMAUG_LINE));
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(sortKeys(outcome.definition.triggerDescriptors?.[0])).toEqual(
            sortKeys({
                id: "smaug-the-magnificent-trigger",
                oracleText: SMAUG_LINE,
                head: { kind: "attacks" },
                targetRequirement: { type: "any", count: 1 },
                effects: [
                    {
                        op: "dealDamage",
                        amount: {
                            count: {
                                zone: "battlefield",
                                controller: "controller",
                                filter: { subtype: "Treasure" },
                            },
                        },
                        to: { target: 0 },
                    },
                ],
            })
        );
    });

    it.each([
        [
            "a singular noun",
            "Whenever Smaug attacks, he deals damage equal to the number of Treasure you control to any target.",
        ],
        [
            "a set the controller does not own",
            "Whenever Smaug attacks, he deals damage equal to the number of Treasures your opponents control to any target.",
        ],
        [
            "a dealer that is not the source",
            "Whenever Smaug attacks, target creature deals damage equal to the number of Treasures you control to any target.",
        ],
        [
            "a recipient the grammar does not know",
            "Whenever Smaug attacks, he deals damage equal to the number of Treasures you control to the moon.",
        ],
    ])("refuses %s", (_label, line) => {
        expect(compileCard(smaug(line)).state).toBe("unparsed");
    });
});
