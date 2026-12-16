// "When the chosen player controls no nontoken permanents of the chosen color,
// sacrifice this enchantment" — a CR 603.8 state trigger whose `controls`
// count reads the player and the colour the source chose as it entered
// (CR 614.12a; ADR 0182 §3).
//
//  1. GRAMMAR — `conditionRule` reads the subject "the chosen player" and the
//     descriptor tail "of the chosen color"; its neighbours are refused.
//  2. GOLDEN — the one accepted form, whole: the "choose a color and an
//     opponent" as-enters line beside the state head. Jihad itself still stops
//     on its anthem line, so the fixture card carries only these two lines.
//  3. REFUSALS — the state head IS its condition (no intervening "if" beside
//     it), "the chosen color" needs a colour choice, a choice needs a reader.
//
// The engine half (which boards fire the expanded ability, the resolution
// re-check) is `cards/__tests__/chosenPlayerChosenColorCondition.test.ts`.

import { describe, expect, it } from "vitest";
import { asEntersColorModes } from "../../cards/abilities/chooseColor";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { conditionRule } from "../grammar/shared/condition";
import type { OracleCard } from "../types";
import { parseContext } from "./oracle.fixture";

const read = (span: string) => conditionRule.run(span, parseContext());

const CHOOSE = "As this enchantment enters, choose a color and an opponent.";
const STATE_LINE =
    "When the chosen player controls no nontoken permanents of the chosen color, sacrifice this enchantment.";

/** "nontoken permanents of the chosen color": the descriptor reader spells
 *  "permanents" as every permanent type (CR 110.4). */
const FILTER = {
    types: [
        "Artifact",
        "Battle",
        "Creature",
        "Enchantment",
        "Land",
        "Planeswalker",
    ],
    isToken: false,
    colorChosenBySource: true,
};

function card(oracleText: string): OracleCard {
    return {
        oracleId: "00000000-0000-4000-8000-000000012782",
        name: "Color Oath",
        manaCost: "{W}{W}{W}",
        typeLine: "Enchantment",
        oracleText,
        layout: "normal",
    };
}

const state = (oracleText: string) => compileCard(card(oracleText)).state;

describe("chosen-player chosen-color count (CR 603.4, CR 614.12a)", () => {
    it("reads the chosen player and the chosen color", () => {
        const parsed = read(
            "if the chosen player controls no nontoken permanents of the chosen color"
        );
        expect(parsed.ok && parsed.value).toEqual({
            kind: "controls",
            player: "chosen-player",
            filter: FILTER,
            atMost: 0,
        });
    });

    it("refuses the neighbours: verb agreement, a singular noun, another choice", () => {
        for (const span of [
            "if the chosen player control no nontoken permanents of the chosen color",
            "if the chosen player controls no nontoken permanent of the chosen color",
            "if the chosen player controls no nontoken permanents of the chosen colors",
            "if the chosen player controls no nontoken permanents of the chosen type",
            "if a chosen player controls no nontoken permanents",
        ])
            expect(read(span).ok, span).toBe(false);
    });
});

describe("golden fixture (CR 603.8, CR 614.12a)", () => {
    it("the as-enters colour-and-opponent choice beside the state head compiles whole", () => {
        const text = `${CHOOSE}\n${STATE_LINE}`;
        const outcome = compileCard(card(text));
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
                    id: "color-oath-trigger",
                    oracleText: STATE_LINE,
                    head: { kind: "state" },
                    condition: {
                        kind: "controls",
                        player: "chosen-player",
                        filter: FILTER,
                        atMost: 0,
                    },
                    effects: [{ op: "sacrifice", target: { ref: "$source" } }],
                },
            ])
        );
    });
});

describe("refusals", () => {
    it("an intervening 'if' beside the state head: the state IS the condition (CR 603.8)", () => {
        expect(
            state(
                `${CHOOSE}\nWhen the chosen player controls no nontoken permanents of the chosen color, if you control a creature, sacrifice this enchantment.`
            )
        ).toBe("unparsed");
    });

    it("'the chosen color' with no colour choice on the card names nothing", () => {
        expect(
            state(
                `As this enchantment enters, choose an opponent.\n${STATE_LINE}`
            )
        ).toBe("unparsed");
    });

    it("a colour-and-opponent choice nothing on the card reads", () => {
        expect(state(CHOOSE)).toBe("unparsed");
    });

    it("another subject behind the state head has no fixture here and stays refused", () => {
        expect(
            state("When you control no Islands, sacrifice this enchantment.")
        ).toBe("unparsed");
    });
});
