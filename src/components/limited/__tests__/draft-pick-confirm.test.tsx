// The desktop confirm slot (issue #11658): one fixed-width slot, the same two
// buttons whether or not a card is selected, so nothing moves on selection.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, cleanup, screen } from "@testing-library/react";
import DraftPickConfirm from "../draft-room/draft-pick-confirm";

afterEach(cleanup);

const noop = () => {};

describe("DraftPickConfirm", () => {
    it("is quiet with nothing selected: both buttons present and disabled", () => {
        render(
            <DraftPickConfirm
                cardName={null}
                disabled={false}
                onPick={noop}
                onPickToSideboard={noop}
            />
        );
        expect(
            (screen.getByRole("button", { name: "Pick" }) as HTMLButtonElement)
                .disabled
        ).toBe(true);
        expect(
            (
                screen.getByRole("button", {
                    name: "To sideboard",
                }) as HTMLButtonElement
            ).disabled
        ).toBe(true);
    });

    it("names the selected card and picks on click", () => {
        const onPick = vi.fn();
        const onSide = vi.fn();
        render(
            <DraftPickConfirm
                cardName="Lightning Bolt"
                disabled={false}
                onPick={onPick}
                onPickToSideboard={onSide}
            />
        );
        fireEvent.click(
            screen.getByRole("button", { name: "Pick Lightning Bolt" })
        );
        fireEvent.click(screen.getByRole("button", { name: "To sideboard" }));
        expect(onPick).toHaveBeenCalledTimes(1);
        expect(onSide).toHaveBeenCalledTimes(1);
    });

    it("keeps the same slot width and truncates a long name instead of wrapping", () => {
        const { container, rerender } = render(
            <DraftPickConfirm
                cardName={null}
                disabled={false}
                onPick={noop}
                onPickToSideboard={noop}
            />
        );
        const slotClass = container.firstElementChild?.className;
        rerender(
            <DraftPickConfirm
                cardName="Our Market Research Shows That Players Like Really Long Card Names"
                disabled={false}
                onPick={noop}
                onPickToSideboard={noop}
            />
        );
        expect(container.firstElementChild?.className).toBe(slotClass);
        expect(slotClass).toContain("w-80");
        expect(container.querySelector(".truncate")).not.toBeNull();
    });

    it("is disabled while a pick is in flight", () => {
        render(
            <DraftPickConfirm
                cardName="Lightning Bolt"
                disabled
                onPick={noop}
                onPickToSideboard={noop}
            />
        );
        expect(
            (
                screen.getByRole("button", {
                    name: "Pick Lightning Bolt",
                }) as HTMLButtonElement
            ).disabled
        ).toBe(true);
    });
});
