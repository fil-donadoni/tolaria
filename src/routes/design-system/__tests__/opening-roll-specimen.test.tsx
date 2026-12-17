// The opening roll specimen actually MOUNTS on the design-system page (issue
// #11681), dice included: an import that renders nothing would report the die
// censused while the page shows an empty box.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

vi.mock("convex/react", () => ({
    useMutation: () => vi.fn().mockResolvedValue(undefined),
    useAction: () => vi.fn().mockResolvedValue(undefined),
    useQuery: () => undefined,
}));

const { BoardDeadSections } = await import("../sections-board-dead");

beforeEach(cleanup);

describe("the /admin/design-system d20 specimen", () => {
    it("shows the die in both seats' colours and without WebGL2", () => {
        const { container } = render(<BoardDeadSections />);
        const dice = [
            ...container.querySelectorAll("[data-d20-specimen] [role=img]"),
        ];
        expect(dice.map((d) => d.getAttribute("aria-label"))).toEqual([
            "d20: 20",
            "d20: 9",
            "d20: 17",
        ]);
        // The flat drawing shows its number itself, not only to a reader.
        const flat = container.querySelectorAll("[data-d20-flat] text");
        expect([...flat].map((t) => t.textContent)).toContain("17");
    });
});
