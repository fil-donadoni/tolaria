// "multicolored" / "monocolored" in the descriptor reader (CR 105.2a-b,
// issues #5287 and #11602): a colour COUNT, so it lowers to a count bound at
// the sites that read live colours and is REFUSED, never dropped, elsewhere.
//
// The edict golden (Renounce the Guilds) lives in `playerEdict.test.ts` and
// `grammar/fixtures.ts`; this file pins the reader and the refusal side.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import {
    descriptorRule,
    permanentFilterFromDescriptor,
    sacrificeFilterFromDescriptor,
    targetRequirementFromDescriptor,
} from "../grammar/shared/targetFilter";
import { oracleCard, parseContext } from "./oracle.fixture";

function read(span: string) {
    const outcome = descriptorRule.run(span, parseContext());
    if (!outcome.ok) throw new Error(`${span}: ${outcome.reason}`);
    return outcome.value;
}

describe("multicolored — the reader (CR 105.2b)", () => {
    it("is a colour-count flag beside the noun, not a colour", () => {
        const descriptor = read("multicolored creature");
        expect(descriptor.multicolored).toBe(true);
        expect(descriptor.colors).toBeUndefined();
        expect(descriptor.types).toEqual(["Creature"]);
    });

    it("lowers to colorCountAtLeast: 2 only where live colours are read", () => {
        const descriptor = read("multicolored permanent");
        // The cost site has no colour reader on its payment path: refused.
        expect(permanentFilterFromDescriptor(descriptor).ok).toBe(false);
        const condition = permanentFilterFromDescriptor(descriptor, {
            colors: true,
        });
        expect(condition.ok && condition.value.colorCountAtLeast).toBe(2);
    });

    it("refuses a colour count beside a colour word, and the word twice", () => {
        for (const span of [
            "multicolored white creature",
            "white multicolored creature",
            "multicolored multicolored creature",
        ])
            expect(descriptorRule.run(span, parseContext()).ok).toBe(false);
    });

    it("lowers onto a target requirement as a colour-count bound", () => {
        const outcome = targetRequirementFromDescriptor(
            read("multicolored creature")
        );
        expect(outcome.ok && outcome.value).toEqual({
            type: "Creature",
            count: 1,
            colorCountFilter: { min: 2 },
        });
    });
});

describe("monocolored — the reader (CR 105.2a)", () => {
    it("is a colour-count flag of its own, not a colour", () => {
        const descriptor = read("monocolored creature");
        expect(descriptor.monocolored).toBe(true);
        expect(descriptor.multicolored).toBeUndefined();
        expect(descriptor.colors).toBeUndefined();
        expect(descriptor.types).toEqual(["Creature"]);
    });

    it("lowers onto a target requirement as EXACTLY one colour", () => {
        const outcome = targetRequirementFromDescriptor(
            read("monocolored creature")
        );
        expect(outcome.ok && outcome.value).toEqual({
            type: "Creature",
            count: 1,
            colorCountFilter: { min: 1, max: 1 },
        });
    });

    it("refuses it beside a colour, the other count, or itself", () => {
        for (const span of [
            "monocolored white creature",
            "nonblack monocolored creature",
            "monocolored multicolored creature",
            "multicolored monocolored creature",
            "monocolored monocolored creature",
        ])
            expect(descriptorRule.run(span, parseContext()).ok).toBe(false);
    });

    it("refuses it where the filter has no upper colour bound to carry", () => {
        const descriptor = read("monocolored creature");
        expect(
            permanentFilterFromDescriptor(descriptor, { colors: true }).ok
        ).toBe(false);
        expect(sacrificeFilterFromDescriptor(descriptor).ok).toBe(false);
    });
});

/** The whole Compiled Definition of a spell row. */
function compiled(row: Parameters<typeof oracleCard>[0]) {
    const outcome = compileCard(
        oracleCard({ power: undefined, toughness: undefined, ...row })
    );
    if (outcome.state !== "ready") throw new Error(JSON.stringify(outcome));
    return sortKeys(outcome.definition);
}

describe("colour-count targets — goldens (CR 105.2a / 105.2b)", () => {
    it("Vanishing Verse — exile target monocolored permanent", () => {
        const text = "Exile target monocolored permanent.";
        expect(
            compiled({
                name: "Vanishing Verse",
                manaCost: "{W}{B}",
                typeLine: "Instant",
                oracleText: text,
            })
        ).toEqual(
            sortKeys({
                name: "Vanishing Verse",
                types: ["Instant"],
                manaCost: { W: 1, B: 1 },
                oracleText: text,
                effects: [{ op: "exile", target: { target: 0 } }],
                targetRequirement: {
                    type: [
                        "Artifact",
                        "Battle",
                        "Creature",
                        "Enchantment",
                        "Land",
                        "Planeswalker",
                    ],
                    count: 1,
                    colorCountFilter: { min: 1, max: 1 },
                },
            })
        );
    });

    it("Ultimate Price — destroy target monocolored creature", () => {
        const text = "Destroy target monocolored creature.";
        expect(
            compiled({
                name: "Ultimate Price",
                manaCost: "{1}{B}",
                typeLine: "Instant",
                oracleText: text,
            })
        ).toEqual(
            sortKeys({
                name: "Ultimate Price",
                types: ["Instant"],
                manaCost: { X: 1, B: 1 },
                oracleText: text,
                effects: [{ op: "destroy", target: { target: 0 } }],
                targetRequirement: {
                    type: "Creature",
                    count: 1,
                    colorCountFilter: { min: 1, max: 1 },
                },
            })
        );
    });

    it("Psychotic Fury — target multicolored creature", () => {
        const text =
            "Target multicolored creature gains double strike until end of turn.\nDraw a card.";
        const definition = compiled({
            name: "Psychotic Fury",
            manaCost: "{1}{R}",
            typeLine: "Instant",
            oracleText: text,
        }) as { targetRequirement: unknown };
        expect(definition.targetRequirement).toEqual({
            type: "Creature",
            count: 1,
            colorCountFilter: { min: 2 },
        });
    });

    it("refuses the neighbours no rule reads", () => {
        for (const oracleText of [
            "Exile target multicolored creature or multicolored enchantment.",
            "Monocolored creatures can't block this turn.",
        ])
            expect(
                compileCard(
                    oracleCard({
                        name: "Colour Count Probe",
                        manaCost: "{1}{R}",
                        typeLine: "Instant",
                        oracleText,
                        power: undefined,
                        toughness: undefined,
                    })
                ).state
            ).toBe("unparsed");
    });
});
