// The one close button (issue #11624, PRD #11621 § I): the X icon on the
// ghost small square, named for assistive tech — the text glyph it replaced
// (game dialog's "✕") was the button's only name.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { CloseButton } from "../close-button";

afterEach(cleanup);

describe("CloseButton — one form, an accessible name", () => {
    it('is named "Close" by default, never by a glyph', () => {
        render(<CloseButton />);
        const button = screen.getByRole("button", { name: "Close" });
        expect(button.textContent).toBe("");
        expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
            "true"
        );
    });

    it("takes the caller's name for what it closes", () => {
        render(<CloseButton aria-label="Dismiss notice" />);
        expect(
            screen.getByRole("button", { name: "Dismiss notice" })
        ).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    });

    it("is the ghost tone's small square", () => {
        render(<CloseButton />);
        const tokens = screen
            .getByRole("button", { name: "Close" })
            .className.split(/\s+/);
        expect(tokens).toContain("btn-tone-ghost");
        expect(tokens).toContain("size-6");
        expect(tokens).toContain("min-h-[var(--touch-min)]");
    });
});
