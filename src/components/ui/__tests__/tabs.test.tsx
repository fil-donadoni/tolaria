import { describe, it, expect } from "vitest";
import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../tabs";

/** THE tabs (PRD #11621 §I, issue #11623): real tabs on base-ui. These tests
 *  drive the real exported components and assert what a player observes —
 *  which panel shows after a click or a key — never a class. */
function renderTabs() {
    return render(
        <Tabs defaultValue="decks">
            <TabsList>
                <TabsTrigger value="decks">Decks</TabsTrigger>
                <TabsTrigger value="events">Events</TabsTrigger>
                <TabsTrigger value="archive" disabled>
                    Archive
                </TabsTrigger>
                <TabsTrigger value="history">History</TabsTrigger>
            </TabsList>
            <TabsContent value="decks">Your decks.</TabsContent>
            <TabsContent value="events">Upcoming events.</TabsContent>
            <TabsContent value="archive">Archived decks.</TabsContent>
            <TabsContent value="history">Past matches.</TabsContent>
        </Tabs>
    );
}

describe("Tabs (issue #11623)", () => {
    it("shows the default tab's panel only, wired by role", () => {
        renderTabs();
        expect(screen.getByRole("tablist")).toBeTruthy();
        expect(
            screen
                .getByRole("tab", { name: "Decks" })
                .getAttribute("aria-selected")
        ).toBe("true");
        expect(screen.getByRole("tabpanel").textContent).toBe("Your decks.");
        expect(screen.queryByText("Upcoming events.")).toBeNull();
    });

    it("a click opens that tab's panel and closes the previous one", () => {
        renderTabs();
        fireEvent.click(screen.getByRole("tab", { name: "Events" }));
        expect(screen.getByRole("tabpanel").textContent).toBe(
            "Upcoming events."
        );
        expect(screen.queryByText("Your decks.")).toBeNull();
    });

    it("ArrowRight moves focus to the next tab and activates it; a disabled tab takes focus but never shows", async () => {
        renderTabs();
        const decks = screen.getByRole("tab", { name: "Decks" });
        act(() => decks.focus());
        fireEvent.keyDown(decks, { key: "ArrowRight" });
        const events = screen.getByRole("tab", { name: "Events" });
        await waitFor(() => expect(document.activeElement).toBe(events));
        expect(screen.getByRole("tabpanel").textContent).toBe(
            "Upcoming events."
        );
        fireEvent.keyDown(events, { key: "ArrowRight" });
        // base-ui keeps a disabled tab focusable (WAI-ARIA APG allows it) so
        // a keyboard user can discover it, but it never activates: the
        // Events panel stays.
        const archive = screen.getByRole("tab", { name: "Archive" });
        await waitFor(() => expect(document.activeElement).toBe(archive));
        expect(screen.getByRole("tabpanel").textContent).toBe(
            "Upcoming events."
        );
        fireEvent.keyDown(archive, { key: "ArrowRight" });
        await waitFor(() =>
            expect(screen.getByRole("tabpanel").textContent).toBe(
                "Past matches."
            )
        );
    });

    it("ArrowLeft wraps from the first tab to the last", async () => {
        renderTabs();
        const decks = screen.getByRole("tab", { name: "Decks" });
        act(() => decks.focus());
        fireEvent.keyDown(decks, { key: "ArrowLeft" });
        await waitFor(() =>
            expect(screen.getByRole("tabpanel").textContent).toBe(
                "Past matches."
            )
        );
    });
});
