// The Focused Choice container (PRD issue #11621 § B, issue #11648): one
// dialog, one fixed footer, collapsible without losing what its body holds.
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import FocusedChoice from "../focused-choice";

type Props = React.ComponentProps<typeof FocusedChoice>;

function choice(over: Partial<Props> = {}) {
    return (
        <FocusedChoice
            collapsed={false}
            onCollapse={() => {}}
            title="Scry"
            subtitle="Look at the top two cards"
            confirm={{ label: "Done", onClick: () => {} }}
            {...over}
        >
            {over.children ?? <p>body</p>}
        </FocusedChoice>
    );
}

/** A body whose state would be lost by an unmount. */
function CountingBody() {
    const [n, setN] = useState(0);
    return (
        <button type="button" onClick={() => setN(n + 1)}>
            picked {n}
        </button>
    );
}

const slots = () =>
    [
        ...document.querySelectorAll<HTMLElement>(
            "[data-focused-choice-footer] [data-slot-name]"
        ),
    ].map((el) => el.dataset.slotName);

describe("FocusedChoice — the footer", () => {
    it("on a phone, a choice with no Cancel gives the counter the whole top row (issue #11650)", () => {
        const slot = (name: string) =>
            document.querySelector<HTMLElement>(`[data-slot-name="${name}"]`)!;
        const { unmount } = render(choice({ counter: "1 of 2" }));
        // The slot stays mounted (desktop keeps its place) but takes no cell.
        expect(slot("cancel").classList.contains("hidden")).toBe(true);
        expect(slot("counter").classList.contains("col-span-2")).toBe(true);
        expect(slot("counter").classList.contains("max-sm:hidden")).toBe(false);
        unmount();

        const withCancel = render(
            choice({
                counter: "1 of 2",
                cancel: { label: "Cancel", onClick: () => {} },
            })
        );
        expect(slot("cancel").classList.contains("hidden")).toBe(false);
        expect(slot("counter").classList.contains("col-span-2")).toBe(false);
        withCancel.unmount();

        // Nothing counted and nothing to cancel: no top row at all.
        render(choice());
        expect(slot("counter").classList.contains("max-sm:hidden")).toBe(true);
    });

    it("keeps the same slots in the same order whatever the choice offers", () => {
        const { unmount } = render(choice());
        const forced = slots();
        unmount();
        render(
            choice({
                cancel: { label: "Cancel", onClick: () => {} },
                counter: "1 of 2",
            })
        );
        expect(forced).toEqual(["look", "cancel", "counter", "confirm"]);
        expect(slots()).toEqual(forced);
    });

    it("keeps Space and Enter from the board's hotkeys, and lets C through", () => {
        const onWindowKey = vi.fn();
        window.addEventListener("keydown", onWindowKey);
        render(choice());
        const done = screen.getByRole("button", { name: "Done" });
        // The board cancels both keys whatever their target, which would leave
        // a focused button dead.
        expect(fireEvent.keyDown(done, { key: " ", code: "Space" })).toBe(true);
        fireEvent.keyDown(done, { key: "Enter", code: "Enter" });
        fireEvent.keyDown(screen.getByText("body"), { key: "Enter" });
        expect(onWindowKey).not.toHaveBeenCalled();
        fireEvent.keyDown(done, { key: "c", code: "KeyC" });
        expect(onWindowKey).toHaveBeenCalledTimes(1);
        window.removeEventListener("keydown", onWindowKey);
    });

    it("offers no Cancel on a forced choice, and shows the counter it is given", () => {
        render(choice({ counter: "1 of 2" }));
        expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
        expect(screen.getByText("1 of 2")).toBeTruthy();
    });

    it("fires each action once, and a disabled Confirm not at all", () => {
        const onCollapse = vi.fn();
        const onCancel = vi.fn();
        const onConfirm = vi.fn();
        const props = {
            onCollapse,
            cancel: { label: "Cancel", onClick: onCancel },
        };
        const { rerender } = render(
            choice({ ...props, confirm: { label: "Done", onClick: onConfirm } })
        );
        fireEvent.click(
            screen.getByRole("button", { name: "Look at the board" })
        );
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        fireEvent.click(screen.getByRole("button", { name: "Done" }));
        expect(onCollapse).toHaveBeenCalledTimes(1);
        expect(onCancel).toHaveBeenCalledTimes(1);
        expect(onConfirm).toHaveBeenCalledTimes(1);
        rerender(
            choice({
                ...props,
                confirm: { label: "Done", onClick: onConfirm, disabled: true },
            })
        );
        fireEvent.click(screen.getByRole("button", { name: "Done" }));
        expect(onConfirm).toHaveBeenCalledTimes(1);
    });
});

describe("FocusedChoice — the surface", () => {
    it("draws no frame: the choice sits on the blurred board", () => {
        render(choice());
        const popup = screen.getByRole("dialog");
        expect(popup.querySelector(".panel-physical")).toBeNull();
        expect(popup.classList.contains("bg-transparent")).toBe(true);
        expect(popup.classList.contains("bg-popover")).toBe(false);
        expect(
            document.querySelector('[data-slot="dialog-overlay"]')?.classList
        ).toContain("modal-scrim");
    });
});

describe("FocusedChoice — collapse and restore", () => {
    it("leaves the screen while collapsed and comes back with its body's state", () => {
        const body = <CountingBody />;
        const { rerender } = render(choice({ children: body }));
        fireEvent.click(screen.getByRole("button", { name: "picked 0" }));
        rerender(choice({ children: body, collapsed: true }));
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(screen.queryByRole("button", { name: "picked 1" })).toBeNull();
        rerender(choice({ children: body }));
        expect(screen.getByRole("dialog", { name: "Scry" })).toBeTruthy();
        expect(screen.getByRole("button", { name: "picked 1" })).toBeTruthy();
    });

    it("Escape neither answers nor collapses it", () => {
        const onCollapse = vi.fn();
        const onCancel = vi.fn();
        render(
            choice({
                onCollapse,
                cancel: { label: "Cancel", onClick: onCancel },
            })
        );
        fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
        expect(onCollapse).not.toHaveBeenCalled();
        expect(onCancel).not.toHaveBeenCalled();
        expect(screen.getByRole("dialog")).toBeTruthy();
    });
});
