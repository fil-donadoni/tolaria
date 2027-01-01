// The reveal-until walk whose revealed cards ALL go to one zone (CR 701.20a,
// CR 400.7): "<player> reveals cards from the top of their library until
// they reveal <stop>, then puts those cards into their graveyard" — the
// `revealUntilToZone` Verb Frame, lowered to `revealUntilMatch` with the
// match and the rest sent to the same place.
//
//  1. GOLDEN fixtures — a real corpus card compiled whole, one per accepted
//     argument class (the player, the stop count, the destination).
//  2. REFUSALS — the neighbours the corpus prints that this frame does not
//     read (state "unparsed").

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

function probe(oracleText: string, typeLine = "Sorcery") {
    return compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{1}{U}",
            oracleText,
            typeLine,
            power: undefined,
            toughness: undefined,
        })
    ).state;
}

describe("revealUntilToZone — golden fixtures (CR 701.20a, CR 400.7)", () => {
    it("target player, a land card, into their graveyard: Balustrade Spy", () => {
        const text =
            "Flying\nWhen this creature enters, target player reveals cards from the top of their library until they reveal a land card, then puts those cards into their graveyard.";
        const line =
            "When this creature enters, target player reveals cards from the top of their library until they reveal a land card, then puts those cards into their graveyard.";
        expect(
            sortKeys(
                compiled(
                    oracleCard({
                        name: "Balustrade Spy",
                        manaCost: "{3}{B}",
                        typeLine: "Creature — Vampire Rogue",
                        oracleText: text,
                        power: "2",
                        toughness: "3",
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Balustrade Spy",
                types: ["Creature"],
                subtypes: ["Vampire", "Rogue"],
                manaCost: { X: 3, B: 1 },
                power: 2,
                toughness: 3,
                oracleText: text,
                staticAbilities: ["flying"],
                triggerDescriptors: [
                    {
                        id: "balustrade-spy-trigger",
                        oracleText: line,
                        head: { kind: "entered", scope: "self" },
                        targetRequirement: { type: "player", count: 1 },
                        effects: [
                            {
                                op: "revealUntilMatch",
                                player: { target: 0 },
                                filter: { type: "Land" },
                                match: "graveyard",
                                rest: "graveyard",
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("that player (the damaged player), four land cards: Mirko Vosk, Mind Drinker", () => {
        const text =
            "Flying\nWhenever Mirko Vosk deals combat damage to a player, that player reveals cards from the top of their library until they reveal four land cards, then puts those cards into their graveyard.";
        expect(
            sortKeys(
                compiled(
                    oracleCard({
                        name: "Mirko Vosk, Mind Drinker",
                        manaCost: "{3}{U}{B}",
                        typeLine: "Legendary Creature — Vampire",
                        oracleText: text,
                        power: "2",
                        toughness: "4",
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Mirko Vosk, Mind Drinker",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Vampire"],
                manaCost: { X: 3, U: 1, B: 1 },
                power: 2,
                toughness: 4,
                oracleText: text,
                staticAbilities: ["flying"],
                triggerDescriptors: [
                    {
                        id: "mirko-vosk-mind-drinker-trigger",
                        oracleText: text.slice("Flying\n".length),
                        head: { kind: "combat-damage-to-player" },
                        effects: [
                            {
                                op: "revealUntilMatch",
                                // The player the combat damage was dealt to.
                                player: { ref: "$event.damagedPlayer" },
                                filter: { type: "Land" },
                                matchCount: 4,
                                match: "graveyard",
                                rest: "graveyard",
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("its controller (the destroyed land's), a land card: Destroy the Evidence", () => {
        const text =
            "Destroy target land. Its controller reveals cards from the top of their library until they reveal a land card, then puts those cards into their graveyard.";
        const outcome = compileCard(
            oracleCard({
                name: "Destroy the Evidence",
                manaCost: "{4}{B}",
                typeLine: "Sorcery",
                oracleText: text,
                power: undefined,
                toughness: undefined,
            })
        );
        // The walker is a runtime `ref` the smoke scenario cannot size: the
        // `GOLDEN_FIXTURES` row of this card is what lets it reach `ready`.
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Destroy the Evidence",
                types: ["Sorcery"],
                manaCost: { X: 4, B: 1 },
                oracleText: text,
                effects: [
                    { op: "destroy", target: { target: 0 }, bind: "$that1" },
                    {
                        op: "revealUntilMatch",
                        // CR 608.2h — read off the destroy's snapshot.
                        player: { ref: "$that1.controller" },
                        filter: { type: "Land" },
                        match: "graveyard",
                        rest: "graveyard",
                    },
                ],
                targetRequirement: { type: "Land", count: 1 },
            })
        );
    });

    it("you, a nonland card, all cards revealed this way into your hand: Treasure Hunt", () => {
        const text =
            "Reveal cards from the top of your library until you reveal a nonland card, then put all cards revealed this way into your hand.";
        expect(
            sortKeys(
                compiled(
                    oracleCard({
                        name: "Treasure Hunt",
                        manaCost: "{1}{U}",
                        typeLine: "Sorcery",
                        oracleText: text,
                        power: undefined,
                        toughness: undefined,
                    })
                )
            )
        ).toEqual(
            sortKeys({
                name: "Treasure Hunt",
                types: ["Sorcery"],
                manaCost: { X: 1, U: 1 },
                oracleText: text,
                effects: [
                    {
                        op: "revealUntilMatch",
                        player: "controller",
                        filter: { excludeType: "Land" },
                        match: "hand",
                        rest: "hand",
                    },
                ],
            })
        );
    });
});

describe("revealUntilToZone — refusals (fail-closed)", () => {
    it('an announced X count ("until they reveal X land cards", Mind Grind) is not read', () => {
        expect(
            probe(
                "Each opponent reveals cards from the top of their library until they reveal X land cards, then puts all cards revealed this way into their graveyard."
            )
        ).toBe("unparsed");
    });
    it("a stop condition outside the filter table (a card with the chosen name) is not read", () => {
        expect(
            probe(
                "Target player reveals cards from the top of their library until they reveal a card with the chosen name, then puts those cards into their graveyard."
            )
        ).toBe("unparsed");
    });
    it("a pronoun that disagrees with the subject is not read", () => {
        expect(
            probe(
                "Target player reveals cards from the top of their library until you reveal a land card, then puts those cards into their graveyard."
            )
        ).toBe("unparsed");
    });
    it("the revealed cards on the bottom of the library are not this frame", () => {
        expect(
            probe(
                "Target player reveals cards from the top of their library until they reveal a land card, then puts those cards on the bottom of their library."
            )
        ).toBe("unparsed");
    });
    it('"its controller" with no object acted on before it names no player', () => {
        expect(
            probe(
                "Its controller reveals cards from the top of their library until they reveal a land card, then puts those cards into their graveyard."
            )
        ).toBe("unparsed");
    });
});
