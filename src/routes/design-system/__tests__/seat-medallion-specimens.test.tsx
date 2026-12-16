// The seat medallion specimen actually MOUNTS on the design-system page (issue
// #11676): the census reads a specimen from the page's imports, so an import
// that renders nothing would report the medallion censused while the page
// shows an empty box. One specimen per ring state, each with the same
// footprint.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

vi.mock("convex/react", () => ({
    useMutation: () => vi.fn().mockResolvedValue(undefined),
    useAction: () => vi.fn().mockResolvedValue(undefined),
    useQuery: () => undefined,
}));

const { BoardDeadSections } = await import("../sections-board-dead");

beforeEach(cleanup);

describe("the /admin/design-system seat medallion specimen", () => {
    it("shows the medallion in its three ring states, one footprint", () => {
        const { container } = render(<BoardDeadSections />);
        const specimens = [
            ...container.querySelectorAll<HTMLElement>(
                "[data-seat-medallion-specimen]"
            ),
        ];
        expect(specimens.map((s) => s.dataset.seatMedallionSpecimen)).toEqual([
            "self",
            "opponent",
            "none",
        ]);
        const rings = specimens.map(
            (s) =>
                s.querySelector<HTMLElement>("[data-seat-medallion-ring]")!
                    .dataset.seatMedallionRing
        );
        expect(rings).toEqual(["self", "opponent", "none"]);
        const footprints = new Set(
            specimens.map(
                (s) =>
                    s.querySelector<HTMLElement>("[data-seat-medallion]")!
                        .className
            )
        );
        expect(footprints.size).toBe(1);
    });
});
