// "Put a <kind> counter on each creature target player controls" — the
// `spell › effect clause › each creature target player controls` Grammar Gap
// (CR 115.1 + CR 122.1): the sweep is read over an announced player's
// battlefield.
//
//  1. GOLDENS — Twisted Fates (beside a targeted destroy) and Practiced
//     Offense (beside a targeted keyword choice, flashback) compiled whole.
//  2. REFUSALS — the neighbours the reader must NOT take: another noun, an
//     opponent's battlefield.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function spell(name: string, manaCost: string, oracleText: string) {
    return compileCard(
        oracleCard({
            name,
            manaCost,
            typeLine: "Sorcery",
            oracleText,
            power: undefined,
            toughness: undefined,
        })
    );
}

const sweep = (slot: number) => ({
    op: "forEach",
    select: {
        set: "permanents",
        zone: "battlefield",
        filter: { type: "Creature" },
        controller: { target: slot },
    },
    effects: [
        {
            op: "counters",
            action: "add",
            counter: "+1/+1",
            target: { ref: "$each" },
            count: 1,
        },
    ],
});

const TWISTED_FATES_TEXT =
    "Destroy target nonland permanent. Put a +1/+1 counter on each creature target player controls.";

const PRACTICED_OFFENSE_TEXT =
    "Put a +1/+1 counter on each creature target player controls. Target creature gains your choice of double strike or lifelink until end of turn.\nFlashback {1}{W} (You may cast this card from your graveyard for its flashback cost. Then exile it.)";

describe("counters on each creature target player controls (CR 115.1, CR 122.1)", () => {
    it("Twisted Fates: the player slot follows the permanent slot", () => {
        const outcome = spell(
            "Twisted Fates",
            "{2}{W}{W}{B}",
            TWISTED_FATES_TEXT
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(outcome.definition.effects?.[1]).toEqual(sweep(1));
        expect(outcome.definition.additionalTargetRequirements).toEqual([
            { type: "player", count: 1 },
        ]);
    });

    it("Practiced Offense: the player slot, then the creature that gets the chosen keyword", () => {
        const outcome = spell(
            "Practiced Offense",
            "{2}{W}",
            PRACTICED_OFFENSE_TEXT
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        const keyword = (id: string, label: string, ability: string) => ({
            id,
            label,
            effects: [
                {
                    op: "grantAbility",
                    target: { target: 1 },
                    ability,
                    duration: { phase: "end-of-turn" },
                },
            ],
        });
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Practiced Offense",
                types: ["Sorcery"],
                manaCost: { X: 2, W: 1 },
                oracleText: PRACTICED_OFFENSE_TEXT,
                effects: [
                    sweep(0),
                    {
                        op: "optionChoice",
                        prompt: "Choose an ability (Practiced Offense).",
                        modes: [
                            keyword(
                                "double-strike",
                                "Double strike",
                                "double strike"
                            ),
                            keyword("lifelink", "Lifelink", "lifelink"),
                        ],
                    },
                ],
                targetRequirement: { type: "player", count: 1 },
                additionalTargetRequirements: [{ type: "Creature", count: 1 }],
                flashback: { X: 1, W: 1 },
            })
        );
    });

    it.each([
        "Put a +1/+1 counter on each artifact target player controls.",
        "Put a +1/+1 counter on each creature target opponent controls.",
        "Put a +1/+1 counter on each other creature target player controls.",
    ])("refuses %s", (text) => {
        expect(spell("Test Spell", "{W}", text).state).toBe("unparsed");
    });
});
