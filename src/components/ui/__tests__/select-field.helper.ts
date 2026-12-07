// Driving the shared select from a test (issue #11629): the field is a
// base-ui combobox, so choosing is opening the list and pressing an option,
// never a `change` event on a native element.
import { afterAll, afterEach, expect } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";

// A modal base-ui popup locks scroll with an inline style on the shared body
// and a one-off stylesheet in the head (dom-shared, issue #10106).
export function cleanUpSelectLeftovers() {
    afterEach(() => {
        document.body.removeAttribute("style");
    });
    afterAll(() => {
        document.head
            .querySelectorAll('style[data-href^="base-ui-"]')
            .forEach((node) => node.remove());
    });
}

/** base-ui acts on press: pointer + mouse down, then click. */
function press(el: Element) {
    fireEvent.pointerDown(el, { pointerType: "mouse", button: 0 });
    fireEvent.mouseDown(el, { button: 0 });
    fireEvent.pointerUp(el, { pointerType: "mouse", button: 0 });
    fireEvent.mouseUp(el, { button: 0 });
    fireEvent.click(el, { button: 0 });
}

/** The option labels the field offers, in order; leaves the list closed. */
export async function optionLabels(field: Element): Promise<string[]> {
    press(field);
    const options = await screen.findAllByRole("option");
    const labels = options.map((option) => option.textContent ?? "");
    fireEvent.keyDown(document.activeElement ?? field, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    return labels;
}

/** Open the field and pick the option with this accessible name. */
export async function chooseOption(
    field: Element,
    name: string | RegExp
): Promise<void> {
    press(field);
    press(await screen.findByRole("option", { name }));
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
}

/** What the closed field shows: its value's label, without the chevron. */
export function fieldText(field: Element): string {
    return field.querySelector('[data-slot="select-value"]')?.textContent ?? "";
}
