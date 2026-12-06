// EmptyState (issue #2592, PRD #2405 D51) — the ONE "nothing to show here
// yet" component, replacing a dozen copy-pasted `<p>` recipes across
// lobby/limited/deckbuilder surfaces.
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup, screen } from "@testing-library/react";
import EmptyState from "../empty-state";

afterEach(cleanup);

describe("EmptyState (issue #2592)", () => {
    it("renders the message", () => {
        render(<EmptyState message="Nothing here yet." />);
        expect(screen.getByText("Nothing here yet.")).toBeTruthy();
    });

    it("renders no description/action when neither is passed", () => {
        const { container } = render(<EmptyState message="Empty." />);
        // Just the bare <p> — no second line, no action wrapper.
        expect(container.querySelectorAll("p")).toHaveLength(1);
    });

    it("renders an optional description as a second line", () => {
        render(
            <EmptyState
                message="Empty."
                description="Try a different filter."
            />
        );
        expect(screen.getByText("Try a different filter.")).toBeTruthy();
    });

    it("renders an optional single action", () => {
        render(
            <EmptyState
                message="Empty."
                action={<button type="button">Create one</button>}
            />
        );
        expect(screen.getByRole("button", { name: "Create one" })).toBeTruthy();
    });

    // Issue #11635 (PRD #11621 §E, page model 5): the empty state centres
    // itself in its container. happy-dom has no layout, so the contract is
    // read from the classes that produce it; `check:ui` walks the specimen.
    it("centres itself horizontally and vertically in its container", () => {
        const { container } = render(
            <div className="flex h-44 flex-col">
                <EmptyState message="Empty." description="A hint." />
            </div>
        );
        const root = container.querySelector(
            '[data-slot="empty-state"]'
        ) as HTMLElement;
        const classes = root.className.split(/\s+/);
        // grows into the container's free space, on both axes
        expect(classes).toEqual(
            expect.arrayContaining(["flex", "flex-1", "self-stretch"])
        );
        // and centres its lines inside the box it gets
        expect(classes).toEqual(
            expect.arrayContaining([
                "flex-col",
                "items-center",
                "justify-center",
                "text-center",
            ])
        );
    });

    it("keeps centring when a caller adds its own classes", () => {
        const { container } = render(
            <EmptyState message="Empty." className="text-xs" />
        );
        const root = container.querySelector(
            '[data-slot="empty-state"]'
        ) as HTMLElement;
        expect(root.className).toContain("justify-center");
        expect(root.className).toContain("text-xs");
    });
});
