// Issue #11657: the Constructed deckbuilder's undo stack, pure.
import { describe, it, expect } from "vitest";
import type { WorkingDeck } from "~/components/deckbuilder/deckBuilderVariant";
import {
    DECK_UNDO_LIMIT,
    EMPTY_DECK_UNDO_STACK,
    applyUndoSnapshot,
    deckEditChanged,
    isUndoShortcut,
    popUndo,
    pushUndo,
    snapshotDeck,
} from "../deckUndoStack";

const deck = (over: Partial<WorkingDeck> = {}): WorkingDeck => ({
    name: "D",
    format: "modern",
    cards: [],
    sideboard: [],
    ...over,
});
const bolt = { cardId: "bolt", cardName: "Lightning Bolt" };

describe("deckUndoStack", () => {
    it("pops the newest snapshot first and empties", () => {
        const a = snapshotDeck(deck());
        const b = snapshotDeck(deck({ cards: [bolt] }));
        let s = pushUndo(pushUndo(EMPTY_DECK_UNDO_STACK, a), b);
        const first = popUndo(s);
        expect(first.snapshot).toBe(b);
        s = first.stack;
        expect(popUndo(s).snapshot).toBe(a);
        expect(popUndo(popUndo(s).stack).snapshot).toBeNull();
    });

    it("restores cards, sideboard and layout but keeps name", () => {
        const before = deck({ cards: [bolt] });
        const after = deck({ name: "Renamed", cards: [], sideboard: [bolt] });
        const restored = applyUndoSnapshot(after, snapshotDeck(before));
        expect(restored.cards).toEqual([bolt]);
        expect(restored.sideboard).toEqual([]);
        expect(restored.name).toBe("Renamed");
    });

    it("drops the oldest step past the limit", () => {
        let s = EMPTY_DECK_UNDO_STACK;
        for (let i = 0; i < DECK_UNDO_LIMIT + 5; i++) {
            s = pushUndo(s, snapshotDeck(deck({ name: String(i) })));
        }
        expect(s).toHaveLength(DECK_UNDO_LIMIT);
    });

    it("deckEditChanged ignores metadata-only edits", () => {
        const d = deck();
        expect(deckEditChanged(d, { ...d, name: "x" })).toBe(false);
        expect(deckEditChanged(d, { ...d, cards: [bolt] })).toBe(true);
    });

    it("recognises Ctrl/Cmd+Z only", () => {
        const base = {
            key: "z",
            ctrlKey: false,
            metaKey: false,
            shiftKey: false,
            altKey: false,
        };
        expect(isUndoShortcut({ ...base, ctrlKey: true })).toBe(true);
        expect(isUndoShortcut({ ...base, metaKey: true, key: "Z" })).toBe(true);
        expect(isUndoShortcut(base)).toBe(false);
        expect(isUndoShortcut({ ...base, ctrlKey: true, shiftKey: true })).toBe(
            false
        );
    });
});
