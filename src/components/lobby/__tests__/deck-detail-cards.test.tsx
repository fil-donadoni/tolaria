// The deck page's cards, preview and statistics (issue #15161).
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tryGetCardByName } from "@convex/cards/catalogue";
import type { LobbyDeck } from "~/lib/deckTypes";
import {
    loadDeckPageGrouping,
    loadGrouping,
    loadSplitCreatures,
    saveDeckPageGrouping,
    saveSplitCreatures,
} from "~/lib/deckViewPrefs";
import {
    chooseOption,
    cleanUpSelectLeftovers,
} from "~/components/ui/__tests__/select-field.helper";
import DeckDetail from "../deck-detail";

vi.mock("convex/react", () => ({
    useQuery: () => undefined,
    useQueries: () => ({}),
}));
vi.mock("convex/server", async (original) => ({
    ...(await original<object>()),
    getFunctionName: () => "cardPrints:tokenPrintsForGame",
}));
vi.mock("~/lib/fullCatalogue", () => ({
    useFullCatalogue: () => ({ rows: undefined }),
}));
vi.mock("@convex/_generated/api", () => {
    const apiProxy: unknown = new Proxy({}, { get: () => apiProxy });
    return { api: apiProxy };
});

function entries(name: string, copies: number) {
    const def = tryGetCardByName(name);
    if (!def) throw new Error(`no such card: ${name}`);
    return Array.from({ length: copies }, () => ({
        cardId: def.id,
        cardName: name,
        definitionId: def.id,
    }));
}

const DECK: LobbyDeck = {
    kind: "preset",
    presetId: "the-rock",
    name: "The Rock",
    format: "premodern",
    colors: ["B", "G"],
    cards: [
        ...entries("Forest", 4),
        ...entries("Llanowar Elves", 4),
        ...entries("Duress", 3),
        ...entries("Pernicious Deed", 2),
    ],
    sideboard: [...entries("Duress", 1), ...entries("Naturalize", 2)],
    featuredCardId: null,
    isLegal: true,
    reasons: [],
};

cleanUpSelectLeftovers();

const WIDE = 1440;
const TABLET = 820;
const PHONE = 390;
const realWidth = window.innerWidth;

function renderAt(
    width: number,
    overrides: Partial<Parameters<typeof DeckDetail>[0]> = {}
) {
    window.innerWidth = width;
    return render(
        <DeckDetail
            deck={DECK}
            isSelected={false}
            onBack={vi.fn()}
            onSelect={vi.fn()}
            view="piles"
            onViewChange={vi.fn()}
            {...overrides}
        />
    );
}

/** The groups on screen, "Title: count name, …". */
const groups = () =>
    [...document.querySelectorAll<HTMLElement>("[data-deck-group]")].map(
        (g) =>
            `${g.getAttribute("aria-label")}: ${within(g)
                .getAllByRole("button")
                .map((b) => b.getAttribute("aria-label"))
                .join(", ")}`
    );
const card = (name: string) => screen.getAllByRole("button", { name })[0];
const overlay = () => document.querySelector("[data-inspect-overlay]");

function press(el: HTMLElement, pointerType: "mouse" | "touch") {
    fireEvent.pointerDown(el, { pointerType });
    fireEvent.click(el, { detail: 1 });
}

beforeEach(() => window.localStorage.clear());
afterEach(() => {
    window.innerWidth = realWidth;
    vi.useRealTimers();
});

describe("the two views and their groups", () => {
    it("Piles opens by Mana Value, List by Type, the Sideboard last in both", () => {
        const { unmount } = renderAt(WIDE);
        expect(groups()).toEqual([
            "MV 1: 3 Duress, 4 Llanowar Elves",
            "MV 3: 2 Pernicious Deed",
            "Lands: 4 Forest",
            "Sideboard: 1 Duress, 2 Naturalize",
        ]);
        unmount();
        renderAt(WIDE, { view: "list" });
        expect(groups()).toEqual([
            "Creatures: 4 Llanowar Elves",
            "Sorceries: 3 Duress",
            "Enchantments: 2 Pernicious Deed",
            "Lands: 4 Forest",
            "Sideboard: 1 Duress, 2 Naturalize",
        ]);
    });

    it.each(["piles", "list"] as const)(
        "a Grouping once picked holds in %s",
        (view) => {
            saveDeckPageGrouping("color");
            renderAt(WIDE, { view });
            expect(groups().map((g) => g.split(":")[0])).toEqual([
                "Black",
                "Green",
                "Multicolour",
                "Lands",
                "Sideboard",
            ]);
        }
    );

    it("picking a Grouping regroups, is remembered, and leaves the builder alone", async () => {
        renderAt(WIDE);
        await chooseOption(
            screen.getByRole("combobox", { name: "Maindeck grouping" }),
            "Type"
        );
        expect(groups()[0]).toBe("Creatures: 4 Llanowar Elves");
        expect(loadDeckPageGrouping()).toBe("type");
        expect(loadGrouping("main")).toBe("mv");
    });

    it("Split creatures is the deckbuilder's own switch, both ways", () => {
        saveSplitCreatures(true);
        renderAt(WIDE);
        const divider = document.querySelector("[data-split-divider]")!;
        expect(divider.textContent).toContain("Creatures 4");
        expect(divider.textContent).toContain("Non-creatures 9");
        fireEvent.click(
            screen.getByRole("switch", { name: "Maindeck split creatures" })
        );
        expect(document.querySelector("[data-split-divider]")).toBeNull();
        expect(loadSplitCreatures()).toBe(false);
    });

    it("asks its host to change view", () => {
        const onViewChange = vi.fn();
        renderAt(WIDE, { onViewChange });
        fireEvent.click(screen.getByRole("radio", { name: "List" }));
        expect(onViewChange).toHaveBeenCalledWith("list");
    });

    it("lists a Tabletop card nothing can describe, and previews it by name", () => {
        renderAt(WIDE, {
            deck: {
                ...DECK,
                format: "manual",
                cards: [
                    ...entries("Duress", 1),
                    {
                        cardId: "bbbbbbbb-0000-4000-8000-000000000002",
                        cardName: "Unprinted Thing",
                    },
                ],
                sideboard: [],
            } as LobbyDeck,
        });
        expect(groups()).toEqual([
            "MV 1: 1 Duress",
            "Other: 1 Unprinted Thing",
        ]);
        // Duress first: the column rests on the deck's first card.
        press(card("1 Duress"), "mouse");
        expect(screen.getByTestId("sideboard-preview").textContent).toContain(
            "Duress"
        );
        press(card("1 Unprinted Thing"), "mouse");
        expect(screen.getByTestId("sideboard-preview").textContent).toContain(
            "Unprinted Thing"
        );
    });

    it("an empty deck says so and draws no statistics", () => {
        renderAt(WIDE, { deck: { ...DECK, cards: [], sideboard: [] } });
        expect(screen.getByText("This deck has no cards.")).toBeTruthy();
        expect(screen.queryByText("Odds of drawing")).toBeNull();
    });
});

describe("reading a card", () => {
    const column = () => screen.getByTestId("sideboard-preview");

    const beside = () => document.querySelector("[data-card-preview-anchored]");
    const pointAt = (el: HTMLElement) => {
        fireEvent.pointerEnter(el, { pointerType: "mouse" });
        fireEvent.focus(el);
        act(() => void vi.advanceTimersByTime(500));
    };

    it("with the preview column a click fills it, and pointing never does", () => {
        vi.useFakeTimers();
        renderAt(WIDE);
        press(card("2 Pernicious Deed"), "mouse");
        pointAt(card("4 Forest"));
        expect(column().textContent).toContain("Pernicious Deed");
        expect(beside()).toBeNull();
        expect(card("2 Pernicious Deed").getAttribute("aria-current")).toBe(
            "true"
        );
    });

    it("without it a click opens the preview beside the card, until Escape or a press elsewhere", () => {
        vi.useFakeTimers();
        renderAt(TABLET);
        pointAt(card("4 Forest"));
        expect(beside()).toBeNull();
        press(card("2 Pernicious Deed"), "mouse");
        pointAt(card("4 Forest"));
        expect(beside()!.textContent).toContain("Pernicious Deed");
        fireEvent.pointerDown(beside()!);
        expect(beside()).not.toBeNull();
        fireEvent.keyDown(document.body, { key: "Escape" });
        expect(beside()).toBeNull();
        press(card("2 Pernicious Deed"), "mouse");
        fireEvent.pointerDown(document.body);
        expect(beside()).toBeNull();
    });

    it.each([WIDE, TABLET])(
        "a mouse click never opens the Inspect Overlay (%i px)",
        (width) => {
            renderAt(width);
            press(card("3 Duress"), "mouse");
            expect(overlay()).toBeNull();
        }
    );

    it("a tap with the column fills it, and opens nothing", () => {
        renderAt(WIDE);
        press(card("2 Pernicious Deed"), "touch");
        expect(overlay()).toBeNull();
        expect(column().textContent).toContain("Pernicious Deed");
    });

    it("a tap without it opens the Inspect Overlay, stepping in the order shown", () => {
        renderAt(PHONE);
        press(card("3 Duress"), "touch");
        const read = [];
        const next = () =>
            screen.getByRole<HTMLButtonElement>("button", {
                name: "Next card",
            });
        for (let i = 0; i < 9; i++) {
            read.push(
                document.querySelector(
                    "[data-inspect-overlay] .type-panel-title"
                )!.textContent
            );
            if (next().disabled) break;
            fireEvent.click(next());
        }
        // Duress is in both zones: once, or stepping would loop back.
        expect(read).toEqual([
            "Duress",
            "Llanowar Elves",
            "Pernicious Deed",
            "Forest",
            "Naturalize",
        ]);
    });

    it("the keyboard opens the overlay where there is no column", () => {
        renderAt(TABLET);
        press(card("3 Duress"), "mouse");
        // A key press clicks with `detail` 0 and no pointer.
        fireEvent.click(card("3 Duress"), { detail: 0 });
        expect(overlay()).not.toBeNull();
    });
});

describe("a card its format refuses (issue #15196)", () => {
    const illegal = {
        ...DECK,
        isLegal: false,
        reasons: [
            { code: "size-min", message: "Maindeck has 13 cards." },
            {
                code: "copy-limit",
                message: "Too many copies of Duress.",
                cardName: "Duress",
            },
        ],
    } as LobbyDeck;
    const marked = () =>
        [...document.querySelectorAll("[data-illegal]")].map((el) =>
            el.closest("button")!.getAttribute("aria-label")
        );

    it.each(["piles", "list"] as const)("is marked in %s", (view) => {
        renderAt(WIDE, { deck: illegal, view });
        expect(marked()).toEqual([
            "3 Duress, not legal",
            "1 Duress, not legal",
        ]);
    });

    it("is not marked in the sample hand, nor is any card of a deck only too small", () => {
        renderAt(WIDE, { deck: { ...illegal, cards: entries("Duress", 7) } });
        const hand = screen.getByRole("region", { name: "Sample hand" });
        expect(hand.querySelector("[data-illegal]")).toBeNull();
        expect(
            within(hand).getAllByRole("button", { name: "1 Duress" })
        ).toHaveLength(7);
    });
});

describe("picking from the charts", () => {
    const bar = () =>
        screen.getByRole("button", { name: "Mana value 3: 2 cards" });
    const dimmed = () =>
        [...document.querySelectorAll("[data-dimmed]")].map((el) =>
            el.getAttribute("aria-label")
        );

    it("a bar spotlights its cards in place; its chip clears it", () => {
        renderAt(WIDE);
        expect(dimmed()).toEqual([]);
        fireEvent.click(bar());
        expect(dimmed()).toEqual([
            "3 Duress",
            "4 Llanowar Elves",
            "4 Forest",
            "1 Duress",
            "2 Naturalize",
        ]);
        fireEvent.click(screen.getByRole("button", { name: "MV 3" }));
        expect(dimmed()).toEqual([]);
    });

    it("on a phone it scrolls to the group, only where that group exists", () => {
        const scrolled: string[] = [];
        const spy = vi
            .spyOn(Element.prototype, "scrollIntoView")
            .mockImplementation(function (this: Element) {
                scrolled.push(this.getAttribute("aria-label") ?? "");
            });
        const { unmount } = renderAt(PHONE);
        fireEvent.click(bar());
        expect(scrolled).toEqual(["MV 3"]);
        expect(dimmed()).toEqual([]);
        unmount();
        renderAt(PHONE, { view: "list" });
        fireEvent.click(bar());
        expect(scrolled).toEqual(["MV 3"]);
        expect(dimmed()).not.toEqual([]);
        spy.mockRestore();
    });

    it("an odds line lists its cards beside the preview, or in a sheet", () => {
        const line = () =>
            within(
                screen.getByRole("region", { name: "Odds of drawing" })
            ).getByRole("button", { name: /^Enchantments/ });
        const { unmount } = renderAt(WIDE);
        fireEvent.click(line());
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(
            within(
                screen.getByRole("region", { name: "Enchantments cards" })
            ).getByText("Pernicious Deed")
        ).toBeTruthy();
        unmount();
        renderAt(PHONE);
        fireEvent.click(line());
        expect(
            within(screen.getByRole("dialog")).getByText("Pernicious Deed")
        ).toBeTruthy();
        fireEvent.click(
            within(screen.getByRole("dialog")).getByRole("button", {
                name: "Close enchantments",
            })
        );
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("the odds by card add up a card's printings", () => {
        const [forest] = entries("Forest", 1);
        renderAt(WIDE, {
            deck: {
                ...DECK,
                cards: [
                    ...DECK.cards,
                    {
                        ...forest,
                        cardId: "aaaaaaaa-0000-4000-8000-000000000003",
                    },
                ],
            },
        });
        const odds = within(
            screen.getByRole("region", { name: "Odds of drawing" })
        );
        fireEvent.click(odds.getByRole("radio", { name: "Card" }));
        const lines = odds.getAllByRole("button", { name: /^Forest/ });
        expect(lines.map((l) => l.textContent)).toEqual([
            expect.stringMatching(/^Forest5/),
        ]);
    });

    it("the Colours table counts symbols against sources", () => {
        renderAt(WIDE);
        const rows = within(
            screen.getByRole("table", { name: "Colours" })
        ).getAllByRole("row");
        // {G} ×4 and one of Deed's symbols ×2; four Forests and four Elves.
        expect(rows.at(-1)!.textContent).toMatch(/Green.*6.*8$/);
    });
});

describe("the sample hand", () => {
    it("deals seven and draws one more", () => {
        renderAt(WIDE);
        const hand = screen.getByRole("region", { name: "Sample hand" });
        const cards = () =>
            within(hand).getAllByRole("button", { name: /^1 / }).length;
        expect(cards()).toBe(7);
        fireEvent.click(
            within(hand).getByRole("button", { name: "Draw a card" })
        );
        expect(cards()).toBe(8);
        fireEvent.click(within(hand).getByRole("button", { name: "New hand" }));
        expect(cards()).toBe(7);
    });
});
