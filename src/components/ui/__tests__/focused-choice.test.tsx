// The Focused Choice container (PRD issue #11621 § B, issue #11648): one
// dialog, one fixed layout, collapsible without losing what its body holds.
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { HOTKEYS, setHotkeyOverrides } from "~/lib/hotkeys";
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

const slot = (name: string) =>
    document.querySelector<HTMLElement>(`[data-slot-name="${name}"]`);
const footer = () =>
    document.querySelector<HTMLElement>("[data-focused-choice-footer]")!;
const button = (name: string) => screen.getByRole("button", { name });
const noop = () => {};

describe("FocusedChoice — where its controls are (issue #15260)", () => {
    it("puts the ways out on top and only the answers in the footer", () => {
        render(
            choice({
                cancel: { label: "Cancel", onClick: noop },
                onMenu: noop,
                alternative: { label: "Cast", onClick: noop },
                confirm: { label: "Cast with kicker", onClick: noop },
            })
        );
        const inFooter = [...footer().querySelectorAll("button")];
        expect(inFooter).toEqual([button("Cast"), button("Cast with kicker")]);
        const out = slot("ways-out")!;
        for (const name of ["Cancel", "Game menu", "Look at the board"])
            expect(out.contains(button(name))).toBe(true);
    });

    // It covers the board's right column, so it leaves no room for it: every
    // other dialog centres on the play area beside that column.
    it("spans the whole screen, the board's right column included", () => {
        render(choice());
        const popup = screen.getByRole("dialog").className.split(/\s+/);
        expect(popup).toContain("left-0!");
        expect(popup).toContain("right-0!");
        expect(popup).toContain("w-screen");
        expect(popup.filter((c) => c.includes("right-piles-w"))).toEqual([]);
    });

    it("centres the answers, one or two", () => {
        render(choice());
        expect(button("Done").parentElement!.className).toContain(
            "justify-center"
        );
    });

    it("draws no ghost button", () => {
        const ghost = (el: Element) => el.className.includes("btn-tone-ghost");
        render(
            choice({
                cancel: { label: "Cancel", onClick: noop },
                onMenu: noop,
                alternative: { label: "Mulligan", onClick: noop },
            })
        );
        const all = screen.getAllByRole("button");
        expect(all).toHaveLength(5);
        expect(all.filter(ghost)).toEqual([]);
    });

    it("says what an answer does without changing its name", () => {
        render(
            choice({
                confirm: { label: "Keep", hint: "Play on", onClick: noop },
            })
        );
        const describedBy = button("Keep").getAttribute("aria-describedby");
        expect(document.getElementById(describedBy!)?.textContent).toBe(
            "Play on"
        );
    });

    it("counts above the answers and states the table's status", () => {
        render(choice({ counter: "1 of 2", status: "Opponent: Deciding" }));
        expect(footer().contains(slot("counter"))).toBe(true);
        expect(slot("counter")!.textContent).toBe("1 of 2");
        expect(screen.getByRole("status").textContent).toBe(
            "Opponent: Deciding"
        );
    });
});

describe("FocusedChoice — N gives the other answer (issue #15260)", () => {
    const pressN = () =>
        fireEvent.keyDown(document.body, { key: "n", code: "KeyN" });

    it("only where the answer carries the skip key", () => {
        const onClick = vi.fn();
        const skip = { label: "Cast", onClick, keycap: HOTKEYS.skip };
        const { rerender } = render(choice({ alternative: skip }));
        pressN();
        expect(onClick).toHaveBeenCalledTimes(1);
        expect(button("Cast").getAttribute("aria-keyshortcuts")).toBe("N");

        rerender(choice({ alternative: { ...skip, keycap: undefined } }));
        pressN();
        rerender(choice({ alternative: { ...skip, disabled: true } }));
        pressN();
        rerender(choice({ alternative: skip, collapsed: true }));
        pressN();
        expect(onClick).toHaveBeenCalledTimes(1);
    });
});

describe("FocusedChoice — the footer", () => {
    it("keeps Enter from the board's hotkeys, and lets C through", () => {
        const onWindowKey = vi.fn();
        window.addEventListener("keydown", onWindowKey);
        render(choice());
        const done = screen.getByRole("button", { name: "Done" });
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

const SPACE = { key: " ", code: "Space" };

describe("FocusedChoice — Space confirms (issue #15417)", () => {
    afterEach(() => setHotkeyOverrides({}));

    function spy() {
        const onConfirm = vi.fn();
        const onWindowKey = vi.fn();
        window.addEventListener("keydown", onWindowKey);
        return {
            onConfirm,
            onWindowKey,
            done: () => window.removeEventListener("keydown", onWindowKey),
        };
    }

    it("submits once from a focused card, cancelling the keystroke", () => {
        const s = spy();
        render(
            choice({
                confirm: { label: "Done", onClick: s.onConfirm },
                children: <button type="button">card</button>,
            })
        );
        const card = screen.getByRole("button", { name: "card" });
        card.focus();
        expect(fireEvent.keyDown(card, SPACE)).toBe(false);
        expect(s.onConfirm).toHaveBeenCalledTimes(1);
        // The board's Pass priority hotkey never sees it.
        expect(s.onWindowKey).not.toHaveBeenCalled();
        s.done();
    });

    it("wins over Cancel, Look at the board and a checkbox", () => {
        const s = spy();
        const onCancel = vi.fn();
        const onCollapse = vi.fn();
        render(
            choice({
                onCollapse,
                cancel: { label: "Cancel", onClick: onCancel },
                confirm: { label: "Done", onClick: s.onConfirm },
                children: <input type="checkbox" aria-label="kicker" />,
            })
        );
        for (const el of [
            screen.getByRole("button", { name: "Cancel" }),
            screen.getByRole("button", { name: "Look at the board" }),
            screen.getByRole("checkbox", { name: "kicker" }),
        ]) {
            fireEvent.keyDown(el, SPACE);
            fireEvent.keyUp(el, SPACE);
        }
        expect(s.onConfirm).toHaveBeenCalledTimes(3);
        expect(onCancel).not.toHaveBeenCalled();
        expect(onCollapse).not.toHaveBeenCalled();
        s.done();
    });

    it("does nothing while Confirm is disabled, and passes nothing on", () => {
        const s = spy();
        render(
            choice({
                confirm: {
                    label: "Done",
                    onClick: s.onConfirm,
                    disabled: true,
                },
            })
        );
        expect(
            fireEvent.keyDown(
                screen.getByRole("button", { name: "Done" }),
                SPACE
            )
        ).toBe(false);
        expect(s.onConfirm).not.toHaveBeenCalled();
        expect(s.onWindowKey).not.toHaveBeenCalled();
        s.done();
    });

    it("ignores auto-repeat", () => {
        const s = spy();
        render(choice({ confirm: { label: "Done", onClick: s.onConfirm } }));
        const done = screen.getByRole("button", { name: "Done" });
        fireEvent.keyDown(done, SPACE);
        fireEvent.keyDown(done, { ...SPACE, repeat: true });
        fireEvent.keyDown(done, { ...SPACE, repeat: true });
        expect(s.onConfirm).toHaveBeenCalledTimes(1);
        s.done();
    });

    it("leaves a text field its space, and a number field confirms", () => {
        const s = spy();
        render(
            choice({
                confirm: { label: "Done", onClick: s.onConfirm },
                children: (
                    <>
                        <input type="text" aria-label="name" />
                        <input type="number" aria-label="amount" />
                    </>
                ),
            })
        );
        expect(fireEvent.keyDown(screen.getByLabelText("name"), SPACE)).toBe(
            true
        );
        expect(s.onConfirm).not.toHaveBeenCalled();
        fireEvent.keyDown(screen.getByLabelText("amount"), SPACE);
        expect(s.onConfirm).toHaveBeenCalledTimes(1);
        s.done();
    });

    it("does not answer a collapsed choice", () => {
        const s = spy();
        render(
            choice({
                collapsed: true,
                confirm: { label: "Done", onClick: s.onConfirm },
            })
        );
        fireEvent.keyDown(document.body, SPACE);
        expect(s.onConfirm).not.toHaveBeenCalled();
        s.done();
    });

    it("follows a remapped confirm key, and frees Space", () => {
        const s = spy();
        setHotkeyOverrides({ passPriority: "G" });
        render(choice({ confirm: { label: "Done", onClick: s.onConfirm } }));
        fireEvent.keyDown(document.body, SPACE);
        expect(s.onConfirm).not.toHaveBeenCalled();
        fireEvent.keyDown(document.body, { key: "g", code: "KeyG" });
        expect(s.onConfirm).toHaveBeenCalledTimes(1);
        s.done();
    });

    it("leaves a choice with no confirm button to the board", () => {
        const s = spy();
        render(choice({ confirm: undefined }));
        fireEvent.keyDown(document.body, SPACE);
        expect(s.onWindowKey).toHaveBeenCalledTimes(1);
        s.done();
    });

    it("Enter toggles a checkbox and presses nothing else", () => {
        const s = spy();
        render(
            choice({
                confirm: { label: "Done", onClick: s.onConfirm },
                children: <input type="checkbox" aria-label="kicker" />,
            })
        );
        const box = screen.getByRole("checkbox", {
            name: "kicker",
        }) as HTMLInputElement;
        fireEvent.keyDown(box, { key: "Enter", code: "Enter" });
        expect(box.checked).toBe(true);
        expect(s.onConfirm).not.toHaveBeenCalled();
        s.done();
    });

    it("draws the confirm keycap on every confirm button", () => {
        render(choice());
        const done = screen.getByRole("button", { name: "Done" });
        expect(done.getAttribute("aria-keyshortcuts")).toBe("Space");
    });
});
