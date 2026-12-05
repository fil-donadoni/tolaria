import { afterAll, afterEach, describe, it, expect, vi } from "vitest";
import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import { HOTKEYS } from "~/lib/hotkeys";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from "../dropdown-menu";

// A modal base-ui popup locks scroll with an inline style on the shared body
// and a one-off stylesheet in the head (dom-shared, issue #10106).
afterEach(() => {
    document.body.removeAttribute("style");
});
afterAll(() => {
    document.head
        .querySelectorAll('style[data-href^="base-ui-"]')
        .forEach((node) => node.remove());
});

/** THE dropdown menu (PRD #11621 §I, issue #11623) on the one menu row.
 *  Driven through the real exported components; assertions are what a
 *  player observes — the menu appearing, an action firing, focus — never a
 *  class. */
function renderMenu(onEdit = vi.fn(), onDelete = vi.fn()) {
    render(
        <DropdownMenu>
            <DropdownMenuTrigger>Deck actions</DropdownMenuTrigger>
            <DropdownMenuContent>
                <DropdownMenuItem onClick={onEdit}>
                    Edit deck
                    <DropdownMenuShortcut hotkey={HOTKEYS.passTurn} />
                </DropdownMenuItem>
                <DropdownMenuItem disabled>Duplicate</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={onDelete}>
                    Delete deck
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
    return screen.getByRole("button", { name: "Deck actions" });
}

/** base-ui opens a menu on press: pointer + mouse down, then click. */
function press(el: Element) {
    fireEvent.pointerDown(el, { pointerType: "mouse", button: 0 });
    fireEvent.mouseDown(el, { button: 0 });
    fireEvent.pointerUp(el, { pointerType: "mouse", button: 0 });
    fireEvent.mouseUp(el, { button: 0 });
    fireEvent.click(el, { button: 0 });
}

describe("DropdownMenu (issue #11623)", () => {
    it("is closed at rest; a press opens the menu with its rows", async () => {
        const trigger = renderMenu();
        expect(screen.queryByRole("menu")).toBeNull();
        press(trigger);
        await waitFor(() => expect(screen.getByRole("menu")).toBeTruthy());
        expect(
            screen.getAllByRole("menuitem").map((i) => i.textContent)
        ).toEqual(["Edit deckP", "Duplicate", "Delete deck"]);
        expect(screen.getByRole("separator")).toBeTruthy();
    });

    it("Escape closes the menu and returns focus to the trigger", async () => {
        const trigger = renderMenu();
        press(trigger);
        await waitFor(() => expect(screen.getByRole("menu")).toBeTruthy());
        fireEvent.keyDown(document.activeElement ?? trigger, {
            key: "Escape",
        });
        await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
        await waitFor(() => expect(document.activeElement).toBe(trigger));
    });

    it("clicking a row runs its action and closes the menu", async () => {
        const onDelete = vi.fn();
        const trigger = renderMenu(vi.fn(), onDelete);
        press(trigger);
        press(await screen.findByRole("menuitem", { name: "Delete deck" }));
        expect(onDelete).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    });

    it("ArrowDown opens it from the keyboard; Enter on the disabled row does nothing; Enter runs the highlighted action", async () => {
        const onEdit = vi.fn();
        const onDelete = vi.fn();
        const trigger = renderMenu(onEdit, onDelete);
        act(() => trigger.focus());
        fireEvent.keyDown(trigger, { key: "ArrowDown" });
        await waitFor(() => expect(screen.getByRole("menu")).toBeTruthy());
        const edit = screen.getByRole("menuitem", { name: /Edit deck/ });
        await waitFor(() => expect(document.activeElement).toBe(edit));
        fireEvent.keyDown(edit, { key: "ArrowDown" });
        // base-ui keeps a disabled row reachable (it is announced as
        // disabled) but inert: Enter neither runs anything nor closes.
        const duplicate = screen.getByRole("menuitem", { name: "Duplicate" });
        await waitFor(() => expect(document.activeElement).toBe(duplicate));
        fireEvent.keyDown(duplicate, { key: "Enter" });
        expect(screen.getByRole("menu")).toBeTruthy();
        fireEvent.keyDown(duplicate, { key: "ArrowDown" });
        const del = screen.getByRole("menuitem", { name: "Delete deck" });
        await waitFor(() => expect(document.activeElement).toBe(del));
        fireEvent.keyDown(del, { key: "Enter" });
        expect(onDelete).toHaveBeenCalledTimes(1);
        expect(onEdit).not.toHaveBeenCalled();
        await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    });
});
