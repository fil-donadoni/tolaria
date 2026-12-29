// Printings, basic-land art, Card Pins and the player's own Columns in the
// Constructed deck editor (issue #15196).
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    ICE_MOUNTAIN_PRINT,
    LEB_MOUNTAIN_PRINT,
    MOUNTAIN_ID,
} from "~/components/deckbuilder/__tests__/basicLandPrintRows";
import {
    button,
    copies,
    mountEditor,
    press,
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

type Mounted = ReturnType<typeof mountEditor>;
async function saved({ sinks }: Mounted, kind: "user" | "preset" = "user") {
    fireEvent.click(screen.getByRole("button", { name: "Save", hidden: true }));
    await waitFor(() => expect(sinks[kind].update).toHaveBeenCalled());
    return sinks[kind].update.mock.calls.at(-1)![1];
}
const ids = (cards: { cardId: string }[]) => cards.map((c) => c.cardId);
const everywhere = () =>
    screen.queryByRole("checkbox", {
        name: "Set this printing for Mountain in the whole game?",
    });
/** Opens the Mountains' printing picker from the preview column. */
async function pickPrinting(printId: string, tick?: boolean) {
    press(tile("Mountain"));
    fireEvent.click(button("Change printing"));
    await screen.findByRole("dialog", { name: "Mountain" });
    if (tick !== undefined) {
        const box = everywhere()!;
        if ((box.getAttribute("aria-checked") === "true") !== tick)
            fireEvent.click(box);
    }
    fireEvent.click(
        document.querySelector<HTMLElement>(`[data-print-id="${printId}"]`)!
    );
}

const LAYOUT = {
    maindeck: { pins: { [MOUNTAIN_ID]: { custom: "custom:burn" } } },
};
const MANUAL = {
    maindeck: {
        manualColumns: [{ id: "custom:burn", label: "Burn" }],
        pins: { [MOUNTAIN_ID]: { custom: "custom:burn" } },
    },
};

const group = (name: string) => screen.getByRole("region", { name });
const cardsOf = (name: string) =>
    within(group(name))
        .queryAllByRole("button", { name: /^\d+ / })
        .map((b) => b.getAttribute("aria-label"));

describe("changing a printing", () => {
    it("for this deck: every copy, the deck art and the Card Pin follow", async () => {
        const view = mountEditor({
            cards: [...copies("Mountain", 3), ...copies("Lightning Bolt", 1)],
            sideboard: copies("Mountain", 1),
            featuredCardId: MOUNTAIN_ID,
            layout: MANUAL,
        });
        await pickPrinting(LEB_MOUNTAIN_PRINT, false);
        expect(view.prefer).not.toHaveBeenCalled();
        const deck = await saved(view);
        expect(ids(deck.cards).slice(0, 3)).toEqual(
            Array(3).fill(LEB_MOUNTAIN_PRINT)
        );
        expect(deck.cards[0].printChosen).toBe(true);
        expect(ids(deck.sideboard)).toEqual([LEB_MOUNTAIN_PRINT]);
        expect(deck.featuredCardId).toBe(LEB_MOUNTAIN_PRINT);
        expect(Object.keys(deck.layout.maindeck.pins)).toEqual([
            LEB_MOUNTAIN_PRINT,
        ]);
    });

    it("undone after a save: the deck art goes back with its card", async () => {
        const view = mountEditor({
            cards: [...copies("Lightning Bolt", 1), ...copies("Mountain", 1)],
            featuredCardId: MOUNTAIN_ID,
        });
        await pickPrinting(LEB_MOUNTAIN_PRINT, false);
        // The first write leaves the new print's id on the server.
        expect((await saved(view)).featuredCardId).toBe(LEB_MOUNTAIN_PRINT);
        fireEvent.click(
            screen.getByRole("button", { name: "Undo", hidden: true })
        );
        view.sinks.user.update.mockClear();
        expect((await saved(view)).featuredCardId).toBe(MOUNTAIN_ID);
    });

    it("for the whole game: kept for the user, and this deck follows it", async () => {
        const view = mountEditor({ cards: copies("Mountain", 2) });
        await pickPrinting(LEB_MOUNTAIN_PRINT, true);
        expect(view.prefer).toHaveBeenCalledWith(
            "Mountain",
            expect.objectContaining({ printId: LEB_MOUNTAIN_PRINT })
        );
        const deck = await saved(view);
        expect(ids(deck.cards)).toEqual(Array(2).fill(LEB_MOUNTAIN_PRINT));
        expect(deck.cards[0].printChosen).toBeUndefined();
    });

    it("a deck saved earlier opens in the user's printing, a chosen one does not", async () => {
        const preferred = {
            Mountain: { printId: LEB_MOUNTAIN_PRINT, setCode: "leb" },
        };
        const view = mountEditor(
            { cards: copies("Mountain", 1) },
            { preferred }
        );
        press(tile("Mountain"));
        fireEvent.click(button("Change printing"));
        await screen.findByRole("dialog", { name: "Mountain" });
        expect(everywhere()!.getAttribute("aria-checked")).toBe("true");
        view.unmount();
        const chosen = mountEditor(
            { cards: copies("Mountain", 1, { printChosen: true }) },
            { preferred }
        );
        fireEvent.click(button("Add one Mountain"));
        expect(ids((await saved(chosen)).cards)).toEqual([
            MOUNTAIN_ID,
            MOUNTAIN_ID,
        ]);
    });

    it.each([
        ["Premodern", { format: "premodern" }, {}],
        ["a preset", {}, { kind: "preset" as const }],
    ])(
        "%s neither offers the whole game nor follows it",
        async (_, deck, props) => {
            const view = mountEditor(
                { cards: copies("Mountain", 1), ...deck },
                {
                    ...props,
                    preferred: {
                        Mountain: {
                            printId: LEB_MOUNTAIN_PRINT,
                            setCode: "leb",
                        },
                    },
                }
            );
            expect(tile("Mountain").dataset.deckCard).toBe(MOUNTAIN_ID);
            press(tile("Mountain"));
            fireEvent.click(button("Change printing"));
            await screen.findByRole("dialog", { name: "Mountain" });
            expect(everywhere()).toBeNull();
            view.unmount();
        }
    );

    it("two printings of a card count and change on their own", () => {
        mountEditor({
            cards: [
                ...copies("Mountain", 2),
                ...copies("Mountain", 1, { cardId: ICE_MOUNTAIN_PRINT }),
            ],
        });
        const lands = () => cardsOf("Lands");
        expect(lands()).toEqual(["1 Mountain", "2 Mountain"]);
        fireEvent.click(
            screen.getAllByRole("button", { name: "Add one Mountain" })[0]
        );
        expect(lands()).toEqual(["2 Mountain", "2 Mountain"]);
        fireEvent.click(
            screen.getAllByRole("button", { name: "Remove one Mountain" })[1]
        );
        expect(lands()).toEqual(["2 Mountain", "1 Mountain"]);
    });
});

describe("the basics' art", () => {
    const open = async () => {
        fireEvent.click(button("Basics"));
        return screen.findByRole("dialog", { name: "Basic lands" });
    };
    it("a land comes in the user's art, and the art can be picked before any copy", async () => {
        const view = mountEditor(
            { cards: copies("Lightning Bolt", 1) },
            {
                preferred: {
                    Mountain: { printId: LEB_MOUNTAIN_PRINT, setCode: "leb" },
                },
            }
        );
        const menu = await open();
        fireEvent.click(
            within(menu).getByRole("button", { name: "Choose Mountain art" })
        );
        await screen.findByRole("dialog", { name: "Mountain" });
        fireEvent.click(everywhere()!);
        fireEvent.click(
            document.querySelector<HTMLElement>(
                `[data-print-id="${ICE_MOUNTAIN_PRINT}"]`
            )!
        );
        fireEvent.click(
            screen.getByRole("button", {
                name: "Add one Mountain",
                hidden: true,
            })
        );
        const deck = await saved(view);
        expect(ids(deck.cards)[1]).toBe(ICE_MOUNTAIN_PRINT);
        expect(view.prefer).not.toHaveBeenCalled();
    });

    it("an art the Format does not allow is not used", async () => {
        const view = mountEditor(
            { cards: copies("Lightning Bolt", 1), format: "alpha-40" },
            {
                preferred: {
                    Mountain: { printId: ICE_MOUNTAIN_PRINT, setCode: "ice" },
                },
            }
        );
        const menu = await open();
        fireEvent.click(
            within(menu).getByRole("button", { name: "Add one Mountain" })
        );
        expect(ids((await saved(view)).cards)[1]).toBe(MOUNTAIN_ID);
    });
});

describe("the player's Columns", () => {
    it("are shown after the groups in the Piles, not in the List", () => {
        mountEditor({
            cards: [...copies("Mountain", 2), ...copies("Lightning Bolt", 1)],
            layout: MANUAL,
        });
        expect(cardsOf("Burn")).toEqual(["2 Mountain"]);
        showAs("List");
        expect(screen.queryByRole("region", { name: "Burn" })).toBeNull();
    });

    it("a card dropped on a column stays there; dropped home, it is freed", async () => {
        const view = mountEditor({
            cards: [...copies("Mountain", 2), ...copies("Lightning Bolt", 1)],
            layout: MANUAL,
        });
        const drop = (name: string, onto: string) => {
            fireEvent.dragStart(tile(name));
            fireEvent.dragOver(group(onto));
            fireEvent.drop(group(onto));
        };
        drop("Lightning Bolt", "Burn");
        expect(cardsOf("Burn")).toHaveLength(2);
        fireEvent.click(button("Undo"));
        expect(cardsOf("Burn")).toHaveLength(1);
        drop("Mountain", "MV 1");
        expect(cardsOf("MV 1")).toHaveLength(2);
        expect((await saved(view)).layout.maindeck.pins[MOUNTAIN_ID]).toEqual({
            mv: "mv:1",
        });
    });

    it("a card can change column without dragging", async () => {
        mountEditor({ cards: copies("Mountain", 1), layout: MANUAL });
        press(tile("Mountain"));
        expect(
            screen.getByRole("combobox", { name: "Column of Mountain" })
                .textContent
        ).toMatch(/Burn/);
    });

    it("a preset has none to add", () => {
        mountEditor(
            { cards: copies("Mountain", 1), layout: LAYOUT },
            { kind: "preset" }
        );
        expect(screen.queryByRole("button", { name: /column/i })).toBeNull();
    });
});
