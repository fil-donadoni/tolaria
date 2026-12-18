// How much an enabler gives (ADR 0192 Amendment I, point 6), on real
// catalogue definitions: for each `in-graveyard` variant a card enables, the
// cards it moves (a literal count), whether its controller chooses them, and
// whether it does it again — and the counts computed in play, named unread.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../../../cards";
import {
    CAPABILITY_FAMILIES,
    goalMeetingSide,
} from "../../../../cards/capabilityRegistry";
import type { ExpandedCardDefinition } from "../../../../cards/types";
import { capabilitiesOf } from "../derive";

const card = (name: string): ExpandedCardDefinition =>
    getDefinition(getCardByName(name).id);

/** The quantities `name` enables `goal` with, or undefined when it does not
 *  enable it. */
function quantitiesOf(name: string, goal: string) {
    const derived = capabilitiesOf(card(name));
    const at = derived.meets.indexOf(goal);
    return at < 0 ? undefined : derived.quantities[at];
}

/** The sites of `name` the in-graveyard enabler rule reports unread. */
function unreadSites(name: string): string[] {
    return capabilitiesOf(card(name))
        .unread.filter(
            (shape) =>
                shape.family === "in-graveyard" && shape.relation === "enabler"
        )
        .map((shape) => shape.site);
}

describe("in-graveyard enabler quantities (ADR 0192 Amendment I, point 6)", () => {
    it("counts the cards one means moves, read as a literal (CR 701.17a, 701.9a)", () => {
        const cards = (name: string, goal: string) =>
            quantitiesOf(name, goal)?.cards;
        // Mills two; discards two; three creature cards searched up.
        expect(cards("Thought Scour", "in-graveyard.land")).toBe(2);
        expect(cards("Faithless Looting", "in-graveyard.land")).toBe(2);
        expect(cards("Buried Alive", "in-graveyard.creature")).toBe(3);
        // Looks at four, keeps one: the other three go.
        expect(cards("Satyr Wayfinder", "in-graveyard.land")).toBe(3);
        // A card spending itself moves one: itself.
        expect(cards("Polluted Delta", "in-graveyard.land")).toBe(1);
    });

    it("is chosen when its controller picks the cards, unchosen off the top of the library", () => {
        const chosen = (name: string) =>
            quantitiesOf(name, "in-graveyard.land")?.chosen;
        expect(chosen("Entomb")).toBe(1);
        expect(chosen("Faithless Looting")).toBe(1);
        expect(chosen("Polluted Delta")).toBe(1);
        expect(chosen("Thought Scour")).toBe(0);
        expect(chosen("Satyr Wayfinder")).toBe(0);
    });

    it("is repeatable for an ability that stays, once for a spell or a card that spends itself", () => {
        const repeatable = (name: string, goal = "in-graveyard.land") =>
            quantitiesOf(name, goal)?.repeatable;
        expect(repeatable("Bazaar of Baghdad")).toBe(1);
        expect(
            repeatable("Survival of the Fittest", "in-graveyard.creature")
        ).toBe(1);
        expect(repeatable("Liliana of the Veil")).toBe(1);
        expect(repeatable("Entomb")).toBe(0);
        // A fetch land sacrifices itself (CR 701.21a).
        expect(repeatable("Polluted Delta")).toBe(0);
        // Its trigger fires on its own arrival and its own death.
        expect(repeatable("Stitcher's Supplier")).toBe(0);
    });

    it("any number, as many as its controller picks, counts no card", () => {
        // "Sacrifice any number of lands" is written as the largest safe
        // count: read literally it would add past the safe integers in a
        // vector and the Playbook service refuses the entry.
        expect(quantitiesOf("Scapeshift", "in-graveyard.land")?.cards).toBe(0);
        for (const name of ["Genesis Device", "Iname, Death Aspect"]) {
            for (const quantity of capabilitiesOf(card(name)).quantities) {
                expect(quantity?.cards ?? 0).toBeLessThan(1000);
            }
        }
        expect(quantitiesOf("Scapeshift", "in-graveyard.land")?.chosen).toBe(1);
        expect(unreadSites("Scapeshift")).toEqual(["spell"]);
    });

    it("a count computed in play tags the card, counts no card and is named unread", () => {
        // A whole hand (CR 701.9a), every land, a reveal until a card is found.
        expect(quantitiesOf("Wheel of Fortune", "in-graveyard.land")).toEqual({
            cards: 0,
            chosen: 0,
            repeatable: 0,
        });
        expect(unreadSites("Wheel of Fortune")).toEqual(["spell"]);
        expect(quantitiesOf("Armageddon", "in-graveyard.land")?.cards).toBe(0);
        expect(unreadSites("Armageddon")).toEqual(["spell"]);
        expect(quantitiesOf("Hermit Druid", "in-graveyard.land")?.cards).toBe(
            0
        );
        expect(unreadSites("Hermit Druid")).toEqual(["activatedAbilities[0]"]);
        // Its hand is discarded as a cost; only the artifact itself is a
        // literal count, and an artifact is no land.
        expect(quantitiesOf("Lion's Eye Diamond", "in-graveyard.land")).toEqual(
            {
                cards: 0,
                chosen: 0,
                repeatable: 0,
            }
        );
        expect(unreadSites("Lion's Eye Diamond")).toEqual([
            "activatedAbilities[0]",
        ]);
        // A literal count reports nothing.
        expect(unreadSites("Thought Scour")).toEqual([]);
    });

    it("a meeting card carries quantities exactly when its family reads them, on its enabler side", () => {
        for (const family of CAPABILITY_FAMILIES) {
            if (family.quantities.length === 0) continue;
            expect(goalMeetingSide(family.id), family.id).toBe("enabler");
        }
        for (const name of ["Entomb", "Exploration", "Griselbrand"]) {
            const derived = capabilitiesOf(card(name));
            derived.meets.forEach((goal, i) => {
                const reads = goal.startsWith("in-graveyard");
                expect(derived.quantities[i] !== null, `${name}: ${goal}`).toBe(
                    reads
                );
            });
        }
    });
});
