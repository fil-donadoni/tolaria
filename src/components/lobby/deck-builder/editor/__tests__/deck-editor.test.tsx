// The Constructed deck editor's page (issue #15196): the header, the copies,
// the quick add, the keys and what Save does.
import {
    act,
    cleanup,
    fireEvent,
    screen,
    waitFor,
    within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    button,
    copies,
    counts,
    enter,
    mountEditor,
    press,
    quickAdd,
    resetEditor,
    showAs,
    tile,
} from "./editorHarness";

vi.mock("convex/react", () => import("./convexReactStub"));

const realWidth = window.innerWidth;
beforeEach(resetEditor);
afterEach(() => {
    window.innerWidth = realWidth;
});

const DECK = {
    cards: [...copies("Lightning Bolt", 4), ...copies("Serra Angel", 2)],
    sideboard: copies("Counterspell", 2),
};
const preview = () => screen.getByRole("complementary");
const options = () =>
    screen.queryAllByRole("option").map((o) => o.textContent ?? "");

describe("the preview", () => {
    it("shows the deck art first; pointing or focusing leaves it, a click changes it", () => {
        mountEditor(DECK);
        const shown = () =>
            within(preview()).getAllByText(/^(Lightning Bolt|Serra Angel)$/)[0]
                .textContent;
        expect(shown()).toBe("Lightning Bolt");
        fireEvent.pointerEnter(tile("Serra Angel"), { pointerType: "mouse" });
        fireEvent.mouseOver(tile("Serra Angel"));
        act(() => tile("Serra Angel").focus());
        expect(shown()).toBe("Lightning Bolt");
        press(tile("Serra Angel"));
        expect(shown()).toBe("Serra Angel");
    });

    it("without the column a mouse click opens no dialog, a tap opens the card sheet", () => {
        mountEditor(DECK, { width: 820 });
        press(tile("Serra Angel"));
        expect(screen.queryByRole("dialog")).toBeNull();
        press(tile("Serra Angel"), "touch");
        const sheet = screen.getByRole("dialog", { name: "Serra Angel" });
        fireEvent.click(
            within(sheet).getByRole("button", {
                name: "Add one Serra Angel, Main",
            })
        );
        expect(tile("Serra Angel").getAttribute("aria-label")).toMatch(/^3 /);
    });
});

describe("the copies of a card", () => {
    it.each(["Piles", "List"])(
        "+, − and ⇄ change one copy at a time in the %s",
        (view) => {
            mountEditor(DECK);
            showAs(view);
            fireEvent.click(button("Add one Serra Angel"));
            fireEvent.click(button("Add one Serra Angel"));
            expect(counts()).toEqual({ main: 8, side: 2 });
            fireEvent.click(button("Remove one Serra Angel"));
            expect(counts()).toEqual({ main: 7, side: 2 });
            fireEvent.click(button("Move one Serra Angel to the sideboard"));
            expect(counts()).toEqual({ main: 6, side: 3 });
            fireEvent.click(button("Move one Serra Angel to the maindeck"));
            expect(counts()).toEqual({ main: 7, side: 2 });
        }
    );

    it("+, − and S act on the selected card, but not while typing", () => {
        mountEditor(DECK);
        fireEvent.keyDown(window, { key: "+" });
        expect(counts().main).toBe(6);
        press(tile("Serra Angel"));
        fireEvent.keyDown(window, { key: "+" });
        expect(counts()).toEqual({ main: 7, side: 2 });
        fireEvent.keyDown(window, { key: "-" });
        fireEvent.keyDown(window, { key: "s" });
        expect(counts()).toEqual({ main: 5, side: 3 });
        fireEvent.keyDown(quickAdd(), { key: "s" });
        expect(counts()).toEqual({ main: 5, side: 3 });
        fireEvent.keyDown(window, { key: "/" });
        expect(document.activeElement).toBe(quickAdd());
    });

    it("+ and − act where a sideboard card is", () => {
        mountEditor({ cards: [], sideboard: copies("Serra Angel", 1) });
        press(tile("Serra Angel"));
        fireEvent.keyDown(window, { key: "+" });
        expect(counts()).toEqual({ main: 0, side: 2 });
        fireEvent.keyDown(window, { key: "-" });
        expect(counts()).toEqual({ main: 0, side: 1 });
    });

    it("no key undoes behind a dialog", async () => {
        mountEditor(DECK);
        fireEvent.click(button("Add one Serra Angel"));
        press(button("Card search"));
        const drawer = await screen.findByRole("dialog", {
            name: "Card search",
        });
        fireEvent.keyDown(drawer, { key: "z", ctrlKey: true });
        expect(counts().main).toBe(7);
        cleanup();
        mountEditor(DECK);
        fireEvent.click(button("Add one Serra Angel"));
        fireEvent.keyDown(window, { key: "z", ctrlKey: true });
        expect(counts().main).toBe(6);
    });

    it("each gesture is one undo step, four copies at once included", () => {
        mountEditor(DECK);
        enter(quickAdd(), "4 savannah lions");
        fireEvent.click(button("Remove one Serra Angel"));
        expect(counts().main).toBe(9);
        fireEvent.click(button("Undo"));
        fireEvent.click(button("Undo"));
        expect(counts().main).toBe(6);
        expect(button("Undo")).toHaveProperty("disabled", true);
    });
});

describe("dragging a card", () => {
    const drag = (card: HTMLElement, onto: () => HTMLElement) => {
        fireEvent.dragStart(card);
        fireEvent.dragOver(onto());
        fireEvent.drop(onto());
    };
    it("moves one copy to the other zone, or takes it out of the deck", () => {
        mountEditor(DECK);
        drag(tile("Serra Angel"), () => screen.getByText("Remove"));
        expect(counts()).toEqual({ main: 5, side: 2 });
        const zone = (name: string) => () =>
            screen
                .getAllByText(name)
                .find((el) => el.className.includes("border-dashed"))!;
        drag(tile("Serra Angel"), zone("Sideboard"));
        expect(counts()).toEqual({ main: 4, side: 3 });
        drag(tile("Counterspell"), zone("Maindeck"));
        expect(counts()).toEqual({ main: 5, side: 2 });
    });
});

describe("the quick add", () => {
    it("adds that many, and to the Sideboard with Shift", () => {
        mountEditor(DECK);
        enter(quickAdd(), "3 savannah lions");
        enter(quickAdd(), "2 wrath of god", { shiftKey: true });
        expect(counts()).toEqual({ main: 9, side: 4 });
        expect(quickAdd()).toHaveProperty("value", "");
    });

    it("finds a mistyped name, and puts the deck's own cards first", async () => {
        mountEditor({ cards: copies("Lightning Helix", 1) });
        fireEvent.change(quickAdd(), { target: { value: "ligthning" } });
        await waitFor(() => expect(options()).toHaveLength(2));
        expect(options()[0]).toMatch(/^Lightning Helix1 in deck/);
        fireEvent.keyDown(quickAdd(), { key: "ArrowDown" });
        fireEvent.keyDown(quickAdd(), { key: "Enter" });
        expect(tile("Lightning Bolt")).toBeTruthy();
    });

    it("offers no card the Format refuses", async () => {
        mountEditor({ ...DECK, format: "premodern" });
        // Lightning Helix was printed after Premodern.
        fireEvent.change(quickAdd(), { target: { value: "lightning" } });
        await waitFor(() => expect(options()).toHaveLength(1));
        fireEvent.change(quickAdd(), { target: { value: "lightning helix" } });
        await waitFor(() => expect(options()).toHaveLength(0));
        fireEvent.keyDown(quickAdd(), { key: "Enter" });
        expect(counts().main).toBe(6);
        expect(
            screen.getByText(/No Premodern card has this name/)
        ).toBeTruthy();
    });

    it("Ctrl+Enter carries the words to the card search", async () => {
        mountEditor(DECK);
        enter(quickAdd(), "2 serra", { ctrlKey: true });
        await screen.findByRole("dialog", { name: "Card search" });
        expect(screen.getByLabelText("Search cards")).toHaveProperty(
            "value",
            "serra"
        );
        expect(counts().main).toBe(6);
    });
});

describe("legality", () => {
    it("counts what is missing while only the size is wrong", () => {
        mountEditor({
            ...DECK,
            format: "premodern",
            cards: DECK.cards.slice(0, 4),
        });
        expect(screen.getByText("56 to go")).toBeTruthy();
        expect(screen.getByText("/ 60")).toBeTruthy();
        expect(screen.queryByText(/^Illegal/)).toBeNull();
        fireEvent.click(button("Add one Lightning Bolt"));
        expect(screen.queryByText(/to go/)).toBeNull();
        expect(screen.getByText(/^Illegal/)).toBeTruthy();
    });

    it.each(["Piles", "List"])("marks the cards at fault in the %s", (view) => {
        mountEditor({
            format: "premodern",
            // Over the copy limit, and outside the Format's sets.
            cards: [
                ...copies("Lightning Bolt", 5),
                ...copies("Serra Angel", 1),
            ],
            sideboard: copies("Lightning Helix", 1),
        });
        showAs(view);
        const said = (name: string) => tile(name).getAttribute("aria-label");
        expect(said("Lightning Bolt")).toMatch(/not legal/);
        expect(said("Lightning Helix")).toMatch(/not legal/);
        expect(said("Serra Angel")).not.toMatch(/not legal/);
    });
});

describe("Save", () => {
    it("writes an illegal, unfinished deck and opens its page", async () => {
        const { sinks, onClose } = mountEditor({
            ...DECK,
            format: "premodern",
        });
        fireEvent.click(button("Add one Lightning Bolt"));
        fireEvent.click(button("Save"));
        await waitFor(() => expect(onClose).toHaveBeenCalledWith("deck-1"));
        expect(sinks.user.update).toHaveBeenCalledTimes(1);
        expect(sinks.user.update.mock.calls[0][1].cards).toHaveLength(7);
        expect(sinks.user.create).not.toHaveBeenCalled();
    });

    it("a refused save stays on the screen, says why, and can be tried again", async () => {
        const { sinks, onClose } = mountEditor(DECK);
        sinks.user.update.mockRejectedValueOnce(new Error("no"));
        fireEvent.click(button("Add one Serra Angel"));
        fireEvent.click(button("Save"));
        await screen.findByRole("alert");
        expect(onClose).not.toHaveBeenCalled();
        fireEvent.click(button("Save"));
        await waitFor(() => expect(onClose).toHaveBeenCalledWith("deck-1"));
        expect(sinks.user.update).toHaveBeenCalledTimes(2);
    });
});

describe("the header's menu", () => {
    const open = async () => {
        fireEvent.click(button("More actions"));
        return screen.findByRole("menu");
    };
    it("deletes only after a confirm", async () => {
        const deleted: boolean[] = [];
        mountEditor(DECK, {
            onDelete: async () => void deleted.push(true),
        });
        const menu = await open();
        fireEvent.click(
            within(menu).getByRole("menuitem", { name: "Delete deck" })
        );
        const dialog = await screen.findByRole("dialog");
        expect(deleted).toEqual([]);
        fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
        expect(deleted).toEqual([true]);
    });

    it("shows a preset's slug", async () => {
        mountEditor(DECK, { kind: "preset", initialIdentity: "burn" });
        expect((await open()).textContent).toMatch(/Slug: burn/);
    });

    it("gives the deck art back to the first card", async () => {
        const { sinks } = mountEditor({
            ...DECK,
            featuredCardId: DECK.cards[5].cardId,
        });
        fireEvent.click(
            within(await open()).getByRole("menuitem", { name: /deck art/ })
        );
        fireEvent.click(button("Save"));
        await waitFor(() => expect(sinks.user.update).toHaveBeenCalled());
        expect(sinks.user.update.mock.calls[0][1].featuredCardId).toBe("");
    });
});

describe("the basics", () => {
    it("adds the suggested lands in one step", async () => {
        mountEditor({
            format: "premodern",
            cards: [
                ...copies("Counterspell", 4),
                ...copies("Lightning Bolt", 4),
            ],
        });
        fireEvent.click(button("Basics"));
        fireEvent.click(
            await screen.findByRole("button", {
                name: "Up to 24 lands: 16 Island, 8 Mountain",
            })
        );
        expect(counts().main).toBe(32);
        fireEvent.click(button("Undo"));
        expect(counts().main).toBe(8);
    });
});
