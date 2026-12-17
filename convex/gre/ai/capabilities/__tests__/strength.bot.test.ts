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

    it("says when it cannot read the card whole, and the card pays off all the same", () => {
        for (const name of [
            // A size counted in play (CR 604.3), a copy, an engine written as
            // code, an ability no value is known for, a tax.
            "Nethergoyf",
            "Vesuvan Doppelganger",
            "Necropotence",
            "Trinisphere",
            "Umezawa's Jitte",
            "Stoneforge Mystic",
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
            "Fire Sages",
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
