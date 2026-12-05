import { afterAll, afterEach, describe, it, expect, vi } from "vitest";
import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "../select";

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

/** THE select (PRD #11621 §I, issue #11623): a field opening the one menu
 *  row. Driven through the real exported components; assertions are what a
 *  player observes — the list appearing, the field's text, focus — never a
 *  class. */
const FORMATS = {
    "old-school": "Old School",
    premodern: "Premodern",
    modern: "Modern",
};

function renderSelect(onValueChange = vi.fn()) {
    render(
        <Select
            items={FORMATS}
            defaultValue="premodern"
            onValueChange={onValueChange}
        >
            <SelectTrigger aria-label="Format">
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectItem value="old-school">Old School</SelectItem>
                <SelectItem value="premodern">Premodern</SelectItem>
                <SelectItem value="modern">Modern</SelectItem>
            </SelectContent>
        </Select>
    );
    return screen.getByRole("combobox", { name: "Format" });
}

/** base-ui opens a select on press: pointer + mouse down, then click. */
function press(el: Element) {
    fireEvent.pointerDown(el, { pointerType: "mouse", button: 0 });
    fireEvent.mouseDown(el, { button: 0 });
    fireEvent.pointerUp(el, { pointerType: "mouse", button: 0 });
    fireEvent.mouseUp(el, { button: 0 });
    fireEvent.click(el, { button: 0 });
}

describe("Select (issue #11623)", () => {
    it("is closed at rest and shows the chosen option's label in the field", () => {
        const trigger = renderSelect();
        expect(trigger.textContent).toContain("Premodern");
        expect(screen.queryByRole("listbox")).toBeNull();
    });

    it("a press opens the list; Escape closes it and focus stays on the field", async () => {
        const trigger = renderSelect();
        press(trigger);
        await waitFor(() => expect(screen.getByRole("listbox")).toBeTruthy());
        expect(screen.getAllByRole("option")).toHaveLength(3);
        fireEvent.keyDown(document.activeElement ?? trigger, {
            key: "Escape",
        });
        await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
        await waitFor(() => expect(document.activeElement).toBe(trigger));
    });

    it("picking an option sets the field, reports the value and closes the list", async () => {
        const onValueChange = vi.fn();
        const trigger = renderSelect(onValueChange);
        press(trigger);
        const modern = await screen.findByRole("option", { name: "Modern" });
        press(modern);
        await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
        expect(onValueChange).toHaveBeenCalledWith("modern", expect.anything());
        expect(trigger.textContent).toContain("Modern");
    });

    it("ArrowDown on the focused field opens the list; arrows and Enter pick by keyboard", async () => {
        const onValueChange = vi.fn();
        const trigger = renderSelect(onValueChange);
        act(() => trigger.focus());
        fireEvent.keyDown(trigger, { key: "ArrowDown" });
        await waitFor(() => expect(screen.getByRole("listbox")).toBeTruthy());
        // The list opens on the chosen option…
        await waitFor(() =>
            expect(document.activeElement?.textContent).toContain("Premodern")
        );
        // …ArrowDown moves to the next one, Enter picks it.
        fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
        await waitFor(() =>
            expect(document.activeElement?.textContent).toContain("Modern")
        );
        fireEvent.keyDown(document.activeElement!, { key: "Enter" });
        await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
        expect(onValueChange).toHaveBeenCalledWith("modern", expect.anything());
        expect(trigger.textContent).toContain("Modern");
    });

    it("the chosen option is the selected one, marked on the right", async () => {
        const trigger = renderSelect();
        press(trigger);
        const chosen = await screen.findByRole("option", { name: "Premodern" });
        expect(chosen.getAttribute("aria-selected")).toBe("true");
        expect(
            screen
                .getByRole("option", { name: "Modern" })
                .getAttribute("aria-selected")
        ).not.toBe("true");
    });
});
