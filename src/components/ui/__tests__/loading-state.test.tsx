// LoadingState (PRD #11621 §E, page model 5; issue #11635): placeholders in
// the shape of what will arrive and nothing else — no visible text.
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup, screen } from "@testing-library/react";
import LoadingState from "../loading-state";
import { Skeleton } from "../skeleton";

afterEach(cleanup);

describe("LoadingState (issue #11635)", () => {
    it("is a busy status region named by its label", () => {
        render(<LoadingState label="Loading your decks" />);
        const status = screen.getByRole("status", {
            name: "Loading your decks",
        });
        expect(status.getAttribute("aria-busy")).toBe("true");
    });

    it("shows no visible text: the label is visually hidden", () => {
        render(<LoadingState label="Loading your decks" />);
        expect(screen.getByText("Loading your decks").className).toContain(
            "sr-only"
        );
    });

    it("draws the caller's placeholders instead of the default shape", () => {
        const { container } = render(
            <LoadingState>
                <Skeleton className="h-16" />
            </LoadingState>
        );
        expect(
            container.querySelectorAll('[data-slot="skeleton"]')
        ).toHaveLength(1);
    });

    it("draws a default block and two lines when no shape is given", () => {
        const { container } = render(<LoadingState />);
        expect(
            container.querySelectorAll('[data-slot="skeleton"]')
        ).toHaveLength(3);
    });
});
