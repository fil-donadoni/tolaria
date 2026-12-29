// "If there are N or more instant and/or sorcery cards in your graveyard,
// <effect> instead" (CR 608.2c, behind the CR 207.2c ability word spell
// mastery; issue #11606). The count is read as the spell resolves; the
// replacement acts on the target the base announced (CR 601.2c).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";

const FIERY_IMPULSE: OracleCard = {
    oracleId: "27c84ad1-1491-459b-bf8a-0146062084dc",
    name: "Fiery Impulse",
    manaCost: "{R}",
    typeLine: "Instant",
    oracleText:
        "Fiery Impulse deals 2 damage to target creature.\nSpell mastery — If there are two or more instant and/or sorcery cards in your graveyard, Fiery Impulse deals 3 damage instead.",
    layout: "normal",
};

function line2(text: string): OracleCard {
    return {
        ...FIERY_IMPULSE,
        oracleText: `Fiery Impulse deals 2 damage to target creature.\n${text}`,
    };
}

describe("CR 608.2c — spell mastery magnitude replacement", () => {
    it("compiles Fiery Impulse to one if/else over the graveyard count", () => {
        const outcome = compileCard(FIERY_IMPULSE);
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        const damage = (amount: number) => [
            { op: "dealDamage", to: { target: 0 }, amount },
        ];
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Fiery Impulse",
                types: ["Instant"],
                manaCost: { R: 1 },
                oracleText: FIERY_IMPULSE.oracleText,
                targetRequirement: { type: "Creature", count: 1 },
                effects: [
                    {
                        op: "if",
                        predicate: {
                            left: {
                                count: {
                                    zone: "graveyard",
                                    controller: "controller",
                                    filter: { type: ["Instant", "Sorcery"] },
                                },
                            },
                            op: "ge",
                            right: 2,
                        },
                        then: damage(3),
                        else: damage(2),
                    },
                ],
            })
        );
    });

    it.each([
        [
            "any card",
            "Spell mastery — If there are two or more cards in your graveyard, Fiery Impulse deals 3 damage instead.",
            undefined,
        ],
        [
            "another card type",
            "Spell mastery — If there are two or more creature cards in your graveyard, Fiery Impulse deals 3 damage instead.",
            { type: ["Creature"] },
        ],
    ])("counts %s", (_label, text, filter) => {
        const outcome = compileCard(line2(text));
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.definition.effects).toEqual([
            {
                op: "if",
                predicate: {
                    left: {
                        count: {
                            zone: "graveyard",
                            controller: "controller",
                            ...(filter === undefined ? {} : { filter }),
                        },
                    },
                    op: "ge",
                    right: 2,
                },
                then: [{ op: "dealDamage", to: { target: 0 }, amount: 3 }],
                else: [{ op: "dealDamage", to: { target: 0 }, amount: 2 }],
            },
        ]);
    });

    it.each([
        [
            "any player's graveyard",
            "Spell mastery — If there are two or more instant and/or sorcery cards in all graveyards, Fiery Impulse deals 3 damage instead.",
        ],
        [
            "no threshold word",
            "Spell mastery — If there are no instant and/or sorcery cards in your graveyard, Fiery Impulse deals 3 damage instead.",
        ],
    ])("refuses %s", (_label, text) => {
        expect(compileCard(line2(text)).state).toBe("unparsed");
    });
});
