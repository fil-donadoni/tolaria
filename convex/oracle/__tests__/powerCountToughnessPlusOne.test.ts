// "<self>'s power is equal to <count> and its toughness is equal to that number
// plus 1." — the Lhurgoyf frame (CR 604.3, 208.2a, issue #15213).
//
//  1. GOLDENS — one real corpus card per count the frame reads.
//  2. REFUSALS — the neighbours it must not read, fail-closed.
//  3. BEHAVIOUR — the compiled Tarmogoyf, registered as-is, sized by the
//     engine off both graveyards.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import { getEffectivePower, getEffectiveToughness } from "../../gre/layers";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

function goyf(
    name: string,
    oracleText: string,
    row: Partial<OracleCard> = {}
): OracleCard {
    return oracleCard({
        name,
        manaCost: "{1}{G}",
        typeLine: "Creature — Lhurgoyf",
        power: "*",
        toughness: "1+*",
        oracleText,
        ...row,
    });
}

function definitionOf(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(`${card.name}: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition;
}

const TARMOGOYF = goyf(
    "Tarmogoyf",
    "Tarmogoyf's power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1."
);

/** The frame around one count, on a card named Test Goyf. */
const sized = (count: string) =>
    `Test Goyf's power is equal to ${count} and its toughness is equal to that number plus 1.`;

describe("power equal to a count, toughness that number plus 1 — goldens", () => {
    it("Tarmogoyf: card types among cards in all graveyards", () => {
        expect(definitionOf(TARMOGOYF)).toEqual({
            name: "Tarmogoyf",
            types: ["Creature"],
            subtypes: ["Lhurgoyf"],
            manaCost: { X: 1, G: 1 },
            power: 0,
            toughness: 0,
            oracleText: TARMOGOYF.oracleText,
            compiledStaticEffects: [
                {
                    kind: "pt-cda",
                    appliesTo: "self",
                    count: { kind: "graveyard-card-types", whose: "all" },
                    toughnessPlus: 1,
                },
            ],
        });
    });

    it("Chimney Goyf's line, its toughness printed *+1", () => {
        const text =
            "Chimney Goyf's power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1.";
        const { power, toughness, compiledStaticEffects } = definitionOf(
            goyf("Chimney Goyf", text, { toughness: "*+1" })
        );
        expect({ power, toughness, compiledStaticEffects }).toEqual({
            power: 0,
            toughness: 0,
            compiledStaticEffects: [
                {
                    kind: "pt-cda",
                    appliesTo: "self",
                    count: { kind: "graveyard-card-types", whose: "all" },
                    toughnessPlus: 1,
                },
            ],
        });
    });

    it.each([
        [
            "Nethergoyf",
            "the number of card types among cards in your graveyard",
            { kind: "graveyard-card-types", whose: "controller" },
        ],
        [
            "Lhurgoyf",
            "the number of creature cards in all graveyards",
            { kind: "graveyard-cards", types: ["Creature"] },
        ],
        [
            "Urborg Lhurgoyf",
            "the number of creature cards in your graveyard",
            { kind: "controller-graveyard-cards", types: ["Creature"] },
        ],
        [
            "Souls of the Lost",
            "the number of permanent cards in your graveyard",
            {
                kind: "controller-graveyard-cards",
                types: [
                    "Artifact",
                    "Battle",
                    "Creature",
                    "Enchantment",
                    "Land",
                    "Planeswalker",
                ],
            },
        ],
    ])("%s's line: %s", (name, count, lowered) => {
        const text = `${name}'s power is equal to ${count} and its toughness is equal to that number plus 1.`;
        expect(definitionOf(goyf(name, text)).compiledStaticEffects).toEqual([
            {
                kind: "pt-cda",
                appliesTo: "self",
                count: lowered,
                toughnessPlus: 1,
            },
        ]);
    });
});

describe("power equal to a count, toughness that number plus 1 — refusals", () => {
    it.each([
        // Counts another card prints, each its own form.
        sized("the number of cards in your hand"),
        sized("the number of lands you control"),
        sized("the number of cards you own in exile"),
        sized(
            "the number of card types among cards in your opponents' graveyards"
        ),
        sized("the number of permanent types among cards in all graveyards"),
        sized("1 plus the number of card types among cards in all graveyards"),
        sized("twice the number of card types among cards in all graveyards"),
        // Another tail, or none.
        "Test Goyf's power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 2.",
        "Test Goyf's power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number.",
        "Test Goyf's power is equal to the number of card types among cards in all graveyards.",
        "Test Goyf's toughness is equal to the number of card types among cards in all graveyards and its power is equal to that number plus 1.",
        // Another card's name.
        "Tarmogoyf's power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1.",
    ])("refuses %s", (text) => {
        expect(compileCard(goyf("Test Goyf", text)).state).toBe("unparsed");
    });

    it("refuses a printed box the text does not define", () => {
        const text = sized(
            "the number of card types among cards in all graveyards"
        );
        const box = (row: Partial<OracleCard>, oracleText = text) =>
            compileCard(goyf("Test Goyf", oracleText, row)).state;
        expect(box({})).not.toBe("unparsed");
        expect(box({ toughness: "*" })).toBe("unparsed");
        expect(box({ power: "1+*" })).toBe("unparsed");
        expect(
            box(
                {},
                "Test Goyf's power and toughness are each equal to the number of land cards in all graveyards."
            )
        ).toBe("unparsed");
    });

    it("refuses a token carrying the line: its key has no room for the plus 1 (Consuming Blob)", () => {
        const blob = goyf(
            "Test Goyf",
            'At the beginning of your end step, create a green Ooze creature token with "This token\'s power is equal to the number of card types among cards in your graveyard and its toughness is equal to that number plus 1."',
            { power: "1", toughness: "1" }
        );
        expect(compileCard(blob).state).toBe("unparsed");
    });
});

describe("Tarmogoyf sized by the engine (CR 604.3, 205.2a)", () => {
    const ID = "compiled-tarmogoyf-15213";

    /** Tarmogoyf's P/T with these cards in p1's and p2's graveyards. */
    function size(mine: string[], theirs: string[]): string {
        const definition: CardDefinition = {
            ...definitionOf(TARMOGOYF),
            id: ID,
            rarity: "mythic",
        };
        const cards = (owner: string, names: string[]) =>
            names.map((name, i) =>
                makeInstance(getCardByName(name).id, {
                    id: `${owner}-gy-${i}`,
                    zone: "graveyard",
                    controllerId: owner,
                    ownerId: owner,
                })
            );
        let read = "";
        withTemporaryDefinition(definition, () => {
            const goyfOnBoard = makeInstance(ID, { id: "goyf" });
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [goyfOnBoard],
                        graveyard: cards("p1", mine),
                    }),
                    makePlayer("p2", { graveyard: cards("p2", theirs) }),
                ],
            });
            read = `${getEffectivePower(state, goyfOnBoard)}/${getEffectiveToughness(state, goyfOnBoard)}`;
        });
        return read;
    }

    it("0/1 with both graveyards empty", () => {
        expect(size([], [])).toBe("0/1");
    });

    it("counts types over both graveyards, not cards", () => {
        expect(
            size(["Forest", "Lightning Bolt"], ["Forest", "Grizzly Bears"])
        ).toBe("3/4");
    });

    it("counts every type of a card with two", () => {
        expect(size(["Ornithopter"], [])).toBe("2/3");
    });
});
