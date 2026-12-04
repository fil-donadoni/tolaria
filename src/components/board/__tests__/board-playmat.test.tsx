import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import BoardBackground from "../board-background";
import { boardPlaymatArtOpacity } from "../board-playmat";

describe("Board ground — Playmat at 1.5 (ADR 0103 amendment)", () => {
    it("paints the art at 0.9 opacity, decorative and inert", () => {
        const { container } = render(<BoardBackground />);
        const ground = container.querySelector("[data-board-playmat]");
        expect(ground?.getAttribute("aria-hidden")).toBe("true");
        expect(ground?.className).toContain("pointer-events-none");
        const img = ground?.querySelector("img") as HTMLImageElement;
        expect(Number(img.style.opacity)).toBeCloseTo(0.9);
    });

    it("clamps the art opacity at 1", () => {
        expect(boardPlaymatArtOpacity(3)).toBe(1);
    });
});
