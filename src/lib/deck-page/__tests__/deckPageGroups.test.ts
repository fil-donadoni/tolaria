// The deck page's groups (issue #15161): the deckbuilder's Column Layout
// engine decides where a card lands; this page only orders and titles them.
import { describe, it, expect } from "vitest";
import {
    createColumnLayout,
    resolveColumnLayout,
    type GroupingKind,
} from "@convex/deckLayout";
import { tryGetCardByName } from "@convex/cards/catalogue";
import { deckCardLookup, registryDeckCardShape } from "~/lib/deckCardShape";
import type { DeckCard } from "~/types/game";
import { deckBands } from "../deckPageGroups";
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

const MAIN = [
    ...entries("Forest", 4),
    ...entries("Treetop Village", 2),
    ...entries("Llanowar Elves", 4),
    ...entries("Duress", 3),
    ...entries("Pernicious Deed", 2),
    ...entries("Ornithopter", 1),
];
const SIDE = [...entries("Naturalize", 2), ...entries("Llanowar Elves", 1)];

const model = (cards = MAIN, sideboard = SIDE) =>
    buildDeckPageModel(cards, sideboard, registryDeckCardShape);

const shape = (grouping: GroupingKind, split = false, m = model()) =>
    deckBands(m, grouping, split).map((band) => ({
        band: band.key,
        count: band.count,
        groups: band.groups.map(
            (g) =>
                `${g.title}: ${g.rows.map((r) => `${r.count} ${r.name}`).join(", ")}`
        ),
    }));

describe("deckBands (issue #15161)", () => {
    it("by Mana Value: the ladder, then Lands, then the Sideboard", () => {
        expect(shape("mv")).toEqual([
            {
                band: "all",
                count: 16,
                groups: [
                    "MV 0: 1 Ornithopter",
                    "MV 1: 3 Duress, 4 Llanowar Elves",
                    "MV 3: 2 Pernicious Deed",
                    "Lands: 4 Forest, 2 Treetop Village",
                    "Sideboard: 1 Llanowar Elves, 2 Naturalize",
                ],
            },
        ]);
    });

    it("by Colour: each colour, Multicolour, Colourless, and Lands last", () => {
        const [band] = deckBands(model(), "color", false);
        expect(band.groups.map((g) => [g.title, g.color])).toEqual([
            ["Black", "B"],
            ["Green", "G"],
            ["Multicolour", "M"],
            ["Colourless", "C"],
            ["Lands", undefined],
            ["Sideboard", undefined],
        ]);
    });

    it("by Type: an artifact creature is a creature, Lands last", () => {
        expect(shape("type")[0].groups).toEqual([
            "Creatures: 1 Ornithopter, 4 Llanowar Elves",
            "Sorceries: 3 Duress",
            "Enchantments: 2 Pernicious Deed",
            "Lands: 4 Forest, 2 Treetop Village",
            "Sideboard: 1 Llanowar Elves, 2 Naturalize",
        ]);
    });

    it("ungrouped: one group with the lands at its end, the Sideboard apart", () => {
        expect(shape("none")[0].groups).toEqual([
            "All: 1 Ornithopter, 3 Duress, 4 Llanowar Elves, 2 Pernicious Deed, 4 Forest, 2 Treetop Village",
            "Sideboard: 1 Llanowar Elves, 2 Naturalize",
        ]);
    });

    it("split by Mana Value: empty groups keep their place, so columns line up", () => {
        expect(shape("mv", true)).toEqual([
            {
                band: "creatures",
                count: 5,
                groups: [
                    "MV 0: 1 Ornithopter",
                    "MV 1: 4 Llanowar Elves",
                    "MV 3: ",
                    "Lands: ",
                ],
            },
            {
                band: "others",
                count: 11,
                groups: [
                    "MV 0: ",
                    "MV 1: 3 Duress",
                    "MV 3: 2 Pernicious Deed",
                    "Lands: 4 Forest, 2 Treetop Village",
                    "Sideboard: 1 Llanowar Elves, 2 Naturalize",
                ],
            },
        ]);
    });

    it("split by Type: no empty groups, the Sideboard still whole", () => {
        expect(shape("type", true).map((b) => b.groups)).toEqual([
            ["Creatures: 1 Ornithopter, 4 Llanowar Elves"],
            [
                "Sorceries: 3 Duress",
                "Enchantments: 2 Pernicious Deed",
                "Lands: 4 Forest, 2 Treetop Village",
                "Sideboard: 1 Llanowar Elves, 2 Naturalize",
            ],
        ]);
    });

    it("draws no Sideboard group for a deck without one, and nothing for an empty deck", () => {
        expect(
            shape("mv", false, model(entries("Duress"), []))[0].groups
        ).toEqual(["MV 1: 1 Duress"]);
        expect(shape("color", false, model([], []))[0].groups).toEqual([]);
    });

    it.each(["mv", "color", "type"] as const)(
        "puts every card in the deckbuilder's own column (%s)",
        (grouping) => {
            const lookup = deckCardLookup(registryDeckCardShape, MAIN);
            const builder = new Map(
                resolveColumnLayout<DeckCard>({
                    layout: createColumnLayout({ grouping }),
                    items: MAIN,
                    adapter: {
                        cardId: (c) => c.cardId,
                        pinKey: (c) => c.cardId,
                        tiebreak: () => 0,
                    },
                    lookup,
                }).flatMap((c) =>
                    c.items.map((i) => [i.cardName, c.id] as const)
                )
            );
            const page = new Map(
                deckBands(model(), grouping, false)[0]
                    .groups.filter((g) => g.key !== "side")
                    .flatMap((g) => g.rows.map((r) => [r.name, g.key] as const))
            );
            expect(page.size).toBe(6);
            for (const [name, key] of page) expect(builder.get(name)).toBe(key);
        }
    );

    it("groups an alternate printing by its definition (issue #8387)", () => {
        const m = model(
            [
                {
                    cardId: "aaaaaaaa-0000-4000-8000-000000000001",
                    cardName: "Lightning Bolt",
                },
            ],
            []
        );
        expect(shape("mv", false, m)[0].groups).toEqual([
            "MV 1: 1 Lightning Bolt",
        ]);
    });

    it("keeps a card nothing can describe, in a last group of its own", () => {
        const unknown: DeckCard = {
            cardId: "00000000-0000-4000-8000-000000000000",
            cardName: "Unprinted Thing",
        };
        const m = model([...entries("Duress"), unknown], []);
        expect(shape("mv", false, m)[0].groups).toEqual([
            "MV 1: 1 Duress",
            "Other: 1 Unprinted Thing",
        ]);
        expect(m.size).toBe(2);
        expect(m.spellCount).toBe(1);
    });

    describe("the player's own Columns (issue #15196)", () => {
        const elf = entries("Llanowar Elves")[0].cardId;
        const own = {
            manualColumns: [
                { id: "custom:combo", label: "Combo" },
                { id: "custom:maybe", label: "Maybe" },
            ],
            pins: { [elf]: { custom: "custom:combo" } },
        };
        const titles = (split: boolean) =>
            deckBands(model(), "mv", split, own).map((b) => ({
                count: b.count,
                groups: b.groups.map(
                    (g) => `${g.title}: ${g.rows.map((r) => r.name).join()}`
                ),
            }));

        it("come after every generated group, pinned cards inside, and stay while empty", () => {
            expect(titles(false)[0].groups).toEqual([
                "MV 0: Ornithopter",
                "MV 1: Duress",
                "MV 3: Pernicious Deed",
                "Lands: Forest,Treetop Village",
                "Combo: Llanowar Elves",
                "Maybe: ",
                "Sideboard: Llanowar Elves,Naturalize",
            ]);
        });

        it("are not cut by Split creatures, whose counts still see their cards", () => {
            const [creatures, others] = titles(true);
            expect(creatures.count).toBe(5);
            expect(others.count).toBe(11);
            expect(creatures.groups.join()).not.toContain("Combo");
            expect(others.groups).toContain("Combo: Llanowar Elves");
        });
    });
});
