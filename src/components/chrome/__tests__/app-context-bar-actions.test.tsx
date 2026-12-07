// The contextual bar's action slot (issue #11655, PRD #11621 § F): a surface's
// own actions render THROUGH the bar — inline on a desktop/tablet bar, folded
// into the overflow menu (mounted while closed) on a phone.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import type { ViewportMode } from "~/hooks/useViewportMode";

vi.mock("@tanstack/react-router", () => ({
    Link: ({
        to,
        children,
        ...props
    }: React.PropsWithChildren<{ to?: string } & Record<string, unknown>>) => (
        <a href={to} {...props}>
            {children}
        </a>
    ),
}));

let viewport: ViewportMode = "desktop";
vi.mock("~/hooks/useViewportMode", () => ({
    useViewportMode: () => viewport,
}));

import AppContextBar from "../app-context-bar";
import ContextBarActions from "../context-bar-actions";
import ContextBarSlotProvider from "../context-bar-slot-provider";

afterEach(() => cleanup());

function mount() {
    return render(
        <ContextBarSlotProvider>
            <AppContextBar title="Edit deck" exitTo="/decks/goblins" />
            <section data-testid="surface">
                <ContextBarActions>
                    <button type="button">Import</button>
                </ContextBarActions>
            </section>
        </ContextBarSlotProvider>
    );
}

describe("AppContextBar — action slot (issue #11655)", () => {
    it("on a desktop bar the actions sit in the bar itself, not in the surface", () => {
        viewport = "desktop";
        const { getByText, getByTestId } = mount();
        const slot = getByText("Import").closest(
            '[data-slot="context-bar-actions"]'
        );
        expect(slot).toBeTruthy();
        expect(slot!.closest('[data-slot="app-context-bar"]')).toBeTruthy();
        expect(getByTestId("surface").textContent).toBe("");
    });

    it("on a phone the actions fold into the overflow menu and survive it closing", () => {
        viewport = "portrait";
        const { getByLabelText, queryByText } = mount();
        // Mounted while closed (keepMounted), so a control that owns an open
        // dialog is not torn down with the menu.
        expect(queryByText("Import")).toBeTruthy();
        const bar = document.querySelector('[data-slot="app-context-bar"]')!;
        expect(bar.querySelector('[data-slot="context-bar-actions"]')).toBe(
            null
        );
        fireEvent.click(getByLabelText("More"));
        expect(
            document
                .querySelector('[data-slot="popover-content"]')!
                .querySelector('[data-slot="context-bar-actions"]')
        ).toBeTruthy();
    });

    // Issue #11951: left open, the menu covers the dialog its own item opened.
    it("on a phone the menu closes once focus enters a dialog an action opened", () => {
        viewport = "landscape-compact";
        const { getByLabelText, getByText } = mount();
        const more = getByLabelText("More");
        fireEvent.click(more);
        fireEvent.focusIn(getByText("Import"));
        expect(more.getAttribute("aria-expanded")).toBe("true");

        const dialog = document.createElement("div");
        dialog.setAttribute("role", "dialog");
        document.body.appendChild(dialog);
        fireEvent.focusIn(dialog);
        expect(more.getAttribute("aria-expanded")).toBe("false");
        dialog.remove();
    });

    it("renders inline outside any shell", () => {
        const { getByTestId } = render(
            <section data-testid="surface">
                <ContextBarActions>
                    <button type="button">Import</button>
                </ContextBarActions>
            </section>
        );
        expect(getByTestId("surface").textContent).toBe("Import");
    });
});
