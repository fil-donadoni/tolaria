// CR 201.5c — a card's text may name it by a shortened version of its name.
// The normaliser reads that shortening off a legendary name's own shape; this
// file covers the shapes with no comma (`convex/oracle/normalize.ts`,
// `shortNameOf`):
//   - "<Short> the <Epithet>" / "<Short> of <Place>": the capitalised words
//     before the epithet ("Phage" for Phage the Untouchable, "Sidar Jabari"
//     for Sidar Jabari of Zhalfir);
//   - a two-word "<Short> <Epithet>": its first word ("Niv-Mizzet" for
//     Niv-Mizzet Reborn).
//
//  1. GOLDENS — each shape's shortening, substituted in the card's own text.
//  2. WHOLE CARD — Niv-Mizzet Reborn compiles `ready`.
//  3. REFUSALS — the foreign-word neighbours: a name prefix that is a subtype,
//     a title, an article or a keyword is never read as the card.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import {
    normalizeOracleText,
    printedSelfName,
    SELF_MARKER,
    shortNameOf,
} from "../normalize";
import { oracleCard } from "./oracle.fixture";

function lines(card: ReturnType<typeof oracleCard>): readonly string[] {
    const r = normalizeOracleText(card);
    if (!r.ok) throw new Error(r.reason);
    return r.text.lines;
}

const PHAGE = oracleCard({
    name: "Phage the Untouchable",
    manaCost: "{3}{B}{B}{B}{B}",
    typeLine: "Legendary Creature — Avatar Minion",
    oracleText:
        "When Phage enters, if you didn't cast it from your hand, you lose the game.\nWhenever Phage deals combat damage to a creature, destroy that creature. It can't be regenerated.",
});

const SIDAR_JABARI = oracleCard({
    name: "Sidar Jabari of Zhalfir",
    manaCost: "{1}{W}{U}{B}",
    typeLine: "Legendary Creature — Human Knight",
    oracleText:
        "Eminence — Whenever you cast a Knight spell, if Sidar Jabari is in the command zone or on the battlefield, draw a card, then discard a card.\nFlying, first strike\nWhenever Sidar Jabari deals combat damage to a player, return target Knight creature card from your graveyard to the battlefield.",
});

const NIV_MIZZET_TEXT =
    "Flying\nWhen Niv-Mizzet enters, reveal the top ten cards of your library. For each color pair, choose a card that's exactly those colors from among them. Put the chosen cards into your hand and the rest on the bottom of your library in a random order.";

const NIV_MIZZET = oracleCard({
    name: "Niv-Mizzet Reborn",
    manaCost: "{W}{U}{B}{R}{G}",
    typeLine: "Legendary Creature — Dragon Avatar",
    oracleText: NIV_MIZZET_TEXT,
    power: "6",
    toughness: "6",
});

describe("comma-free shortened name — goldens (CR 201.5c)", () => {
    it("<Short> the <Epithet>: Phage the Untouchable is Phage", () => {
        expect(shortNameOf(PHAGE.name, PHAGE.typeLine)).toBe("Phage");
        expect(lines(PHAGE)).toEqual([
            `When ${SELF_MARKER} enters, if you didn't cast it from your hand, you lose the game.`,
            `Whenever ${SELF_MARKER} deals combat damage to a creature, destroy that creature. It can't be regenerated.`,
        ]);
    });

    it("<Short> of <Place>: Sidar Jabari of Zhalfir is Sidar Jabari", () => {
        expect(shortNameOf(SIDAR_JABARI.name, SIDAR_JABARI.typeLine)).toBe(
            "Sidar Jabari"
        );
        const out = lines(SIDAR_JABARI);
        expect(out[0]).toContain(`if ${SELF_MARKER} is in the command zone`);
        expect(out[2]).toContain(`Whenever ${SELF_MARKER} deals combat damage`);
        expect(out.join("\n")).not.toContain("Sidar Jabari");
    });

    it("two-word <Short> <Epithet>: Niv-Mizzet Reborn is Niv-Mizzet", () => {
        expect(shortNameOf(NIV_MIZZET.name, NIV_MIZZET.typeLine)).toBe(
            "Niv-Mizzet"
        );
        expect(lines(NIV_MIZZET)[1]).toMatch(
            new RegExp(`^When ${SELF_MARKER} enters, reveal`)
        );
        expect(printedSelfName(NIV_MIZZET)).toBe("Niv-Mizzet");
    });
});

describe("comma-free shortened name — whole card (CR 201.5c, CR 105.5)", () => {
    it("Niv-Mizzet Reborn compiles ready: its ETB reveals ten and picks one card per color pair", () => {
        const outcome = compileCard(NIV_MIZZET);
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        const trigger = outcome.definition.triggerDescriptors?.[0];
        expect(trigger?.head).toEqual({ kind: "entered", scope: "self" });
        expect(trigger?.oracleText).toBe(NIV_MIZZET_TEXT.split("\n")[1]);
        const op = trigger?.effects?.[0];
        expect(op).toMatchObject({
            op: "revealAndCategorize",
            look: 10,
            reveal: "window",
        });
        expect(
            op?.op === "revealAndCategorize"
                ? (op.categories ?? []).map((c) => c.label)
                : []
        ).toEqual([
            "White and blue",
            "White and black",
            "Blue and black",
            "Blue and red",
            "Black and red",
            "Black and green",
            "Red and green",
            "Red and white",
            "Green and white",
            "Green and blue",
        ]);
    });
});

describe("comma-free shortened name — refusals (CR 201.5c)", () => {
    it.each([
        // a creature type the text uses as one
        [
            "Sliver Gravemother",
            "Legendary Creature — Sliver",
            "Each Sliver creature card in your graveyard has encore {X}, where X is its mana value.",
        ],
        [
            "Dragon Cultist",
            "Legendary Creature — Human Warlock",
            "When Dragon Cultist enters, create a 4/4 red Dragon creature token with flying.",
        ],
        // a keyword with a one-word argument opening its line
        [
            "Space Beleren",
            "Legendary Planeswalker — Jace",
            "Space sculptor\n+1: Draw a card.",
        ],
        // a possessive of the full name leaves the first word before another
        // capitalised word
        [
            "Old Stickfingers",
            "Legendary Creature — Horror",
            "Old Stickfingers's power and toughness are each equal to the number of creature cards in your graveyard.",
        ],
        [
            "Snow Villiers",
            "Legendary Creature — Human Rebel Monk",
            "Vigilance\nSnow Villiers's power is equal to the number of creatures you control.",
        ],
    ])(
        "substitutes no shortened name in %s's text",
        (name, typeLine, oracleText) => {
            const card = oracleCard({ name, typeLine, oracleText });
            const unshortened = oracleCard({
                name,
                typeLine: typeLine.replace("Legendary ", ""),
                oracleText,
            });
            expect(lines(card)).toEqual(lines(unshortened));
        }
    );

    it.each([
        // a title, then a name the text shortens to "<title> <surname>"
        "Captain James T. Kirk",
        "Dr. Beverly Crusher",
        // an article
        "The Everforger",
        // a connector the shapes do not read
        "Shang-Chi and the Ten Rings",
        "Ezio Auditore da Firenze",
    ])("derives no shortening for %s", (name) => {
        expect(shortNameOf(name, "Legendary Creature")).toBe(null);
    });

    it("a non-legendary comma-free name is never shortened", () => {
        expect(shortNameOf("Phage the Untouchable", "Creature")).toBe(null);
        expect(shortNameOf("Niv-Mizzet Reborn", "Creature")).toBe(null);
    });
});
