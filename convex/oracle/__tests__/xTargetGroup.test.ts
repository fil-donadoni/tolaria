// X-wide target group: "X target <permanents>" read by the verbs that fan out
// over a set (CR 601.2c + CR 107.3a; issue #4594).
//
//  1. GOLDENS — real corpus cards compiled whole, one per verb that reads the
//     group: the hand return (Distorting Wake), the tap (Gridlock) and the
//     destroy (By Force). Each announces ONE group of `count: "X"` and runs
//     its verb once per announced member (`forEach { set: "targets" }`).
//  2. REFUSALS — the neighbours this rule must NOT read: a graveyard group
//     ("X target creature cards from your graveyard") and a verb with no
//     fan-out over the announced set (exile).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

function spell(
    name: string,
    manaCost: string,
    typeLine: string,
    oracleText: string
): OracleCard {
    return oracleCard({
        name,
        manaCost,
        typeLine,
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome;
}

const NONLAND_PERMANENTS = {
    type: [
        "Artifact",
        "Battle",
        "Creature",
        "Enchantment",
        "Land",
        "Planeswalker",
    ],
    count: "X",
    excludeTypes: ["Land"],
};

const DISTORTING_WAKE =
    "Return X target nonland permanents to their owners' hands.";
const GRIDLOCK = "Tap X target nonland permanents.";
const BY_FORCE = "Destroy X target artifacts.";

describe("X-wide target group — goldens (CR 601.2c, CR 107.3a)", () => {
    it("Distorting Wake: each announced permanent returns to its owner's hand", () => {
        const outcome = compiled(
            spell("Distorting Wake", "{X}{U}{U}{U}", "Sorcery", DISTORTING_WAKE)
        );
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Distorting Wake",
                types: ["Sorcery"],
                manaCost: { X: "X", U: 3 },
                oracleText: DISTORTING_WAKE,
                targetRequirement: NONLAND_PERMANENTS,
                effects: [
                    {
                        op: "forEach",
                        select: { set: "targets" },
                        effects: [
                            {
                                op: "moveZone",
                                target: { ref: "$each" },
                                to: "hand",
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Gridlock: each announced permanent is tapped", () => {
        const outcome = compiled(
            spell("Gridlock", "{X}{U}", "Instant", GRIDLOCK)
        );
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Gridlock",
                types: ["Instant"],
                manaCost: { X: "X", U: 1 },
                oracleText: GRIDLOCK,
                targetRequirement: NONLAND_PERMANENTS,
                effects: [
                    {
                        op: "forEach",
                        select: { set: "targets" },
                        effects: [
                            {
                                op: "tapUntap",
                                action: "tap",
                                target: { ref: "$each" },
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("By Force: each announced artifact is destroyed", () => {
        const outcome = compiled(
            spell("By Force", "{X}{R}", "Sorcery", BY_FORCE)
        );
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "By Force",
                types: ["Sorcery"],
                manaCost: { X: "X", R: 1 },
                oracleText: BY_FORCE,
                targetRequirement: { type: "Artifact", count: "X" },
                effects: [
                    {
                        op: "forEach",
                        select: { set: "targets" },
                        effects: [{ op: "destroy", target: { ref: "$each" } }],
                    },
                ],
            })
        );
    });
});

describe("X-wide target group — refused neighbours (fail-closed)", () => {
    it.each([
        [
            "Restless Dreams",
            "{B}",
            "Sorcery",
            "As an additional cost to cast this spell, discard X cards.\nReturn X target creature cards from your graveyard to your hand.",
        ],
        [
            "Vengeful Dreams",
            "{W}{W}",
            "Instant",
            "As an additional cost to cast this spell, discard X cards.\nExile X target attacking creatures.",
        ],
    ])("%s is not read", (name, manaCost, typeLine, oracleText) => {
        expect(
            compileCard(spell(name, manaCost, typeLine, oracleText)).state
        ).toBe("unparsed");
    });
});
