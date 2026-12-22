// "Create a <Name> Role token attached to it" (CR 111.10k, CR 303.4i, issue
// #14008): what the form compiles to, what "it" names, and what is refused.
// The form is not a row of `grammar/fixtures.ts`: the generated smoke test runs
// every Op of it, so a golden fixture would clear nothing (ADR 0137).

import { describe, expect, it } from "vitest";
import { MONSTER_ROLE_TOKEN } from "../../cards/sharedTokens";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function compileInstant(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Test Role Instant",
            manaCost: "{R}",
            typeLine: "Instant",
            oracleText,
            power: undefined,
            toughness: undefined,
        })
    );
}

describe("Role token attached to it", () => {
    it("Monstrous Rage: one createToken attached to the announced target", () => {
        const outcome = compileInstant(
            "Target creature gets +2/+0 until end of turn. Create a Monster Role token attached to it. (If you control another Role on it, put that one into the graveyard. Enchanted creature gets +1/+1 and has trample.)"
        );
        if (outcome.state !== "ready") throw new Error(JSON.stringify(outcome));
        expect(outcome.definition.targetRequirement).toEqual({
            type: "Creature",
            count: 1,
        });
        expect(outcome.definition.effects).toEqual([
            {
                op: "pump",
                target: { target: 0 },
                power: 2,
                toughness: 0,
                duration: { phase: "end-of-turn" },
            },
            {
                op: "createToken",
                token: MONSTER_ROLE_TOKEN,
                controller: "controller",
                attachTo: { target: 0 },
            },
        ]);
    });

    it("names the source behind a creature's own enters head", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Test Role Troll",
                oracleText:
                    "When this creature enters, create a Monster Role token attached to it.",
            })
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(
            outcome.definition.triggerDescriptors?.[0].effects
        ).toMatchObject([
            {
                op: "createToken",
                token: { name: "Monster" },
                attachTo: { ref: "$source" },
            },
        ]);
    });

    it.each([
        [
            "a Role the engine has no spec for",
            "Target creature gets +2/+0 until end of turn. Create a Wicked Role token attached to it.",
        ],
        [
            "an object that is not the pronoun",
            "Create a Monster Role token attached to target creature you control.",
        ],
        [
            "a pronoun with no referent",
            "Create a Monster Role token attached to it.",
        ],
        [
            "a target that was destroyed",
            "Destroy target creature. Create a Monster Role token attached to it.",
        ],
        ["a Role attached to nothing", "Create a Monster Role token."],
    ])("refuses %s", (_what, text) => {
        expect(compileInstant(text).state).toBe("unparsed");
    });
});
