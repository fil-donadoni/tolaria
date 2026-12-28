// The shared-control specimens MOUNT (issue #11623): every component the
// slice adds renders on the design-system page in each declared state, on
// the real exported components, so `check:ui` has something to measure.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { FormControlsSection } from "../sections-form-controls";
import { MenusLoadingSection } from "../sections-menus-loading";

afterEach(cleanup);

describe("FormControlsSection (issue #11623)", () => {
    it("shows a select field, switches, sliders, radio groups and tabs in every declared state", () => {
        render(<FormControlsSection />);
        expect(
            screen.getByRole("combobox", { name: "Format" }).textContent
        ).toContain("Premodern");
        expect(
            screen.getByRole("combobox", { name: "Format, nothing chosen" })
                .textContent
        ).toContain("Choose a format");
        const switches = screen.getAllByRole("switch");
        expect(switches.map((s) => s.getAttribute("aria-checked"))).toEqual([
            "false",
            "true",
            "false",
            "true",
        ]);
        expect(
            switches.filter((s) => s.hasAttribute("data-disabled"))
        ).toHaveLength(2);
        // One knob per value: 1 + 2 (a range) + 1.
        expect(screen.getAllByRole("slider")).toHaveLength(4);
        expect(screen.getAllByRole("radiogroup")).toHaveLength(3);
        expect(screen.getAllByRole("tablist")).toHaveLength(2);
    });
});

describe("MenusLoadingSection (issue #11623)", () => {
    it("shows the menu and confirm triggers, separators, every badge variant and the three loading forms", () => {
        const { container } = render(<MenusLoadingSection />);
        expect(
            screen.getByRole("button", { name: "Deck actions" })
        ).toBeTruthy();
        expect(
            screen.getByRole("button", { name: "Leave the draft" })
        ).toBeTruthy();
        expect(screen.getAllByRole("separator").length).toBeGreaterThanOrEqual(
            3
        );
        for (const label of ["In progress", "Not legal", "20", "3"]) {
            expect(screen.getByText(label)).toBeTruthy();
        }
        expect(
            container.querySelectorAll('[data-slot="skeleton"]')
        ).toHaveLength(3);
        expect(screen.getAllByRole("progressbar")).toHaveLength(2);
        // Two spinners announce themselves; the one beside visible text is
        // hidden.
        expect(screen.getByRole("status", { name: "Loading" })).toBeTruthy();
        expect(
            screen.getByRole("status", { name: "Building the board" })
        ).toBeTruthy();
        expect(
            container.querySelectorAll('[data-slot="spinner"]')
        ).toHaveLength(3);
    });
});
