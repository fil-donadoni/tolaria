// What a permanent is worth once on the battlefield, for the `cheat` payoff
// (ADR 0192, Amendment III): its body, keywords and abilities, never its mana
// value. Each card is one shape of the reading.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../../../cards";
import { WORTH_CHEATING_BODY } from "../../../../cards/capabilityRegistry";
import { capabilitiesOf } from "../derive";
import { strengthInPlay } from "../rules/strength";

const card = (name: string) => getDefinition(getCardByName(name).id);

const points = (name: string) => strengthInPlay(card(name)).points;
const pays = (name: string) =>
    capabilitiesOf(card(name)).meets.some((goal) => goal.startsWith("cheat."));

describe("strength in play (ADR 0192, Amendment III)", () => {
    it("is one for the reference body, whatever it costs", () => {
        expect(card("Hill Giant")).toMatchObject(WORTH_CHEATING_BODY);
        expect(points("Hill Giant")).toBe(1);
        // A 3/3 for five mana and a 3/3 for four.
        expect(points("Coal Golem")).toBe(1);
    });

    it("counts what a creature does on entering: Snapcaster Mage is no plain 2/1", () => {
        expect(points("Snapcaster Mage")).toBeGreaterThan(1);
        expect(points("Eternal Witness")).toBeGreaterThan(1);
        expect(points("Elvish Archers")).toBeLessThan(1);
    });

    it("grows with the body and what it does: a cheap strong card over a dear weak one", () => {
        expect(points("Rotting Regisaur")).toBeGreaterThan(
            points("Hill Giant")
        );
        expect(points("Barrowgoyf")).toBeGreaterThan(points("Hill Giant"));
        expect(points("Griselbrand")).toBeGreaterThan(points("Serra Angel"));
        expect(points("Archon of Cruelty")).toBeGreaterThan(
            points("Serra Angel")
        );
    });

    // The owner's own comparisons (2026-12-17): the measure is checked on
    // pairs, stronger first, and not on a sample of cards to judge.
    for (const [stronger, weaker] of [
        ["Ragavan, Nimble Pilferer", "Hill Giant"],
        ["Barrowgoyf", "Hill Giant"],
        ["Snapcaster Mage", "Hill Giant"],
        ["Snapcaster Mage", "Grizzly Bears"],
        ["Tireless Tracker", "Hill Giant"],
        ["Griselbrand", "Barrowgoyf"],
        ["Hill Giant", "Civic Gardener"],
    ]) {
        it(`${stronger} is worth more than ${weaker}`, () => {
            expect(points(stronger)).toBeGreaterThan(points(weaker));
        });
    }

    // A utility creature's abilities are part of its strength (issue
    // #13231): a protective grant, an Equipment put from hand.
    for (const [stronger, weaker] of [
        ["Mother of Runes", "Hill Giant"],
        ["Stoneforge Mystic", "Grizzly Bears"],
    ]) {
        it(`${stronger} is worth more than ${weaker}`, () => {
            expect(points(stronger)).toBeGreaterThan(points(weaker));
        });
    }

    it("a strong card pays off only when cheating it in saves mana (CR 202.3)", () => {
        expect(pays("Barrowgoyf")).toBe(true);
        expect(points("Phyrexian Dreadnought")).toBeGreaterThan(1);
        for (const name of [
            "Ragavan, Nimble Pilferer",
            "Phyrexian Dreadnought",
            "Nethergoyf",
        ])
            expect([name, pays(name)]).toEqual([name, false]);
    });

    it("a card that can spend itself is worth the better of the two", () => {
        // A 2/2, or one enchantment destroyed: not both.
        expect(points("Kami of Ancient Law")).toBeLessThan(1);
        // What these do by being spent is worth more than a 3/3.
        expect(pays("Memory Jar")).toBe(true);
        expect(pays("Mindslaver")).toBe(true);
        // What this one does has no price: unread, so let in.
        expect(pays("Jester's Cap")).toBe(true);
    });

    it("caps what an ability is worth: winning the game does not drown the column", () => {
        expect(points("Epic Struggle")).toBeLessThan(points("Griselbrand"));
    });

    it("says when it cannot read the card whole, and the card pays off all the same", () => {
        for (const name of [
            // A size counted in play (CR 604.3), a copy, an engine written as
            // code, an ability no value is known for, a tax.
            "Lhurgoyf",
            "Clone",
            "Necropotence",
            "Trinisphere",
            "Umezawa's Jitte",
            "Clockwork Beast",
            "Thalia, Guardian of Thraben",
        ]) {
            expect([name, strengthInPlay(card(name)).whole]).toEqual([
                name,
                false,
            ]);
            expect([name, pays(name)]).toEqual([name, true]);
        }
    });

    it("leaves out a weak body, dear or cheap", () => {
        for (const name of [
            "Civic Gardener",
            "Bloodlust Inciter",
            "Coal Golem",
            "Hill Giant",
            "Grizzly Bears",
            // Enters with X counters, and no X was paid (CR 107.3m).
            "Walking Ballista",
            // Gone as it enters, unless it escaped.
            "Uro, Titan of Nature's Wrath",
            // Mana, and nothing else; mana and a card, once.
            "Sol Ring",
            "Gruul Cluestone",
            // Its static bonus, read as its own, makes it a 2/3.
            "Kird Ape",
            // A bonus for a host it enters without.
            "Spidersilk Net",
            "Cartouche of Knowledge",
        ])
            expect([name, pays(name)]).toEqual([name, false]);
    });
});
