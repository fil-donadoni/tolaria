// @vitest-environment happy-dom
// The Decks section's one-Format shelf and its rail (issue #11692).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FORMAT_RULES } from "@convex/formats";
import type { LobbyDeck } from "~/lib/deckTypes";
import { SHELF_FORMATS } from "~/lib/deckShelfFormats";
import HomeDecksSection from "../home-decks-section";

vi.mock("@tanstack/react-router", () => ({
    Link: ({ to, children, ...rest }: Record<string, unknown>) => (
        <a href={to as string} {...rest}>
            {children as never}
        </a>
    ),
}));
// A tile is not under test here: one line per deck.
vi.mock("../deck-tile", () => ({
    default: ({ deck }: { deck: LobbyDeck }) => (
        <div data-testid="tile">{deck.name}</div>
    ),
}));

const [FIRST, SECOND, THIRD] = SHELF_FORMATS;

function deck(
    id: string,
    format: string,
    kind: "user" | "preset" = "user"
): LobbyDeck {
    return {
        kind,
        presetId: id,
        name: `Deck ${id}`,
        format,
        colors: [],
        cards: [],
        sideboard: [],
        featuredCardId: null,
        isLegal: true,
        reasons: [],
    } as unknown as LobbyDeck;
}

const DECKS = [
    deck("a-mine", FIRST),
    deck("a-preset", FIRST, "preset"),
    deck("b-mine", SECOND),
    deck("lim", "limited"),
];

const mount = (decks: LobbyDeck[] = DECKS, onNew = () => {}) =>
    render(<HomeDecksSection decks={decks} onOpen={() => {}} onNew={onNew} />);
const tiles = () => screen.queryAllByTestId("tile").map((t) => t.textContent);
const radio = (format: string) => {
    const label = FORMAT_RULES[format as keyof typeof FORMAT_RULES].label;
    const found = screen
        .getAllByRole("radio")
        .find((r) => r.textContent?.startsWith(label));
    if (!found) throw new Error(`no rail entry for ${label}`);
    return found;
};

describe("HomeDecksSection shelf", () => {
    beforeEach(() => localStorage.clear());
    afterEach(cleanup);

    it("a new player lands on the first Format with its presets", () => {
        mount();
        expect(radio(FIRST).getAttribute("aria-checked")).toBe("true");
        expect(tiles()).toEqual(["Deck a-mine", "Deck a-preset"]);
    });

    it("never shows two Formats together nor a Limited deck", () => {
        mount();
        expect(tiles()).not.toContain("Deck b-mine");
        expect(tiles()).not.toContain("Deck lim");
        fireEvent.click(radio(SECOND));
        expect(tiles()).toEqual(["Deck b-mine"]);
    });

    it("has no 'all' entry, in the fixed order, counting mine + presets", () => {
        mount();
        const radios = screen.getAllByRole("radio");
        expect(radios).toHaveLength(SHELF_FORMATS.length);
        expect(radios.map((r) => r.textContent)).toEqual(
            SHELF_FORMATS.map((f) => {
                const mine = DECKS.filter(
                    (d) => d.format === f && d.kind === "user"
                ).length;
                const presets = DECKS.filter(
                    (d) => d.format === f && d.kind !== "user"
                ).length;
                return `${FORMAT_RULES[f].label}${mine} + ${presets}`;
            })
        );
    });

    it("links to the Limited archive with its count", () => {
        mount();
        const link = screen.getByRole("link", { name: /Limited decks/ });
        expect(link.getAttribute("href")).toBe("/limited/decks");
        expect(link.textContent).toContain("1");
    });

    it("an empty Format stays in the rail and shows the empty state", () => {
        mount();
        fireEvent.click(radio(THIRD));
        expect(radio(THIRD)).toBeTruthy();
        expect(tiles()).toEqual([]);
        expect(
            screen.getByText(`No ${FORMAT_RULES[THIRD].label} decks yet.`)
        ).toBeTruthy();
    });

    it("remembers the last chosen Format on this device", () => {
        const first = mount();
        fireEvent.click(radio(SECOND));
        first.unmount();
        mount();
        expect(radio(SECOND).getAttribute("aria-checked")).toBe("true");
        expect(tiles()).toEqual(["Deck b-mine"]);
    });

    it("ignores a remembered 'all' or 'limited' from the old select", () => {
        localStorage.setItem("tolaria:deckFormatFilter", "limited");
        mount();
        expect(radio(FIRST).getAttribute("aria-checked")).toBe("true");
    });

    it("seeds a new deck with the shelf's Format", () => {
        const onNew = vi.fn();
        mount(DECKS, onNew);
        fireEvent.click(radio(SECOND));
        fireEvent.click(screen.getByRole("button", { name: "+ New Deck" }));
        expect(onNew).toHaveBeenCalledWith(SECOND);
    });
});
