// Issue #15196: what the Constructed deck editor does to a deck.
import { describe, expect, it } from "vitest";
import type { WorkingDeck } from "~/components/deckbuilder/deckBuilderVariant";
import {
    addCopies,
    moveCopy,
    removeCopy,
    replaceCards,
    reprintCopies,
} from "../deckEdits";
import { applyUndoSnapshot, snapshotDeck } from "../deckUndoStack";

const bolt = { cardId: "bolt-a", cardName: "Lightning Bolt" };
const boltB = { cardId: "bolt-b", cardName: "Lightning Bolt" };
const angel = { cardId: "angel", cardName: "Serra Angel" };
const deck = (over: Partial<WorkingDeck> = {}): WorkingDeck => ({
    name: "D",
    format: "freeform",
    cards: [],
    sideboard: [],
    ...over,
});
const ids = (cards: readonly { cardId: string }[]) =>
    cards.map((c) => c.cardId);

describe("copies", () => {
    it("adds like the copies already there, mark included", () => {
        const own = { ...bolt, printChosen: true as const };
        const next = addCopies(deck({ cards: [own] }), bolt, "side", 2);
        expect(next.sideboard).toEqual([own, own]);
    });

    it("counts two printings of a card apart", () => {
        const both = deck({ cards: [bolt, boltB, bolt] });
        expect(ids(removeCopy(both, "bolt-a", "main").cards)).toEqual([
            "bolt-a",
            "bolt-b",
        ]);
        const moved = moveCopy(both, "bolt-b", "main");
        expect(ids(moved.cards)).toEqual(["bolt-a", "bolt-a"]);
        expect(ids(moved.sideboard)).toEqual(["bolt-b"]);
    });

    it("gives the same deck back when there is no copy to act on", () => {
        const d = deck({ cards: [bolt] });
        expect(removeCopy(d, "bolt-a", "side")).toBe(d);
        expect(moveCopy(d, "bolt-a", "side")).toBe(d);
    });
});

describe("reprintCopies", () => {
    const layout = {
        maindeck: {
            manualColumns: [],
            removedColumnIds: [],
            pins: { "bolt-a": { mv: "mv:3" } },
        },
    };

    it("carries the deck art and the Card Pin to the new printing", () => {
        const d = deck({
            cards: [angel, bolt],
            sideboard: [bolt],
            featuredCardId: "bolt-a",
            layout: layout as never,
        });
        const next = reprintCopies(d, new Set(["bolt-a"]), {
            printId: "bolt-b",
            chosen: true,
        });
        expect(next.cards[1]).toEqual({ ...boltB, printChosen: true });
        expect(next.sideboard[0]).toEqual({ ...boltB, printChosen: true });
        expect(next.featuredCardId).toBe("bolt-b");
        expect(next.layout?.maindeck?.pins).toEqual({
            "bolt-b": { mv: "mv:3" },
        });
        // Undoing it brings the art back with its card.
        expect(applyUndoSnapshot(next, snapshotDeck(d))).toEqual(d);
    });

    it("carries the art the deck was opened with", () => {
        const d = deck({ cards: [angel, bolt] });
        const next = reprintCopies(d, new Set(["bolt-a"]), {
            printId: "bolt-b",
            chosen: true,
            openedArt: "bolt-a",
        });
        expect(next.featuredCardId).toBe("bolt-b");
    });

    it("clears the mark when the deck follows the user's printing again", () => {
        const d = deck({ cards: [{ ...bolt, printChosen: true }] });
        const back = { printId: "bolt-a", chosen: false };
        const next = reprintCopies(d, new Set(["bolt-a"]), back);
        expect(next.cards).toEqual([bolt]);
        expect(reprintCopies(next, new Set(["bolt-a"]), back)).toBe(next);
    });
});

describe("replaceCards", () => {
    it("keeps the printing of every card that stays", () => {
        const chosen = { ...boltB, printChosen: true as const };
        const d = deck({
            cards: [bolt, bolt, chosen, chosen],
            sideboard: [angel],
        });
        const plain = { cardId: "bolt-default", cardName: "Lightning Bolt" };
        const next = replaceCards(d, {
            cards: [plain, plain, plain, plain, plain],
            sideboard: [
                { cardId: "angel-default", cardName: "Serra Angel" },
                { cardId: "new", cardName: "Shock" },
            ],
        });
        expect(ids(next.cards)).toEqual([
            "bolt-a",
            "bolt-a",
            "bolt-b",
            "bolt-b",
            "bolt-a",
        ]);
        expect(next.cards[2].printChosen).toBe(true);
        expect(ids(next.sideboard)).toEqual(["angel", "new"]);
    });

    it("follows a card to the other zone", () => {
        const next = replaceCards(deck({ cards: [boltB] }), {
            cards: [],
            sideboard: [bolt],
        });
        expect(ids(next.cards)).toEqual([]);
        expect(ids(next.sideboard)).toEqual(["bolt-b"]);
    });
});
