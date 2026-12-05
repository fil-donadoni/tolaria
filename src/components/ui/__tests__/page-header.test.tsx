// PageHeader + PageContainer (PRD #11621 §E, page model 1; issue #11635):
// one header, four slots — title, subtitle, back, actions — and a container
// that cannot render a page without exactly one of it.
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup, screen, fireEvent } from "@testing-library/react";
import PageHeader from "../page-header";
import PageContainer from "../page-container";

afterEach(cleanup);

describe("PageHeader slots (issue #11635)", () => {
    it("renders the title as the page's one level-1 heading", () => {
        render(<PageHeader title="Settings" />);
        expect(
            screen
                .getAllByRole("heading", { level: 1 })
                .map((h) => h.textContent)
        ).toEqual(["Settings"]);
    });

    it("renders no subtitle, back or actions when none is passed", () => {
        render(<PageHeader title="Settings" />);
        expect(screen.queryByRole("button")).toBeNull();
        expect(
            document.querySelector(
                '[data-slot="page-header-subtitle"], [data-slot="page-header-actions"], [data-slot="page-header-back"]'
            )
        ).toBeNull();
    });

    it("renders the subtitle under the title", () => {
        render(<PageHeader title="Archive" subtitle="Every deck you own." />);
        expect(screen.getByText("Every deck you own.")).toBeTruthy();
    });

    it("draws the back slot as one button that calls onBack", () => {
        const onBack = vi.fn();
        render(
            <PageHeader
                title="Deck"
                back={{ label: "Back to decks", onBack }}
            />
        );
        fireEvent.click(screen.getByRole("button", { name: "Back to decks" }));
        expect(onBack).toHaveBeenCalledTimes(1);
    });

    it("renders the actions slot inside the header", () => {
        render(
            <PageHeader
                title="Decks"
                actions={<button type="button">New deck</button>}
            />
        );
        const action = screen.getByRole("button", { name: "New deck" });
        expect(action.closest('[data-slot="page-header"]')).toBeTruthy();
    });
});

describe("PageContainer (issue #11635)", () => {
    it("renders exactly one header, then the body", () => {
        render(
            <PageContainer title="Settings" subtitle="How the app looks.">
                <p>Body content</p>
            </PageContainer>
        );
        expect(
            document.querySelectorAll('[data-slot="page-header"]')
        ).toHaveLength(1);
        expect(
            screen.getByRole("heading", { level: 1, name: "Settings" })
        ).toBeTruthy();
        const body = screen
            .getByText("Body content")
            .closest('[data-slot="page-body"]');
        expect(body).toBeTruthy();
    });

    it("declares its width, wide by default", () => {
        const { rerender } = render(
            <PageContainer title="A">
                <p>x</p>
            </PageContainer>
        );
        const column = () =>
            document.querySelector('[data-slot="page-column"]') as HTMLElement;
        expect(column().dataset.width).toBe("wide");
        expect(column().className).toContain("max-w-6xl");
        rerender(
            <PageContainer title="A" width="narrow">
                <p>x</p>
            </PageContainer>
        );
        expect(column().dataset.width).toBe("narrow");
        expect(column().className).toContain("max-w-2xl");
    });
});
