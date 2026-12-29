// "Activate only if this land entered this turn or if you control a basic
// land." after a mana production (CR 602.1b): the mana-ability rider lowered
// to a declarative `activationCondition` — an `anyOf` of the source's entry
// stamp (CR 400.7) and a count of basic lands (CR 205.4c) — which the mana-tap
// sites read (`gre/__tests__/manaActivationCondition.test.ts`).
//
//  1. GOLDEN — Dark Fortress, the whole compiled definition.
//  2. REFUSAL — neighbouring restriction sentences stay unparsed.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const GATED =
    "{T}: Add {B} or {R}. Activate only if this land entered this turn or if you control a basic land.";

function land(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Dark Fortress",
            manaCost: "",
            typeLine: "Land",
            oracleText,
        })
    );
}

describe("entered-this-turn-or-basic-land mana rider (CR 602.1b)", () => {
    it("compiles Dark Fortress whole", () => {
        const outcome = land(`{T}: Add {C}.\n${GATED}`);
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(outcome.definition).toEqual({
            name: "Dark Fortress",
            types: ["Land"],
            oracleText: `{T}: Add {C}.\n${GATED}`,
            activatedAbilities: [
                {
                    id: "dark-fortress-mana",
                    oracleText: "{T}: Add {C}.",
                    cost: { tap: true },
                    useStack: false,
                    manaProduced: { C: 1 },
                },
                {
                    id: "dark-fortress-mana-2",
                    oracleText: GATED,
                    cost: { tap: true },
                    useStack: false,
                    manaChoices: [{ B: 1 }, { R: 1 }],
                    activationCondition: {
                        anyOf: [
                            {
                                left: { sourceEnteredThisTurn: true },
                                op: "ge",
                                right: 1,
                            },
                            {
                                left: {
                                    count: {
                                        zone: "battlefield",
                                        controller: "controller",
                                        filter: {
                                            type: ["Land"],
                                            supertype: "Basic",
                                        },
                                    },
                                },
                                op: "ge",
                                right: 1,
                            },
                        ],
                    },
                },
            ],
        });
    });

    it.each([
        // One half of the disjunction alone is another restriction.
        "{T}: Add {B} or {R}. Activate only if you control a basic land.",
        "{T}: Add {B} or {R}. Activate only if this land entered this turn.",
        // A different supertype is not the basic-land count.
        "{T}: Add {B} or {R}. Activate only if this land entered this turn or if you control a snow land.",
    ])("refuses the neighbouring rider %s", (line) => {
        expect(land(`{T}: Add {C}.\n${line}`).state).toBe("unparsed");
    });
});
