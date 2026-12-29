// A new deck, from nothing to its saved page, and how it survives until then
// (issue #15196).
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    button,
    copies,
    counts,
    enter,
    mountEditor,
    openSearch,
    quickAdd,
    resetEditor,
    result,
    showAs,
    tile,
} from "./editorHarness";

vi.mock("convex/react", () => import("./convexReactStub"));

const realWidth = window.innerWidth;
beforeEach(resetEditor);
afterEach(() => {
    window.innerWidth = realWidth;
});

const LIST = "4 Lightning Bolt\n56 Mountain\n\nSideboard\n2 Counterspell";
const ways: Record<string, () => Promise<void>> = {
    "quick add": async () => {
        fireEvent.click(button(/^Type a card/));
        expect(document.activeElement).toBe(quickAdd());
        enter(quickAdd(), "4 lightning bolt");
        enter(quickAdd(), "56 mountain");
        enter(quickAdd(), "2 counterspell", { shiftKey: true });
    },
    search: async () => {
        fireEvent.click(button(/^Search every card/));
        fireEvent.change(await screen.findByLabelText("Search cards"), {
            target: { value: "lightning bolt" },
        });
        await result("Lightning Bolt");
        for (let i = 0; i < 4; i++)
            fireEvent.click(
                screen.getAllByRole("button", {
                    name: "Add one Lightning Bolt",
                })[0]
            );
        enter(quickAdd(), "56 mountain");
        enter(quickAdd(), "2 counterspell", { shiftKey: true });
    },
    "a pasted list": async () => {
        fireEvent.click(button(/^Paste a list/));
        fireEvent.change(screen.getByLabelText("Decklist"), {
            target: { value: LIST },
        });
        fireEvent.click(
            await screen.findByRole("button", { name: "Add these cards" })
        );
        await waitFor(() => expect(tile("Lightning Bolt")).toBeTruthy());
    },
};

describe.each(["premodern", "freeform"] as const)("a new %s deck", (format) => {
    it.each(Object.keys(ways))("is built by %s and saved", async (way) => {
        const { sinks, onClose } = mountEditor(null, { defaultFormat: format });
        await ways[way]();
        expect(counts()).toEqual({ main: 60, side: 2 });
        // Nothing reaches the server before Save.
        expect(sinks.user.create).not.toHaveBeenCalled();
        fireEvent.click(
            screen.getByRole("button", { name: "Save", hidden: true })
        );
        await waitFor(() => expect(onClose).toHaveBeenCalledWith("deck-1"));
        expect(sinks.user.create).toHaveBeenCalledTimes(1);
        expect(sinks.user.create.mock.calls[0][0]).toMatchObject({ format });
        expect(sinks.user.create.mock.calls[0][0].cards).toHaveLength(60);
    });
});

describe("an unsaved deck", () => {
    const start = () => {
        const view = mountEditor(null, { defaultFormat: "premodern" });
        fireEvent.change(screen.getByLabelText("Deck name"), {
            target: { value: "Red" },
        });
        enter(quickAdd(), "4 lightning bolt");
        return view;
    };
    const asked = () => screen.queryByText("Continue your unsaved deck?");

    it("asks when come back to; Continue goes on with it", async () => {
        start().unmount();
        mountEditor(null);
        expect(asked()).toBeTruthy();
        expect(screen.getAllByText("Red · Premodern · 4 cards")).not.toEqual(
            []
        );
        fireEvent.click(button("Continue"));
        await waitFor(() => expect(asked()).toBeNull());
        expect(counts().main).toBe(4);
        expect(screen.getByLabelText("Deck name")).toHaveProperty(
            "value",
            "Red"
        );
    });

    it("Escape keeps it, Start over drops it for good", async () => {
        start().unmount();
        const second = mountEditor(null);
        fireEvent.keyDown(asked()!, { key: "Escape" });
        await waitFor(() => expect(asked()).toBeNull());
        expect(counts().main).toBe(4);
        second.unmount();
        const third = mountEditor(null);
        fireEvent.click(button("Start over"));
        await waitFor(() => expect(asked()).toBeNull());
        expect(counts().main).toBe(0);
        third.unmount();
        mountEditor(null);
        expect(asked()).toBeNull();
        expect(counts().main).toBe(0);
    });

    it("a refresh gives it back at once, with no question", () => {
        start();
        // A refresh runs no cleanup: the page is still mounted when it goes.
        mountEditor(null);
        expect(asked()).toBeNull();
        expect(
            screen
                .getAllByLabelText("Deck name")
                .map((el) => (el as HTMLInputElement).value)
        ).toEqual(["Red", "Red"]);
    });

    it("without cards asks nothing", () => {
        const { unmount } = mountEditor(null);
        fireEvent.change(screen.getByLabelText("Deck name"), {
            target: { value: "Empty" },
        });
        unmount();
        mountEditor(null);
        expect(asked()).toBeNull();
    });

    it("stays on the device when its save fails, and goes once it succeeds", async () => {
        const { sinks, onClose, unmount } = start();
        sinks.user.create.mockRejectedValueOnce(new Error("no"));
        fireEvent.click(button("Save"));
        await screen.findByRole("alert");
        unmount();
        const again = mountEditor(null);
        expect(asked()).toBeTruthy();
        fireEvent.click(button("Continue"));
        fireEvent.click(
            screen.getByRole("button", { name: "Save", hidden: true })
        );
        await waitFor(() =>
            expect(again.onClose).toHaveBeenCalledWith("deck-1")
        );
        expect(onClose).not.toHaveBeenCalled();
        again.unmount();
        mountEditor(null);
        expect(asked()).toBeNull();
    });

    it("keeps what is added while the first save is on its way", async () => {
        const { sinks, onClose, unmount } = start();
        let arrive = (_id: string) => {};
        sinks.user.create.mockReturnValue(
            new Promise((resolve) => (arrive = resolve))
        );
        fireEvent.click(button("Save"));
        enter(quickAdd(), "3 serra angel");
        arrive("deck-1");
        await waitFor(() => expect(onClose).toHaveBeenCalledWith("deck-1"));
        unmount();
        await waitFor(() => expect(sinks.user.update).toHaveBeenCalled());
        expect(sinks.user.create).toHaveBeenCalledTimes(1);
        const [id, deck] = sinks.user.update.mock.calls.at(-1)!;
        expect(id).toBe("deck-1");
        expect(deck.cards).toHaveLength(7);
    });

    it("keeps it when the page is left before that save arrives", async () => {
        const { sinks, unmount } = start();
        let arrive = (_id: string) => {};
        sinks.user.create.mockReturnValue(
            new Promise((resolve) => (arrive = resolve))
        );
        fireEvent.click(button("Save"));
        enter(quickAdd(), "3 serra angel");
        unmount();
        arrive("deck-1");
        await waitFor(() => expect(sinks.user.update).toHaveBeenCalled());
        expect(sinks.user.update.mock.calls[0][1].cards).toHaveLength(7);
        expect(sinks.user.create).toHaveBeenCalledTimes(1);
    });

    it("is one per kind: a preset's is not a deck's", () => {
        start().unmount();
        mountEditor(null, { kind: "preset" });
        expect(asked()).toBeNull();
    });

    it("an existing deck neither reads nor touches it", () => {
        start().unmount();
        const before = JSON.stringify({ ...localStorage });
        mountEditor({ cards: copies("Serra Angel", 1) });
        expect(asked()).toBeNull();
        fireEvent.click(button("Add one Serra Angel"));
        const draft = (all: string) =>
            Object.entries(JSON.parse(all)).filter(([k]) =>
                k.includes("newDeckDraft")
            );
        expect(draft(JSON.stringify({ ...localStorage }))).toEqual(
            draft(before)
        );
    });
});

describe("an empty new deck", () => {
    it("saves nothing and goes back to the lobby", async () => {
        const { sinks, onClose } = mountEditor(null);
        fireEvent.click(button("Save"));
        await waitFor(() => expect(onClose).toHaveBeenCalledWith(null));
        expect(sinks.user.create).not.toHaveBeenCalled();
    });

    it("falls back from a Format no builder creates", () => {
        mountEditor(null, { defaultFormat: "limited" });
        expect(screen.getAllByText("Freeform").length).toBeGreaterThan(0);
    });
});

describe("the deck as text", () => {
    const PRINT = "print-chosen";
    const DECK = {
        cards: [
            ...copies("Lightning Bolt", 2, {
                cardId: PRINT,
                printChosen: true,
            }),
            ...copies("Serra Angel", 1),
        ],
    };
    const text = () => screen.getByLabelText("Decklist");
    const write = (value: string) =>
        fireEvent.change(text(), { target: { value } });

    it("keeps the printing of every card that stays, in one undo step", async () => {
        const { sinks } = mountEditor(DECK);
        showAs("Text");
        write("4 Lightning Bolt\n1 Counterspell");
        fireEvent.click(
            await screen.findByRole("button", { name: "Replace the deck" })
        );
        await waitFor(() => expect(tile("Counterspell")).toBeTruthy());
        expect(counts().main).toBe(5);
        fireEvent.click(button("Undo"));
        expect(counts().main).toBe(3);
        fireEvent.click(button("Add one Serra Angel"));
        showAs("Text");
        write("4 Lightning Bolt");
        fireEvent.click(
            await screen.findByRole("button", { name: "Replace the deck" })
        );
        await waitFor(() => expect(counts().main).toBe(4));
        fireEvent.click(button("Save"));
        await waitFor(() => expect(sinks.user.update).toHaveBeenCalled());
        const { cards } = sinks.user.update.mock.calls[0][1];
        expect(new Set(cards.map((c: { cardId: string }) => c.cardId))).toEqual(
            new Set([PRINT])
        );
    });

    it("offers the closest names for a line it does not know", async () => {
        mountEditor(DECK);
        showAs("Text");
        write("2 Conterspel\n1 Serra Angel");
        await screen.findByText("2 Conterspel");
        expect(button("Replace the deck, skip 1 line")).toBeTruthy();
        fireEvent.click(button("Counterspell"));
        expect(text()).toHaveProperty("value", "2 Counterspell\n1 Serra Angel");
        await screen.findByRole("button", { name: "Replace the deck" });
    });
});

it("the first screen waits behind the search", async () => {
    mountEditor(null);
    await openSearch();
    expect(
        screen.getByRole("button", { name: /^Type a card/, hidden: true })
    ).toBeTruthy();
});
