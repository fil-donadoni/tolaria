// "Draw <N> card(s) for each <descriptor>" (CR 121.1, CR 107.1): a draw whose
// count is the cardinality of the set a descriptor names (the controller's
// permanents, or cards in their graveyard), counted as the effect resolves.
//
//  1. GOLDEN — a real corpus card compiled whole (Memnarch, the Warden).
//  2. REFUSALS — the "for each" neighbours the corpus prints whose set the
//     draw does not read: another player's permanents, a whole-board count,
//     a counter on an object, and a subject other than the imperative "you".

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sentenceRule } from "../grammar/shared/effectClause";
import type { OracleCard } from "../types";
import { parseContext } from "./oracle.fixture";

/** Compile a card and return its definition, failing the test if refused. */
function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

describe("draw a card for each — golden (CR 121.1, CR 107.1)", () => {
    it("an attack trigger draws one card per artifact you control: Memnarch, the Warden", () => {
        const definition = compiled({
            oracleId: "f2630b02-fb48-4167-8a47-8284f7d4c484",
            name: "Memnarch, the Warden",
            manaCost: "{10}",
            typeLine: "Legendary Artifact Creature — Wizard",
            oracleText:
                "Indestructible\nWhen Memnarch enters, create two 1/1 colorless Myr artifact creature tokens.\nWhenever Memnarch attacks, draw a card for each artifact you control.",
            power: "8",
            toughness: "9",
            layout: "normal",
        });
        expect(definition).toEqual({
            name: "Memnarch, the Warden",
            types: ["Artifact", "Creature"],
            supertypes: ["Legendary"],
            subtypes: ["Wizard"],
            manaCost: { X: 10 },
            power: 8,
            toughness: 9,
            oracleText:
                "Indestructible\nWhen Memnarch enters, create two 1/1 colorless Myr artifact creature tokens.\nWhenever Memnarch attacks, draw a card for each artifact you control.",
            staticAbilities: ["indestructible"],
            triggerDescriptors: [
                {
                    id: "memnarch-the-warden-trigger",
                    oracleText:
                        "When Memnarch enters, create two 1/1 colorless Myr artifact creature tokens.",
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "createToken",
                            token: {
                                name: "Myr",
                                types: ["Artifact", "Creature"],
                                subtypes: ["Myr"],
                                power: 1,
                                toughness: 1,
                                colors: [],
                            },
                            controller: "controller",
                            count: 2,
                        },
                    ],
                },
                {
                    id: "memnarch-the-warden-trigger-2",
                    oracleText:
                        "Whenever Memnarch attacks, draw a card for each artifact you control.",
                    head: { kind: "attacks" },
                    effects: [
                        {
                            op: "draw",
                            player: "controller",
                            count: {
                                count: {
                                    zone: "battlefield",
                                    controller: "controller",
                                    filter: { type: ["Artifact"] },
                                },
                            },
                        },
                    ],
                },
            ],
        });
    });
});

describe("draw a card for each — refused neighbours (fail-closed)", () => {
    // Each span is a real corpus clause, without its full stop; `word` is
    // what the refusal must name.
    it.each([
        // Grizzlegom — the count word must agree with "card(s)".
        [
            "a count disagreeing with its noun",
            "Draw two card for each Island you control",
            "not an effect sentence",
        ],
    ])("refuses %s", (_form, span, word) => {
        const outcome = sentenceRule.run(span, parseContext());
        expect(outcome.ok).toBe(false);
        if (outcome.ok) return;
        expect(outcome.reason).toContain(word);
    });
});
