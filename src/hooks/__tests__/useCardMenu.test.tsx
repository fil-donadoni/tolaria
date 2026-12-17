// The gesture half of the Card Menu (issue #11652): when a click opens it,
// when a click passes through to the card, and when an open menu must go.
import { describe, it, expect, vi, afterEach } from "vitest";
import { createPortal } from "react-dom";
import { render, cleanup, fireEvent } from "@testing-library/react";
import type { ClickPlan } from "~/types/battlefield";
import { useCardMenu } from "../useCardMenu";

afterEach(cleanup);

const MANA: ClickPlan = {
    kind: "menu",
    items: [
        {
            id: "dual",
            oracleText: "{T}: Add {U} or {B}.",
            mana: [
                { index: 0, mana: { U: 1 }, route: "tap", costLabel: null },
                { index: 1, mana: { B: 1 }, route: "tap", costLabel: null },
            ],
        },
    ],
};

function Card({
    plan,
    onPlainClick,
    alwaysPlainClick,
}: {
    plan: ClickPlan;
    onPlainClick?: () => void;
    alwaysPlainClick?: boolean;
}) {
    const { menu, ...handlers } = useCardMenu({
        plan: () => plan,
        onActivate: () => {},
        onPlainClick,
        alwaysPlainClick,
    });
    return (
        <>
            <div data-testid="card" {...handlers} />
            {menu}
        </>
    );
}

const isOpen = () =>
    document.querySelector('[data-slot="card-menu-content"]') !== null;

describe("useCardMenu", () => {
    it("passes the click through when there is nothing to choose", () => {
        const onPlainClick = vi.fn();
        const { getByTestId } = render(
            <Card plan={{ kind: "today" }} onPlainClick={onPlainClick} />
        );
        fireEvent.click(getByTestId("card"));
        expect(onPlainClick).toHaveBeenCalledTimes(1);
        expect(isOpen()).toBe(false);
    });

    it("opens the menu instead of the plain click, and a second click closes it", () => {
        const onPlainClick = vi.fn();
        const { getByTestId } = render(
            <Card plan={MANA} onPlainClick={onPlainClick} />
        );
        fireEvent.click(getByTestId("card"));
        expect(isOpen()).toBe(true);
        expect(onPlainClick).not.toHaveBeenCalled();
        fireEvent.click(getByTestId("card"));
        expect(isOpen()).toBe(false);
    });

    it("closes when the choice is gone", () => {
        const view = render(<Card plan={MANA} />);
        fireEvent.click(view.getByTestId("card"));
        view.rerender(<Card plan={{ kind: "today" }} />);
        expect(isOpen()).toBe(false);
    });

    it("closes when the payment it was opened for ends, even if the same choice stands", () => {
        const view = render(<Card plan={{ ...MANA, paying: true }} />);
        fireEvent.click(view.getByTestId("card"));
        expect(isOpen()).toBe(true);
        view.rerender(<Card plan={MANA} />);
        expect(isOpen()).toBe(false);
    });

    it("on a Manual Board a mouse click also acts, a touch only opens", () => {
        const onPlainClick = vi.fn();
        const { getByTestId } = render(
            <Card plan={MANA} onPlainClick={onPlainClick} alwaysPlainClick />
        );
        fireEvent.click(getByTestId("card"));
        expect(onPlainClick).toHaveBeenCalledTimes(1);
        fireEvent.click(getByTestId("card"));
        onPlainClick.mockClear();
        fireEvent.touchStart(getByTestId("card"));
        fireEvent.click(getByTestId("card"));
        expect(onPlainClick).not.toHaveBeenCalled();
        expect(isOpen()).toBe(true);
    });

    it("a click inside something the card opened is not the card's click", () => {
        const onPlainClick = vi.fn();
        function WithDialog() {
            const { menu, ...handlers } = useCardMenu({
                plan: () => MANA,
                onActivate: () => {},
                onPlainClick,
            });
            return (
                <div {...handlers}>
                    {createPortal(<button>in a dialog</button>, document.body)}
                    {menu}
                </div>
            );
        }
        const { getByText } = render(<WithDialog />);
        fireEvent.click(getByText("in a dialog"));
        expect(isOpen()).toBe(false);
        expect(onPlainClick).not.toHaveBeenCalled();
    });
});
