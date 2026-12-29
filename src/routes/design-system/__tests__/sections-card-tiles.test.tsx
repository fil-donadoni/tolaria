// The design-system page's card tile specimens (issue #11638): one tile per
// size × context, then one per declared state, each mounted behind its opener.
// Closed, the section holds no printed face: the census page and every
// `dlg-*` / `pick-*` row `check:ui` walks on it are not flagged `cards`.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import {
    CARD_TILE_CONTEXTS,
    CARD_TILE_SIZES,
} from "@/components/cards/cardTileVariants";
import { CardTilesSection } from "../sections-card-tiles";

afterEach(cleanup);

function openSpecimen(container: HTMLElement, slug: string) {
    const opener = container.querySelector<HTMLElement>(
        `[data-card-tile-opener="${slug}"]`
    );
    expect(opener).not.toBeNull();
    fireEvent.click(opener!);
}

describe("CardTilesSection — card tile specimens", () => {
    it("mounts no card tile until an opener is pressed", () => {
        const { container } = render(<CardTilesSection />);
        expect(
            container.querySelectorAll(
                '[data-card-tile-specimen], [data-card-tile-state], [data-card-face="printed"]'
            )
        ).toHaveLength(0);
    });

    it("draws every size in every context", () => {
        const { container } = render(<CardTilesSection />);
        openSpecimen(container, "size-context");
        const drawn = [
            ...container.querySelectorAll<HTMLElement>(
                "[data-card-tile-specimen]"
            ),
        ].map((t) => t.dataset.cardTileSpecimen);
        const expected = CARD_TILE_CONTEXTS.flatMap((c) =>
            CARD_TILE_SIZES.map((s) => `${c}-${s}`)
        );
        expect(drawn.sort()).toEqual(expected.sort());
    });

    it("draws the selected, pending, unavailable and count states", () => {
        const { container } = render(<CardTilesSection />);
        openSpecimen(container, "states");
        const states = [
            ...container.querySelectorAll<HTMLElement>(
                "[data-card-tile-state]"
            ),
        ].map((t) => t.dataset.cardTileState);
        for (const s of ["selected", "pending", "unavailable", "count"]) {
            expect(states).toContain(s);
        }
    });

    it("shows the deck card's click rule: pointing leaves the selection, a click moves it", () => {
        const { container } = render(<CardTilesSection />);
        openSpecimen(container, "deck-card");
        const cards = [
            ...container.querySelectorAll<HTMLElement>("button[aria-label]"),
        ].filter((b) => /^\d+ /.test(b.getAttribute("aria-label")!));
        const selected = () =>
            cards.map((c) => c.getAttribute("aria-current")).indexOf("true");
        const before = selected();
        fireEvent.pointerEnter(cards[1]);
        fireEvent.mouseOver(cards[1]);
        fireEvent.focus(cards[1]);
        expect(selected()).toBe(before);
        fireEvent.click(cards[1]);
        expect(selected()).toBe(1);
        expect(cards[2].getAttribute("aria-label")).toMatch(/, not legal$/);
    });
});
