// Issue #11657: add / remove / move undo through the real hook + autosave-like
// re-renders, and the keyboard shortcut's typing guard.
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup, fireEvent, act } from "@testing-library/react";
import { useEffect, useState } from "react";
import type { WorkingDeck } from "~/components/deckbuilder/deckBuilderVariant";
import { useDeckUndo } from "../useDeckUndo";

afterEach(() => cleanup());

const bolt = { cardId: "bolt", cardName: "Lightning Bolt" };
const probe = {} as {
    api: ReturnType<typeof useDeckUndo>;
    deck: WorkingDeck;
};

function Harness() {
    const [deck, setDeck] = useState<WorkingDeck>({
        name: "D",
        format: "modern",
        cards: [],
        sideboard: [],
    });
    const undoApi = useDeckUndo(deck, (u) => setDeck(u));
    useEffect(() => {
        probe.api = undoApi;
        probe.deck = deck;
    });
    return <input data-testid="field" />;
}

describe("useDeckUndo", () => {
    it("reverts add, remove and move, in order", async () => {
        render(<Harness />);
        expect(probe.api.canUndo).toBe(false);
        await act(async () =>
            probe.api.trackedUpdate((d) => ({
                ...d,
                cards: [...d.cards, bolt],
            }))
        );
        await act(async () =>
            probe.api.trackedUpdate((d) => ({
                ...d,
                cards: [],
                sideboard: [bolt],
            }))
        );
        await act(async () =>
            probe.api.trackedUpdate((d) => ({ ...d, sideboard: [] }))
        );
        expect(probe.api.canUndo).toBe(true);
        act(() => probe.api.undo());
        expect(probe.deck.sideboard).toEqual([bolt]);
        act(() => probe.api.undo());
        expect(probe.deck.cards).toEqual([bolt]);
        expect(probe.deck.sideboard).toEqual([]);
        act(() => probe.api.undo());
        expect(probe.deck.cards).toEqual([]);
        expect(probe.api.canUndo).toBe(false);
    });

    it("two edits in one tick (move + pin) are ONE undo step", async () => {
        render(<Harness />);
        await act(async () => {
            probe.api.trackedUpdate((d) => ({ ...d, cards: [bolt] }));
            probe.api.trackedUpdate((d) => ({
                ...d,
                layout: { maindeck: {} } as WorkingDeck["layout"],
            }));
        });
        act(() => probe.api.undo());
        expect(probe.deck.cards).toEqual([]);
        expect(probe.deck.layout).toBeUndefined();
        expect(probe.api.canUndo).toBe(false);
    });

    it("a no-op edit records no step", () => {
        render(<Harness />);
        act(() => probe.api.trackedUpdate((d) => d));
        expect(probe.api.canUndo).toBe(false);
    });

    it("Ctrl+Z undoes; ignored while typing in a field", async () => {
        const { getByTestId } = render(<Harness />);
        act(() =>
            probe.api.trackedUpdate((d) => ({
                ...d,
                cards: [...d.cards, bolt],
            }))
        );
        fireEvent.keyDown(getByTestId("field"), { key: "z", ctrlKey: true });
        expect(probe.deck.cards).toEqual([bolt]);
        fireEvent.keyDown(window, { key: "z", metaKey: true });
        expect(probe.deck.cards).toEqual([]);
    });
});
