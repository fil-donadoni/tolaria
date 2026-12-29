// The one deck tile (PRD #11621 §I, issue #11639): both variants paint the
// deck's Featured art, and the caller's activation decides what a click does.
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { LobbyDeck } from "~/lib/deckTypes";
import DeckTile from "../deck-tile";

vi.mock("@tanstack/react-router", () => ({
    Link: ({
        params,
        children,
        ...rest
    }: {
        params: { slug: string };
        children: ReactNode;
    }) => (
        <a {...rest} href={`/decks/${params.slug}`}>
            {children}
        </a>
    ),
}));

const REAL_CARD_ID = "d05b92bd-797e-413f-a8b0-32e0937a1ee0";

function deck(overrides: Partial<LobbyDeck> = {}): LobbyDeck {
    return {
        kind: "preset",
        presetId: "p1",
        name: "Red Beats",
        format: "old-school",
        colors: ["R"],
        cards: [],
        featuredCardId: REAL_CARD_ID,
        isLegal: true,
        reasons: [],
        ...overrides,
    } as LobbyDeck;
}

afterEach(cleanup);

describe("DeckTile — featured art in every variant", () => {
    it.each([
        [
            "shelf",
            <DeckTile
                key="s"
                variant="shelf"
                deck={deck()}
                activation={{ kind: "open", onOpen: vi.fn() }}
            />,
        ],
        [
            "row link",
            <DeckTile
                key="r"
                variant="row"
                deck={deck()}
                context="archive"
                activation={{ kind: "link" }}
            />,
        ],
    ])("%s paints the Featured Card's art", (_name, tile) => {
        const { container } = render(tile);
        expect(
            container.querySelector("img[src*='art_crop']")!.getAttribute("src")
        ).toContain(REAL_CARD_ID);
    });
});

describe("DeckTile — shelf activation", () => {
    it("a select tile selects, and an illegal one cannot be selected", () => {
        const onSelect = vi.fn();
        const { rerender } = render(
            <DeckTile
                variant="shelf"
                deck={deck()}
                activation={{ kind: "select", onSelect }}
            />
        );
        fireEvent.click(
            screen.getByRole("button", { name: "Select Red Beats" })
        );
        expect(onSelect).toHaveBeenCalledWith("p1");

        rerender(
            <DeckTile
                variant="shelf"
                deck={deck({ isLegal: false })}
                activation={{ kind: "select", onSelect }}
            />
        );
        const blocked = screen.getByRole("button", {
            name: "Select Red Beats",
        }) as HTMLButtonElement;
        expect(blocked.disabled).toBe(true);
        expect(screen.getByText("Illegal")).toBeTruthy();
    });

    it("an open tile opens even when the deck is illegal", () => {
        const onOpen = vi.fn();
        render(
            <DeckTile
                variant="shelf"
                deck={deck({ isLegal: false })}
                meta="Old School"
                activation={{ kind: "open", onOpen }}
            />
        );
        fireEvent.click(screen.getByRole("button", { name: /Red Beats/ }));
        expect(onOpen).toHaveBeenCalledWith("p1");
        expect(screen.getByText("Old School")).toBeTruthy();
    });
});

describe("DeckTile — an illegal deck in the lobby (issue #15196)", () => {
    it.each(["shelf", "row"] as const)("is red as a %s", (variant) => {
        const tile = (isLegal: boolean) =>
            variant === "shelf" ? (
                <DeckTile
                    variant="shelf"
                    deck={deck({ isLegal })}
                    activation={{ kind: "open", onOpen: vi.fn() }}
                />
            ) : (
                <DeckTile
                    variant="row"
                    deck={deck({ isLegal })}
                    context="archive"
                    activation={{ kind: "link" }}
                />
            );
        const { container, rerender } = render(tile(true));
        const red = () =>
            container.querySelectorAll(".border-danger\\!").length;
        expect(red()).toBe(0);
        rerender(tile(false));
        expect(red()).toBe(1);
        expect(screen.getByText(/Illegal/)).toBeTruthy();
    });
});
