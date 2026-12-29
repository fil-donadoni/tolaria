// The deck page's numbers (issue #15161).
import { describe, it, expect } from "vitest";
import { tryGetCardByName } from "@convex/cards/catalogue";
import { catalogueRowShape, registryDeckCardShape } from "~/lib/deckCardShape";
import type { FullCatalogueRow } from "~/lib/fullCatalogue";
import type { DeckCard } from "~/types/game";
import { groupDeckRows } from "../deckPageGroups";
import { buildDeckPageModel } from "../deckPageModel";

function entries(name: string, copies = 1): DeckCard[] {
    const def = tryGetCardByName(name);
    if (!def) throw new Error(`no such card: ${name}`);
    return Array.from({ length: copies }, () => ({
        cardId: def.id,
        cardName: name,
        definitionId: def.id,
    }));
}
const model = (cards: DeckCard[]) =>
    buildDeckPageModel(cards, [], registryDeckCardShape);

describe("buildDeckPageModel (issue #15161)", () => {
    it("counts mana symbols, not cards: {U}{U} at four copies is eight", () => {
        const { mana } = model([
            ...entries("Counterspell", 4),
            ...entries("Island", 3),
        ]);
        expect(mana.map((m) => [m.color, m.pips, m.sources])).toEqual([
            ["U", 8, 3],
        ]);
    });

    it("a hybrid symbol counts for both its colours", () => {
        const { mana } = model(entries("Kitchen Finks", 2));
        // {1}{G/W}{G/W}: two hybrid symbols a copy.
        expect(mana.map((m) => [m.color, m.pips])).toEqual([
            ["W", 4],
            ["G", 4],
        ]);
    });

    it("leaves lands out of the curve and the averages", () => {
        const m = model([
            ...entries("Duress", 2),
            ...entries("Pernicious Deed", 1),
            ...entries("Forest", 5),
        ]);
        expect(m.buckets.map((b) => b.count)).toEqual([0, 2, 0, 1, 0, 0, 0, 0]);
        expect(m.totalValue).toBe(5);
        expect(m.average).toBeCloseTo(5 / 3);
        expect([m.size, m.spellCount, m.landCount]).toEqual([8, 3, 5]);
    });

    it("an empty deck and a deck with no coloured cost have numbers, not NaN", () => {
        expect(model([]).average).toBe(0);
        expect(model(entries("Ornithopter", 4)).mana).toEqual([]);
    });

    it("a card only the catalogue knows joins the curve but no symbol count", () => {
        const row = {
            printId: "11111111-1111-4111-8111-111111111111",
            name: "Tabletop Only",
            typeLine: "Creature — Bear",
            cmc: 4,
            colourIdentity: "G",
        } as FullCatalogueRow;
        const m = buildDeckPageModel(
            [{ cardId: row.printId, cardName: row.name }],
            [],
            () => catalogueRowShape(row)
        );
        expect(m.buckets[4].count).toBe(1);
        expect(m.main[0].name).toBe("Tabletop Only");
        expect(
            groupDeckRows(m.main, "color", m.lookup).map((g) => g.color)
        ).toEqual(["G"]);
        expect(m.mana).toEqual([]);
    });
});
