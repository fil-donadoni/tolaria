// "When the chosen color isn't the most common color among nontoken permanents
// the chosen player controls or is tied for most common, sacrifice this
// enchantment" — a CR 603.8 state trigger whose state compares the chosen
// colour's tally with the other colours' (CR 614.12a; ADR 0182 §3).
//
//  1. GOLDEN — the one accepted form, whole: the "choose a color and an
//     opponent" as-enters line beside the state head. Call to Arms itself
//     still stops on its anthem line, so the fixture card carries only these
//     two lines.
//  2. REFUSALS — the neighbouring wordings, an intervening "if" beside the
//     state, and a choice the card never makes.
//
// The engine half (which boards fire the expanded ability) is
// `cards/__tests__/chosenColorPluralityCondition.test.ts`.

import { describe, expect, it } from "vitest";
import { asEntersColorModes } from "../../cards/abilities/chooseColor";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";

const CHOOSE = "As this enchantment enters, choose a color and an opponent.";
const STATE =
    "the chosen color isn't the most common color among nontoken permanents the chosen player controls or is tied for most common";
const STATE_LINE = `When ${STATE}, sacrifice this enchantment.`;

function card(oracleText: string): OracleCard {
    return {
        oracleId: "00000000-0000-4000-8000-000000012811",
        name: "Color Muster",
        manaCost: "{1}{W}",
        typeLine: "Enchantment",
        oracleText,
        layout: "normal",
    };
}

const compiled = (oracleText: string) => compileCard(card(oracleText)).state;

describe("golden fixture (CR 603.8, CR 614.12a)", () => {
    it("the as-enters colour-and-opponent choice beside the state head compiles whole", () => {
        const outcome = compileCard(card(`${CHOOSE}\n${STATE_LINE}`));
        expect(outcome.state).toBe("ready");
        const definition =
            outcome.state !== "unparsed" ? outcome.definition : undefined;
        expect(definition?.entersWith).toEqual({
            asEnters: [{ kind: "mode" }, { kind: "opponent" }],
        });
        expect(definition?.modes).toEqual(asEntersColorModes());
        expect(sortKeys(definition?.triggerDescriptors)).toEqual(
            sortKeys([
                {
                    id: "color-muster-trigger",
                    oracleText: STATE_LINE,
                    head: { kind: "state" },
                    condition: {
                        kind: "chosen-color-not-most-common",
                        player: "chosen-player",
                        // "permanents" is every permanent type (CR 110.4).
                        filter: {
                            types: [
                                "Artifact",
                                "Battle",
                                "Creature",
                                "Enchantment",
                                "Land",
                                "Planeswalker",
                            ],
                            isToken: false,
                        },
                    },
                    effects: [{ op: "sacrifice", target: { ref: "$source" } }],
                },
            ])
        );
    });
});

describe("refusals", () => {
    it("the neighbouring wordings: each is another state", () => {
        for (const state of [
            // Without the tie clause a tie would NOT trigger.
            "the chosen color isn't the most common color among nontoken permanents the chosen player controls",
            // The opposite state.
            "the chosen color is the most common color among nontoken permanents the chosen player controls or is tied for most common",
            // Another colour, another scope, another choice.
            "white isn't the most common color among nontoken permanents the chosen player controls or is tied for most common",
            "the chosen color isn't the most common color among all permanents or is tied for most common",
            "the chosen color isn't the most common color among nontoken permanents you control or is tied for most common",
            "the chosen type isn't the most common type among nontoken permanents the chosen player controls or is tied for most common",
            // A singular noun, and a colour inside the counted set.
            "the chosen color isn't the most common color among nontoken permanent the chosen player controls or is tied for most common",
            "the chosen color isn't the most common color among white permanents the chosen player controls or is tied for most common",
        ])
            expect(
                compiled(
                    `${CHOOSE}\nWhen ${state}, sacrifice this enchantment.`
                ),
                state
            ).toBe("unparsed");
    });

    it("an intervening 'if' beside the state head: the state IS the condition (CR 603.8)", () => {
        expect(
            compiled(
                `${CHOOSE}\nWhen ${STATE}, if you control a creature, sacrifice this enchantment.`
            )
        ).toBe("unparsed");
    });

    it("a choice the card never makes: no chosen color, or no chosen player", () => {
        expect(
            compiled(
                `As this enchantment enters, choose an opponent.\n${STATE_LINE}`
            )
        ).toBe("unparsed");
        expect(
            compiled(
                `As this enchantment enters, choose a color.\n${STATE_LINE}`
            )
        ).toBe("unparsed");
    });

    it("the 'controls no' state refuses a missing opponent choice the same way", () => {
        expect(
            compiled(
                "As this enchantment enters, choose a color.\nWhen the chosen player controls no nontoken permanents of the chosen color, sacrifice this enchantment."
            )
        ).toBe("unparsed");
    });
});
