// CR 201.5c — a card's text may name it by a shortened version of its name.
// A legendary name opening with a title ("Dr.", "Captain", "Commander",
// "Lieutenant", "Ensign") and holding a given name before the surname is
// shortened by its text to "<title> <surname>" ("Dr. McCoy" for Dr. Leonard
// "Bones" McCoy, "Captain Kirk" for Captain James T. Kirk)
// (`convex/oracle/normalize.ts`, `shortNameOf`).
//
//  1. GOLDENS — the title seam, substituted in the card's own text.
//  2. WHOLE CARD — Dr. Leonard "Bones" McCoy compiles `ready`.
//  3. REFUSALS — a title the corpus never shortens, a two-word title name.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import {
    normalizeOracleText,
    printedSelfName,
    SELF_MARKER,
    shortNameOf,
} from "../normalize";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function lines(card: ReturnType<typeof oracleCard>): readonly string[] {
    const r = normalizeOracleText(card);
    if (!r.ok) throw new Error(r.reason);
    return r.text.lines;
}

const MCCOY_ETB = "When Dr. McCoy enters, choose one —";
const MCCOY_MODE_1 =
    "Return target non-Doctor permanent card from your graveyard to your hand.";
const MCCOY_MODE_2 =
    "Choose up to one other target creature. When it dies this turn, return that card to the battlefield under its owner's control with a +1/+1 counter on it at the beginning of the next end step.";

const MCCOY = oracleCard({
    name: 'Dr. Leonard "Bones" McCoy',
    manaCost: "{1}{G}{G}",
    typeLine: "Legendary Creature — Human Doctor",
    oracleText: `Flash\n${MCCOY_ETB}\n• ${MCCOY_MODE_1}\n• ${MCCOY_MODE_2}`,
    power: "3",
    toughness: "2",
});

const CRUSHER = oracleCard({
    name: "Dr. Beverly Crusher",
    manaCost: "{2}{W}",
    typeLine: "Legendary Creature — Human Doctor",
    oracleText:
        "If you gaining life causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.\nWhenever you gain life, put a +1/+1 counter on Dr. Crusher.",
});

describe("titled shortened name — goldens (CR 201.5c)", () => {
    it.each([
        ['Dr. Leonard "Bones" McCoy', "Dr. McCoy"],
        ["Captain James T. Kirk", "Captain Kirk"],
        ["Commander Raffi Musiker", "Commander Musiker"],
        ["Lieutenant Hikaru Sulu", "Lieutenant Sulu"],
        ["Ensign Pavel Chekov", "Ensign Chekov"],
    ])("%s is %s", (name, short) => {
        expect(shortNameOf(name, "Legendary Creature — Human")).toBe(short);
    });

    it("Dr. McCoy in the trigger head is the card itself", () => {
        expect(lines(MCCOY)[1]).toBe(
            `When ${SELF_MARKER} enters, choose one —`
        );
        expect(printedSelfName(MCCOY)).toBe("Dr. McCoy");
    });

    it("Dr. Crusher as an effect's object is the card itself", () => {
        expect(lines(CRUSHER)[1]).toBe(
            `Whenever you gain life, put a +1/+1 counter on ${SELF_MARKER}.`
        );
    });
});

describe("titled shortened name — whole card (CR 201.5c, CR 700.2)", () => {
    it('Dr. Leonard "Bones" McCoy compiles ready', () => {
        const outcome = compileCard(MCCOY);
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys(MCCOY_DEFINITION)
        );
    });
});

describe("titled shortened name — refusals (CR 201.5c)", () => {
    it.each([
        // a title the corpus never shortens to "<title> <surname>"
        "King Darien XLVIII",
        "General Leo Cristophe",
        "Lord Jyscal Guado",
    ])("derives no shortening for %s", (name) => {
        expect(shortNameOf(name, "Legendary Creature")).toBe(null);
    });

    it("a non-legendary titled name is never shortened", () => {
        expect(shortNameOf("Captain James T. Kirk", "Creature")).toBe(null);
    });
});

const MCCOY_DEFINITION = {};
