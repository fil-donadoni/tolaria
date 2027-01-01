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
    fireEvent.pointerMove(card, { ...pointer, clientX: x(to), clientY: 75 });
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
