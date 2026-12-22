// The level ladder (CR 608.2c + CR 205.1b + CR 613.4b + CR 113.1a): an
// activated ability gated on the source's own creature type ("If this
// creature is a Spirit, …", the `self is gate`) whose body is the
// `becomeSubtypes` Verb Frame — the source's creature types replaced, its
// base P/T set, quoted abilities granted, all with no duration (CR 611.2a).
//
//  1. FORMS — the bare rung, the gated rung, a quoted triggered grant, the
//     two land-play statics (the golden card, Nog, is a `GOLDEN_FIXTURES`
//     row).
//  2. REFUSALS — a keyword tail, a type no CR table lists in the gate, a type
//     another table owns, a gate whose body is no frame.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";
import {
    ADDITIONAL_LAND_DROP_ABILITY,
    GRAVEYARD_LAND_PLAY_ABILITY,
} from "../../gre/constants";

function creature(oracleText: string) {
    return oracleCard({
        name: "Test Ladder",
        manaCost: "{1}",
        typeLine: "Creature — Kithkin",
        oracleText,
        power: "1",
        toughness: "1",
    });
}

function compiled(oracleText: string) {
    const outcome = compileCard(creature(oracleText));
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome.definition;
}

function refused(oracleText: string): boolean {
    return compileCard(creature(oracleText)).state === "unparsed";
}

const SOURCE = { ref: "$source" };

describe("level ladder — forms (CR 608.2c, CR 205.1b, CR 611.2a)", () => {
    it("the bare rung: types replaced, base P/T set, no duration", () => {
        const def = compiled(
            "{R/W}: This creature becomes a Kithkin Spirit with base power and toughness 2/2."
        );
        expect(def.activatedAbilities?.[0]?.effects).toEqual([
            {
                op: "setSubtype",
                target: SOURCE,
                subtypes: ["Kithkin", "Spirit"],
            },
            { op: "setBasePT", target: SOURCE, power: 2, toughness: 2 },
        ]);
    });

    it("the gated rung reads the source's own type as it resolves", () => {
        const def = compiled(
            "{R/W}{R/W}{R/W}: If this creature is a Spirit, it becomes a Kithkin Spirit Warrior with base power and toughness 4/4."
        );
        expect(def.activatedAbilities?.[0]?.effects).toEqual([
            {
                op: "if",
                predicate: {
                    objectMatchesFilter: SOURCE,
                    filter: { subtype: "Spirit" },
                },
                then: [
                    {
                        op: "setSubtype",
                        target: SOURCE,
                        subtypes: ["Kithkin", "Spirit", "Warrior"],
                    },
                    {
                        op: "setBasePT",
                        target: SOURCE,
                        power: 4,
                        toughness: 4,
                    },
                ],
            },
        ]);
    });

    it("a quoted triggered ability is a template the rung grants (CR 113.1a)", () => {
        const def = compiled(
            '{1}: If this creature is a Kithkin, it becomes a Kithkin Scout and gains "Whenever this creature becomes tapped, surveil 2."'
        );
        const [template] = def.triggerGrantDescriptors ?? [];
        expect(template?.oracleText).toBe(
            "Whenever this creature becomes tapped, surveil 2."
        );
        const gate = def.activatedAbilities?.[0]?.effects?.[0] as {
            then: unknown[];
        };
        expect(gate.then).toContainEqual({
            op: "grantAbility",
            target: SOURCE,
            grantedTriggeredId: template!.id,
        });
    });

    it("the two land-play statics are granted ability strings (CR 305.1, CR 305.2)", () => {
        const def = compiled(
            '{3}: If this creature is a Kithkin, it becomes a Kithkin Scout and gains "You may play lands from your graveyard" and "You may play an additional land on each of your turns."'
        );
        const gate = def.activatedAbilities?.[0]?.effects?.[0] as {
            then: unknown[];
        };
        expect(gate.then).toEqual([
            {
                op: "setSubtype",
                target: SOURCE,
                subtypes: ["Kithkin", "Scout"],
            },
            {
                op: "grantAbility",
                target: SOURCE,
                ability: GRAVEYARD_LAND_PLAY_ABILITY,
            },
            {
                op: "grantAbility",
                target: SOURCE,
                ability: ADDITIONAL_LAND_DROP_ABILITY,
            },
        ]);
    });
});

describe("level ladder — refusals", () => {
    it("a keyword tail is not read", () => {
        expect(
            refused(
                "{6}: If this creature is a Warrior, it becomes a Kithkin Spirit Warrior Avatar with base power and toughness 8/8, flying, and first strike."
            )
        ).toBe(true);
    });

    it("a gate type outside CR 205.3m is refused", () => {
        expect(
            refused(
                "{1}: If this creature is a Blorp, it becomes a Kithkin Scout."
            )
        ).toBe(true);
    });

    it("a type another subtype table owns is not a creature type", () => {
        expect(refused("{1}: This creature becomes a Kithkin Equipment.")).toBe(
            true
        );
    });

    it("an unquoted grant is not read", () => {
        expect(
            refused(
                "{1}: If this creature is a Kithkin, it becomes a Kithkin Scout and gains lifelink."
            )
        ).toBe(true);
    });
});
