// The Card Menu's own dismissal (issue #11652): it has no trigger part, so
// base-ui's hover bookkeeping must not close it under a moving pointer.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { CardMenu, CardMenuBar, CardMenuContent } from "../card-menu";

afterEach(cleanup);

describe("CardMenu dismissal", () => {
    it("stays when the pointer leaves it, and closes on a press outside", () => {
        const onClose = vi.fn();
        render(
            <CardMenu onClose={onClose}>
                <CardMenuContent placement="beside" anchor={null}>
                    <CardMenuBar>Pick</CardMenuBar>
                </CardMenuContent>
            </CardMenu>
        );
        const menu = document.querySelector<HTMLElement>(
            '[data-slot="card-menu-content"]'
        )!;
        // Native events: base-ui listens on the element itself.
        for (const el of [menu, menu.parentElement!])
            el.dispatchEvent(new MouseEvent("mouseleave"));
        expect(onClose).not.toHaveBeenCalled();

        fireEvent.pointerDown(document.body, { pointerType: "mouse" });
        fireEvent.mouseDown(document.body);
        fireEvent.click(document.body);
        expect(onClose).toHaveBeenCalled();
    });
});
