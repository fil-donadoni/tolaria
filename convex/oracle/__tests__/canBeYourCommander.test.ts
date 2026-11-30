// "<self> can be your commander." — a deck-construction ability (CR 903.3a)
// that functions before the game begins (CR 113.6n), declared on the card as
// `deckConstructionAbility` (issue #9941). No game this engine plays builds a
// Commander deck, so the ability is inert by the rule — but it is KEPT, never
// dropped as text.
//
// Every corpus card printing the line (Feroz, Dyfed, Minsc & Boo, …) pairs it
// with another line the grammar does not read yet, so none is `ready` from
// this rule alone and no whole-card golden over a real card exists:
//
//  1. GOLDEN — Feroz, Ulgrotha's Warden's printed line, compiled whole on the
//     card's own name, type line and loyalty with nothing else; and the real
//     cards' full rows, whose gaps no longer name the line.
//  2. REFUSALS — the riders ("If it is, …", an ability-word pairing), another
//     object's name, and a second declaration on one card stay unparsed.

import { describe, expect, it } from "vitest";
import { getDefinition } from "../../cards/index";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { staticSlot } from "../grammar/slots/staticSlot";
import { SELF_MARKER } from "../normalize";
import { oracleCard, parseContext } from "./oracle.fixture";

const FEROZ_LINE = "Feroz, Ulgrotha's Warden can be your commander.";

function planeswalker(
    name: string,
    manaCost: string,
    subtype: string,
    loyalty: string,
    oracleText: string
) {
    return oracleCard({
        name,
        manaCost,
        typeLine: `Legendary Planeswalker — ${subtype}`,
        oracleText,
        power: undefined,
        toughness: undefined,
        loyalty,
    });
}

/** Feroz, Ulgrotha's Warden — the corpus row (oracleId 724bcd6b-…). */
const FEROZ_TEXT =
    "+2: Create two 1/1 blue Bird creature tokens with flying.\n0: Draw a card. You may put a permanent card with mana value 4 or less from your hand onto the battlefield.\n−7: Create a Feroz's Ban token. (It's a {6} artifact with \"Creature spells cost {2} more to cast.\")\nFeroz, Ulgrotha's Warden can be your commander.";

/** Dyfed, the Guiding Hand — the corpus row (oracleId ab23a9e4-…). */
const DYFED_TEXT =
    "+1: Create two tapped Powerstone tokens. (They're artifacts with \"{T}: Add {C}. This mana can't be spent to cast a nonartifact spell.\")\n−X: Untap X target artifacts.\n−6: Search your library for an artifact card, put it onto the battlefield, then shuffle.\nDyfed, the Guiding Hand can be your commander.";

function gapLines(card: ReturnType<typeof oracleCard>): string[] {
    const outcome = compileCard(card);
    return outcome.state === "unparsed"
        ? outcome.gaps.map((g) => g.fragment)
        : [];
}

describe("can be your commander — golden (CR 903.3a)", () => {
    it("Feroz's line, on the card's own name, declares the deck-construction ability", () => {
        const outcome = compileCard(
            planeswalker(
                "Feroz, Ulgrotha's Warden",
                "{3}{G}{W}{U}",
                "Feroz",
                "5",
                FEROZ_LINE
            )
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Feroz, Ulgrotha's Warden",
                types: ["Planeswalker"],
                subtypes: ["Feroz"],
                supertypes: ["Legendary"],
                manaCost: { X: 3, G: 1, W: 1, U: 1 },
                loyalty: 5,
                oracleText: FEROZ_LINE,
                deckConstructionAbility: "can-be-your-commander",
            })
        );
    });

    it("the real rows no longer refuse the line — Feroz and Dyfed keep only their other gaps", () => {
        for (const [name, cost, subtype, loyalty, text] of [
            [
                "Feroz, Ulgrotha's Warden",
                "{3}{G}{W}{U}",
                "Feroz",
                "5",
                FEROZ_TEXT,
            ],
            ["Dyfed, the Guiding Hand", "{3}{U}{U}", "Dyfed", "4", DYFED_TEXT],
        ] as const) {
            const gaps = gapLines(
                planeswalker(name, cost, subtype, loyalty, text)
            );
            expect(gaps.length, `${name} keeps its other gap`).toBeGreaterThan(
                0
            );
            expect(
                gaps.filter((g) => g.includes("can be your commander"))
            ).toEqual([]);
        }
    });

    it("the hand-written Minsc & Boo declares what the line lowers to", () => {
        const parsed = staticSlot.run(
            `${SELF_MARKER} can be your commander.`,
            parseContext()
        );
        expect(parsed.ok).toBe(true);
        if (parsed.ok)
            expect(parsed.value).toEqual({
                kind: "static",
                clause: { kind: "can-be-your-commander" },
            });
        // Minsc & Boo, Timeless Heroes — CLB printing.
        expect(
            getDefinition("928036c9-11b8-493e-b9f2-8fbd3487cd19")
                .deckConstructionAbility
        ).toBe("can-be-your-commander");
    });
});

describe("can be your commander — refusals (fail-closed neighbours)", () => {
    const refused = [
        // A rider adds a second commander or widens the deck: another ability.
        `${SELF_MARKER} can be your commander. If it is, Jimothy is also your commander.`,
        `${SELF_MARKER} can be your commander. If it is, your deck can contain any basic land cards and cards of any color identity that can create Food tokens.`,
        `Dinobots — ${SELF_MARKER} can be your commander. If she is, a Huatli card can also be your commander.`,
        // Another object, not this card.
        "Jimothy can be your commander.",
        "Any nonlegendary creature can be your commander.",
        // The negation is not the ability.
        `${SELF_MARKER} can't be your commander.`,
    ];
    for (const line of refused)
        it(`refuses "${line}"`, () => {
            expect(staticSlot.run(line, parseContext()).ok).toBe(false);
        });

    it("refuses a second declaration on one card (one slot)", () => {
        const outcome = compileCard(
            planeswalker(
                "Feroz, Ulgrotha's Warden",
                "{3}{G}{W}{U}",
                "Feroz",
                "5",
                `${FEROZ_LINE}\n${FEROZ_LINE}`
            )
        );
        expect(outcome.state).toBe("unparsed");
    });
});
