// "Mana value X or less, where X is the number of <permanents> you control" —
// a target's bound counted from the controller's board (CR 107.3, CR 109.5),
// issue #15326.
//
//  1. GOLDEN — Spellstutter Sprite, the counter form.
//  2. REFUSALS — the counted tails the bound does not read.
//
// The engine side is `gre/__tests__/controlledCountManaValueBound.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";

const SPRITE_TEXT =
    "Flash\nFlying\nWhen this creature enters, counter target spell with mana value X or less, where X is the number of Faeries you control.";

const SPRITE_CARD: OracleCard = {
    oracleId: "32e60fb4-e841-4f82-9c83-5e63766e8e6f",
    name: "Spellstutter Sprite",
    manaCost: "{1}{U}",
    typeLine: "Creature — Faerie Wizard",
    oracleText: SPRITE_TEXT,
    power: "1",
    toughness: "1",
    layout: "normal",
};

const SPRITE_DEFINITION = {
    name: "Spellstutter Sprite",
    types: ["Creature"],
    subtypes: ["Faerie", "Wizard"],
    manaCost: { X: 1, U: 1 },
    power: 1,
    toughness: 1,
    oracleText: SPRITE_TEXT,
    staticAbilities: ["flash", "flying"],
    triggerDescriptors: [
        {
            id: "spellstutter-sprite-trigger",
            oracleText:
                "When this creature enters, counter target spell with mana value X or less, where X is the number of Faeries you control.",
            head: { kind: "entered", scope: "self" },
            targetRequirement: {
                type: "spell",
                count: 1,
                mvFilter: {
                    max: { controlledCount: { subtypes: ["Faerie"] } },
                },
            },
            effects: [{ op: "counter", target: { target: 0 } }],
        },
    ],
};

const card = (oracleText: string): OracleCard => ({
    oracleId: "00000000-0000-0000-0000-000000000000",
    name: "Test Card",
    manaCost: "{1}{U}",
    typeLine: "Creature — Faerie",
    oracleText,
    power: "1",
    toughness: "1",
    layout: "normal",
});

const COUNTER =
    "When this creature enters, counter target spell with mana value X or less, where X is";

describe("a count of your permanents bounds a target's mana value (CR 107.3, CR 109.5)", () => {
    it("Spellstutter Sprite — counter target spell", () => {
        const outcome = compileCard(SPRITE_CARD);
        expect(outcome.state, JSON.stringify(outcome)).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(outcome.definition).toEqual(SPRITE_DEFINITION);
    });
});

describe("refusals — counted tails the bound does not read (fail-closed)", () => {
    it("twice the count is another amount", () => {
        expect(
            compileCard(
                card(`${COUNTER} twice the number of Faeries you control.`)
            ).state
        ).toBe("unparsed");
    });
    it("every player's permanents are not the controller's", () => {
        expect(
            compileCard(
                card(`${COUNTER} the number of Faeries on the battlefield.`)
            ).state
        ).toBe("unparsed");
    });
    it("an opponent's permanents are not the controller's", () => {
        expect(
            compileCard(
                card(`${COUNTER} the number of Faeries your opponents control.`)
            ).state
        ).toBe("unparsed");
    });
    it("cards in hand are no permanents", () => {
        expect(
            compileCard(card(`${COUNTER} the number of cards in your hand.`))
                .state
        ).toBe("unparsed");
    });
    it("an exact mana value X is not the bound this tail defines", () => {
        expect(
            compileCard(
                card(
                    "When this creature enters, counter target spell with mana value X, where X is the number of Faeries you control."
                )
            ).state
        ).toBe("unparsed");
    });
});
