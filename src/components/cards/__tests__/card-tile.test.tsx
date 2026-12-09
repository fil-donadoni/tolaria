// The one card tile (issue #11638, PRD #11621 § E/I): what a player sees and
// what a click does, per declared state and per caller-supplied behaviour.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DragDropProvider } from "@dnd-kit/react";

vi.mock("../card-preview", () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import CardTile, { type CardTileProps } from "../card-tile";
import { getByHint } from "~/lib/__tests__/hint-queries";

const BOLT_ID = "d573ef03-4730-45aa-93dd-e45ac1dbaf4a";

afterEach(cleanup);

function renderTile(props: Partial<CardTileProps> = {}) {
    return render(
        <DragDropProvider>
            <CardTile
                cardId={BOLT_ID}
                size="small"
                context="preview"
                title="Lightning Bolt"
                {...props}
            />
        </DragDropProvider>
    );
}

const tile = () => getByHint(document.body, "Lightning Bolt");

describe("CardTile — the element follows the behaviour the caller supplies", () => {
    it("a draggable is a focusable role=button div; a click reaches the caller", () => {
        const onClick = vi.fn();
        renderTile({
            context: "zone",
            onClick,
            drag: { id: "d1", data: { kind: "main" } },
        });
        expect(tile().tagName).toBe("DIV");
        expect(tile().getAttribute("role")).toBe("button");
        expect(tile().tabIndex).toBe(0);
        fireEvent.click(tile());
        expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("a clickable non-draggable is a native button; double-click is the caller's too", () => {
        const onClick = vi.fn();
        const onDoubleClick = vi.fn();
        renderTile({ onClick, onDoubleClick });
        expect(tile().tagName).toBe("BUTTON");
        fireEvent.click(tile());
        fireEvent.doubleClick(tile());
        expect(onClick).toHaveBeenCalledTimes(1);
        expect(onDoubleClick).toHaveBeenCalledTimes(1);
    });

    it("with no behaviour it is a plain box: no role, no tab stop", () => {
        renderTile();
        expect(tile().getAttribute("role")).toBeNull();
        expect(tile().hasAttribute("tabindex")).toBe(false);
    });

    it("Enter activates a search tile but not a pack tile (the draft's own keyboard owns Enter)", () => {
        const onSearch = vi.fn();
        renderTile({
            context: "search",
            onClick: onSearch,
            drag: { id: "s", data: {} },
        });
        fireEvent.keyDown(tile(), { key: "Enter" });
        expect(onSearch).toHaveBeenCalledTimes(1);
        cleanup();

        const onPack = vi.fn();
        renderTile({
            context: "pack",
            onClick: onPack,
            drag: { id: "p", data: {} },
        });
        fireEvent.keyDown(tile(), { key: "Enter" });
        expect(onPack).not.toHaveBeenCalled();
    });

    it("only a zone tile joins the arrow-key grid", () => {
        renderTile({
            context: "zone",
            onClick: () => {},
            drag: { id: "z", data: {} },
        });
        expect(tile().hasAttribute("data-card-tile")).toBe(true);
        cleanup();
        renderTile({
            context: "search",
            onClick: () => {},
            drag: { id: "s", data: {} },
        });
        expect(tile().hasAttribute("data-card-tile")).toBe(false);
    });
});

describe("CardTile — declared states", () => {
    it("selected draws the selection ring; unselected draws none", () => {
        renderTile({ selected: true });
        expect(screen.getByTestId("selection-ring")).toBeTruthy();
        cleanup();
        renderTile();
        expect(screen.queryByTestId("selection-ring")).toBeNull();
    });

    it("pending takes the tile out of the tab order and marks it disabled", () => {
        renderTile({
            context: "pack",
            pending: true,
            onClick: () => {},
            drag: { id: "p", data: {} },
        });
        expect(tile().tabIndex).toBe(-1);
        expect(tile().getAttribute("aria-disabled")).toBe("true");
    });

    it("unavailable drops every gesture the caller supplied", () => {
        const onClick = vi.fn();
        renderTile({
            context: "search",
            unavailable: true,
            onClick,
            drag: { id: "u", data: {} },
        });
        expect(tile().getAttribute("role")).toBeNull();
        expect(tile().getAttribute("aria-disabled")).toBe("true");
        fireEvent.click(tile());
        expect(onClick).not.toHaveBeenCalled();
    });

    it("count draws a ×N label only above one copy", () => {
        const { container } = renderTile({ count: 3 });
        expect(
            container.querySelector("[data-slot=card-count]")!.textContent
        ).toBe("×3");
        cleanup();
        const single = renderTile({ count: 1 });
        expect(
            single.container.querySelector("[data-slot=card-count]")
        ).toBeNull();
    });

    it("the engine's signal paints before the player's selection", () => {
        renderTile({ selected: true, signal: "default-pick" });
        const signal = screen.getByTestId("default-pick-ring");
        const selection = screen.getByTestId("selection-ring");
        expect(
            signal.compareDocumentPosition(selection) &
                Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy();
    });

    it("a card with no definition shows its name instead of a blank face", () => {
        renderTile({ cardId: null, fallback: { name: "Amulet of Quoz" } });
        expect(screen.getByText("Amulet of Quoz")).toBeTruthy();
    });
});
