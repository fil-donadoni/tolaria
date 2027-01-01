// Sorting the opening hand by drag (issue #15260): only how it is shown, and the
// hand on the board keeps the order.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
import type { CardInstance } from "~/types/game";
import { clearHandOrder, useHandOrder } from "~/hooks/useHandOrder";
import OpeningHandCards from "../opening-hand-cards";

const CARDS = ["a", "b", "c", "d"].map(
    (id) => ({ id, card: { id: `def-${id}` } }) as CardInstance
);
const WIDTH = 100;

function Hand({ onToggle }: { onToggle?: (id: string) => void }) {
    const { order, setOrder } = useHandOrder(
        "me",
        CARDS.map((c) => c.id)
    );
    return (
        <OpeningHandCards
            cards={order.map((id) => CARDS.find((c) => c.id === id)!)}
            onSort={setOrder}
            onToggle={onToggle}
        />
    );
}
/** Another view of the same hand: the board's. */
function Board() {
    const { order } = useHandOrder("me", ["a", "b", "c", "d"]);
    return <output>{order.join("")}</output>;
}

const nodes = () => [
    ...document.querySelectorAll<HTMLElement>("[data-opening-hand-card]"),
];
const shown = () =>
    nodes()
        .map((n) => n.dataset.openingHandCard)
        .join("");
const pointer = { pointerId: 1, button: 0, pointerType: "mouse" };

function drag(from: number, to: number) {
    const card = nodes()[from];
    const x = (i: number) => i * WIDTH + WIDTH / 2;
    fireEvent.pointerDown(card, { ...pointer, clientX: x(from), clientY: 70 });
    fireEvent.pointerMove(card, {
        ...pointer,
        buttons: 1,
        clientX: x(to),
        clientY: 75,
    });
    fireEvent.pointerUp(card, { ...pointer, clientX: x(to), clientY: 75 });
    fireEvent.click(card);
    act(() => void vi.runAllTimers());
}

describe("sorting the opening hand", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(
            HTMLElement.prototype,
            "getBoundingClientRect"
        ).mockImplementation(function (this: HTMLElement) {
            return new DOMRect(nodes().indexOf(this) * WIDTH, 0, WIDTH, 140);
        });
        HTMLElement.prototype.setPointerCapture = vi.fn();
    });
    afterEach(() => {
        clearHandOrder("me");
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("moves the card to the place it is dropped on, on the board too", () => {
        render(
            <>
                <Hand />
                <Board />
            </>
        );
        drag(0, 2);
        expect(shown()).toBe("bcad");
        expect(document.querySelector("output")!.textContent).toBe("bcad");
        drag(3, 0);
        expect(shown()).toBe("dbca");
        // A new hand starts unsorted.
        act(() => clearHandOrder("me"));
        expect(shown()).toBe("abcd");
    });

    // A mouse is captured only once it has travelled: until then its events go
    // to whatever card is under it.
    it("a fast flick never drags the card beside the one pressed", () => {
        render(<Hand />);
        const at = (x: number) => ({
            ...pointer,
            buttons: 1,
            clientX: x,
            clientY: 70,
        });
        fireEvent.pointerDown(nodes()[0], at(95));
        // From the press on, the pointer belongs to the pressed card.
        expect(
            vi.mocked(HTMLElement.prototype.setPointerCapture).mock.contexts
        ).toEqual([nodes()[0]]);
        fireEvent.pointerMove(nodes()[1], at(250));
        fireEvent.pointerUp(nodes()[1], at(250));
        act(() => void vi.runAllTimers());
        expect(shown()).toBe("abcd");
    });

    it("a press released outside the cards starts no drag later", () => {
        render(<Hand />);
        fireEvent.pointerDown(nodes()[0], {
            ...pointer,
            clientX: 95,
            clientY: 70,
        });
        fireEvent.pointerMove(nodes()[0], {
            ...pointer,
            buttons: 0,
            clientX: 30,
            clientY: 70,
        });
        fireEvent.pointerMove(nodes()[0], {
            ...pointer,
            buttons: 0,
            clientX: 250,
            clientY: 70,
        });
        fireEvent.pointerUp(nodes()[0], {
            ...pointer,
            clientX: 250,
            clientY: 70,
        });
        act(() => void vi.runAllTimers());
        expect(shown()).toBe("abcd");
    });

    it("saves the order at the drop, even if the scene leaves at once", () => {
        const { rerender } = render(
            <>
                <Hand />
                <Board />
            </>
        );
        const at = (x: number) => ({
            ...pointer,
            buttons: 1,
            clientX: x,
            clientY: 70,
        });
        fireEvent.pointerDown(nodes()[0], at(50));
        fireEvent.pointerMove(nodes()[0], at(250));
        fireEvent.pointerUp(nodes()[0], at(250));
        rerender(
            <>
                {null}
                <Board />
            </>
        );
        expect(document.querySelector("output")!.textContent).toBe("bcad");
    });

    it("a drag picks nothing for the bottom, a click still does", () => {
        const onToggle = vi.fn();
        render(<Hand onToggle={onToggle} />);
        drag(1, 2);
        expect(shown()).toBe("acbd");
        expect(onToggle).not.toHaveBeenCalled();
        fireEvent.click(nodes()[0]);
        expect(onToggle).toHaveBeenCalledWith("a");
    });
});
