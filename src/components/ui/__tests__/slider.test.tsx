import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Slider } from "../slider";

/** THE slider (issue #11841): each thumb's hidden range input is the real
 *  keyboard target, so it must carry the accessible name, and it must be
 *  pinned to its thumb rather than left `position: fixed`. */
describe("Slider (issue #11841)", () => {
    it("names a single thumb's input with the slider's aria-label", () => {
        render(<Slider defaultValue={40} aria-label="Card size" />);
        expect(screen.getByRole("slider", { name: "Card size" })).toBeTruthy();
    });

    it("names each end of a range", () => {
        render(<Slider defaultValue={[2, 5]} aria-label="Mana value" />);
        expect(
            screen.getByRole("slider", { name: "Mana value, minimum" })
        ).toBeTruthy();
        expect(
            screen.getByRole("slider", { name: "Mana value, maximum" })
        ).toBeTruthy();
    });

    it("overrides base-ui's inline position:fixed on the thumb's input", () => {
        render(<Slider defaultValue={40} aria-label="Card size" />);
        const input = screen.getByRole("slider", { name: "Card size" });
        const thumb = input.closest('[data-slot="slider-thumb"]');
        expect(thumb?.className).toContain("[&_input]:absolute!");
    });
});
