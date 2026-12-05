// A Set's symbol (issue #11858): Keyrune's glyph where it has one, else the
// vendored Scryfall SVG painted through a mask — Star Trek showed a stray
// fallback glyph because Keyrune 3.19.0 draws none for `trk`.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import SetSymbol from "../set-symbol";

afterEach(cleanup);

describe("SetSymbol (issue #11858)", () => {
    it("draws the Keyrune glyph for a Set Keyrune knows", () => {
        const { container } = render(<SetSymbol code="lea" />);
        expect(container.querySelector("i.ss.ss-lea")).not.toBeNull();
        expect(container.querySelector("[data-set-icon]")).toBeNull();
    });

    it("masks the vendored SVG for a Set Keyrune has no glyph for", () => {
        const { container } = render(<SetSymbol code="TRK" />);
        const icon = container.querySelector<HTMLElement>(
            '[data-set-icon="trk"]'
        );
        expect(icon).not.toBeNull();
        expect(icon!.getAttribute("aria-hidden")).toBe("true");
        expect(icon!.style.maskImage || icon!.style.webkitMaskImage).toContain(
            "/set-icons/trk.svg"
        );
        expect(container.querySelector("i.ss")).toBeNull();
    });
});
