// The card search of the Constructed deck editor (issue #15196): the drawer,
// its filters in the URL, and what a result can do.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getExpandedCardByName } from "@convex/cards/catalogue";
import { focusCardSearchField } from "~/lib/cardSearchField";
import {
    chooseOption,
    cleanUpSelectLeftovers,
} from "~/components/ui/__tests__/select-field.helper";
import {
    button,
    copies,
    counts,
    enter,
    mountEditor,
    openSearch,
    press,
    quickAdd,
    resetEditor,
    result,
    router,
    tile,
} from "./editorHarness";

const h = vi.hoisted(() => ({ surface: "roomy-fine" }));
vi.mock("convex/react", () => import("./convexReactStub"));
// happy-dom answers no media query.
vi.mock("~/hooks/useSurfaceClass", () => ({
    useSurfaceClass: () => h.surface,
}));

cleanUpSelectLeftovers();

const realWidth = window.innerWidth;
beforeEach(resetEditor);
afterEach(() => {
    h.surface = "roomy-fine";
    window.innerWidth = realWidth;
});

const DECK = { cards: copies("Lightning Bolt", 4) };
const field = () => screen.getByLabelText("Search cards");
const type = (value: string) =>
    fireEvent.change(field(), { target: { value } });
const drawer = () => screen.queryByRole("dialog", { name: "Card search" });
const found = () =>
    screen
        .queryAllByRole("button", { name: /in the maindeck, / })
        .map((b) => b.getAttribute("aria-label")!.split(",")[0]);
/** A button of the drawer. The mouse's and the finger's "+" share a name. */
const inDrawer = (name: string | RegExp) =>
    fireEvent.click(within(drawer()!).getAllByRole("button", { name })[0]);

describe("the drawer", () => {
    it("closes on a click outside it, which still does its own job", async () => {
        mountEditor({ ...DECK, sideboard: copies("Serra Angel", 1) });
        await openSearch();
        press(tile("Serra Angel"));
        await waitFor(() => expect(drawer()).toBeNull());
        expect(tile("Serra Angel").getAttribute("aria-current")).toBeTruthy();
    });

    it("stays open for a click in one of its own menus, and for a drag out of it", async () => {
        mountEditor(DECK);
        await openSearch();
        inDrawer(/^Type/);
        press(await screen.findByRole("option", { name: "Creature" }));
        expect(drawer()).toBeTruthy();
        const angel = await result("Serra Angel");
        fireEvent.dragStart(angel);
        const zone = screen
            .getAllByText("Sideboard")
            .find((el) => el.className.includes("border-dashed"))!;
        fireEvent.dragOver(zone);
        fireEvent.drop(zone);
        expect(counts()).toEqual({ main: 4, side: 1 });
        expect(drawer()).toBeTruthy();
    });

    it("opens by itself on a link that carries filters", async () => {
        router.search = { q: "serra" };
        mountEditor(null);
        await screen.findByRole("dialog", { name: "Card search" });
        expect(field()).toHaveProperty("value", "serra");
        await result("Serra Angel");
        expect(found()).toEqual(["Serra Angel"]);
    });

    it("⌘/Ctrl+K goes to its field while it is open, to the quick add otherwise", async () => {
        mountEditor(DECK);
        focusCardSearchField();
        expect(document.activeElement).toBe(quickAdd());
        await openSearch();
        focusCardSearchField();
        expect(document.activeElement).toBe(field());
    });
});

describe("searching", () => {
    it("turns finished tokens into filters, kept in the URL", async () => {
        mountEditor(DECK);
        await openSearch();
        type("t:creature c:w mv<=2 ");
        expect(field()).toHaveProperty("value", "");
        await result("Savannah Lions");
        expect(found()).toEqual(["Savannah Lions"]);
        expect(JSON.stringify(router.search)).toMatch(/Creature/);
        inDrawer("Clear");
        await waitFor(() => expect(found()).toEqual([]));
    });

    it("shows every keystroke at once, and searches only what is left at the pause", async () => {
        mountEditor(DECK);
        await openSearch();
        type("ser");
        type("serra");
        expect(field()).toHaveProperty("value", "serra");
        expect(router.search).not.toHaveProperty("q");
        await waitFor(() => expect(router.search.q).toBe("serra"));
    });

    it("says so when it shows the nearest name instead", async () => {
        mountEditor(DECK);
        await openSearch();
        type("swrods plowshares");
        await result("Swords to Plowshares");
        expect(
            screen.getByText(/No exact match, showing “swords plowshares”/)
        ).toBeTruthy();
        type("xyzzyx");
        await screen.findByText("No cards match these filters.");
    });

    it("starts from the deck's colours", async () => {
        mountEditor(DECK);
        await openSearch();
        inDrawer("Everything");
        await result("Lightning Bolt");
        expect(found()).not.toContain("Serra Angel");
    });

    it("finds more cards at the mana value picked in the curve", async () => {
        mountEditor(DECK);
        fireEvent.click(button(/mana value 1\b/i));
        fireEvent.click(button(/^Find more/));
        await screen.findByRole("dialog", { name: "Card search" });
        await result("Lightning Bolt");
        expect(found()).not.toContain("Counterspell");
    });
});

describe("a result", () => {
    it("+ adds it, ⇄ moves it, a click selects it", async () => {
        mountEditor(DECK);
        await openSearch();
        type("angel");
        await result("Serra Angel");
        inDrawer("Add one Serra Angel");
        inDrawer("Add one Serra Angel");
        expect(counts()).toEqual({ main: 6, side: 0 });
        inDrawer("Move one Serra Angel to the sideboard");
        expect(counts()).toEqual({ main: 5, side: 1 });
        press(await result("Serra Angel"));
        expect(
            within(
                screen.getByRole("complementary", { hidden: true })
            ).getAllByText("Serra Angel").length
        ).toBeGreaterThan(0);
        expect(drawer()).toBeTruthy();
    });

    it("⇄ brings back a card that is only in the sideboard", async () => {
        mountEditor({ cards: [], sideboard: copies("Serra Angel", 2) });
        await openSearch();
        type("angel");
        await result("Serra Angel");
        inDrawer("Move one Serra Angel to the maindeck");
        expect(counts()).toEqual({ main: 1, side: 1 });
        inDrawer("Move one Serra Angel to the sideboard");
        expect(counts()).toEqual({ main: 0, side: 2 });
        inDrawer("Add one Serra Angel");
        expect(counts()).toEqual({ main: 1, side: 2 });
    });

    it("says when the card is not legal in the deck", async () => {
        mountEditor({
            cards: copies("Lightning Bolt", 5),
            format: "premodern",
        });
        await openSearch();
        type("bolt");
        expect(
            (await result("Lightning Bolt")).getAttribute("aria-label")
        ).toMatch(/not legal/);
    });

    it("under a Set filter adds that Set's printing, as chosen for this deck", async () => {
        const { sinks } = mountEditor(DECK, {
            preferred: {
                "Serra Angel": { printId: "print-x", setCode: "xxx" },
            },
        });
        await openSearch();
        type("s:lea angel");
        fireEvent.keyDown(field(), { key: "Enter" });
        await result("Serra Angel");
        inDrawer("Add one Serra Angel");
        fireEvent.click(
            screen.getByRole("button", { name: "Save", hidden: true })
        );
        await waitFor(() => expect(sinks.user.update).toHaveBeenCalled());
        expect(sinks.user.update.mock.calls[0][1].cards.at(-1)).toMatchObject({
            cardId: getExpandedCardByName("Serra Angel").id,
            printChosen: true,
        });
    });
});

it("a Set filter left in the search does not choose the quick add's printing", async () => {
    const { sinks } = mountEditor(DECK, {
        preferred: { "Serra Angel": { printId: "print-x", setCode: "xxx" } },
    });
    await openSearch();
    type("s:lea angel");
    fireEvent.keyDown(field(), { key: "Enter" });
    await result("Serra Angel");
    enter(
        screen.getByRole("combobox", { name: "Quick add", hidden: true }),
        "serra angel"
    );
    fireEvent.click(screen.getByRole("button", { name: "Save", hidden: true }));
    await waitFor(() => expect(sinks.user.update).toHaveBeenCalled());
    const added = sinks.user.update.mock.calls[0][1].cards.at(-1);
    expect(added.cardName).toBe("Serra Angel");
    expect(added.printChosen).toBeUndefined();
});

describe("cards the engine does not have", () => {
    const row = {
        printId: "print-unknown",
        name: "Unknown Dragon",
        nameFold: "unknown dragon",
        typeLine: "Creature — Dragon",
        manaCost: "{4}{R}{R}",
        cmc: 6,
        colourIdentity: "R",
        set: "xxx",
        rarity: "rare",
        available: false,
    };
    const catalogue = { rows: [row], loading: false, error: null };

    it("are shown but cannot be added, unless the deck is for the Tabletop", async () => {
        const { unmount } = mountEditor(DECK, {
            fullCatalogue: catalogue as never,
        });
        await openSearch();
        type("unknown dragon");
        fireEvent.click(
            screen.getByRole("checkbox", { name: "Hide unavailable" })
        );
        expect(
            await screen.findByRole("button", {
                name: "Unknown Dragon, not available yet",
            })
        ).toHaveProperty("disabled", true);
        unmount();
        resetEditor();
        mountEditor(
            { cards: [], format: "manual" },
            { fullCatalogue: catalogue as never }
        );
        fireEvent.change(quickAdd(), { target: { value: "unknown" } });
        await screen.findByRole("option", { name: /Unknown Dragon/ });
        fireEvent.keyDown(quickAdd(), { key: "Enter" });
        expect(counts().main).toBe(1);
        expect(tile("Unknown Dragon")).toBeTruthy();
    });
});

describe("on a phone", () => {
    it("the filters open on their own and count what they narrow", async () => {
        h.surface = "phone";
        mountEditor(DECK, { width: 390 });
        await openSearch();
        expect(screen.queryByRole("button", { name: "Red" })).toBeNull();
        type("bolt");
        await result("Lightning Bolt");
        fireEvent.click(button(/^Filters/));
        fireEvent.click(await screen.findByRole("button", { name: "Red" }));
        await screen.findByRole("button", { name: "Show 1 card" });
        expect(
            screen.getByRole("button", { name: /^Filters/, hidden: true })
                .textContent
        ).toMatch(/1$/);
    });
});

describe("a cube", () => {
    it("brings a new deck to Freeform and holds it there until cleared", async () => {
        router.search = { format: "premodern" };
        mountEditor(null, { defaultFormat: "premodern" });
        await openSearch();
        const drawerField = screen.getByRole("combobox", { name: /^Cube/ });
        const format = () =>
            screen.queryByRole("combobox", {
                name: "Deck format",
                hidden: true,
            });
        expect(format()!.textContent).toMatch(/Premodern/);
        await chooseOption(drawerField, /Vintage Cube/);
        await screen.findAllByText("Freeform");
        expect(format()).toBeNull();
        await chooseOption(
            screen.getByRole("combobox", { name: /^Cube/ }),
            "None"
        );
        await waitFor(() => expect(format()).toBeTruthy());
    });

    it("is refused to a saved deck of another Format, also when a link carries it", async () => {
        router.search = { cube: "vintage-cube" };
        mountEditor({ ...DECK, format: "premodern" });
        await waitFor(() => expect(router.search).not.toHaveProperty("cube"));
        await openSearch();
        expect(screen.getByRole("combobox", { name: /^Cube/ })).toHaveProperty(
            "disabled",
            true
        );
    });
});
