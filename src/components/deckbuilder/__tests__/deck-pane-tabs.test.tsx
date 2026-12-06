// The phone pane tabs on the shared tabs (issue #11637): still drop targets,
// still scroll on a tap of the active tab, and now walkable by keyboard.
import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const dropTargets = vi.hoisted(() => new Map<string, Element | null>());
vi.mock("@dnd-kit/react", () => ({
    useDroppable: ({ id }: { id: string }) => ({
        ref: (element: Element | null) => {
            if (element) dropTargets.set(id, element);
        },
        isDropTarget: false,
    }),
}));

import DeckPaneTabs from "../deck-pane-tabs";
import type { DeckPane } from "../deckPanes";

const PANES: DeckPane[] = [
    { id: "maindeck", label: "Main", count: 40, dropId: "tab:maindeck" },
    { id: "sideboard", label: "Side", count: 5, dropId: "tab:sideboard" },
];

const renderTabs = (onSelect = vi.fn()) => {
    render(
        <DeckPaneTabs panes={PANES} activeId="maindeck" onSelect={onSelect} />
    );
    return onSelect;
};

describe("DeckPaneTabs (issue #11637)", () => {
    it("registers each tab's own element as its drop target", () => {
        renderTabs();
        for (const pane of PANES) {
            expect(dropTargets.get(pane.dropId)).toBe(
                screen.getByRole("tab", { name: new RegExp(pane.label) })
            );
        }
    });

    it("reports a tap on another tab once, and a tap on the active one too", () => {
        const onSelect = renderTabs();
        fireEvent.click(screen.getByRole("tab", { name: /Side/ }));
        expect(onSelect.mock.calls).toEqual([[PANES[1]]]);
        fireEvent.click(screen.getByRole("tab", { name: /Main/ }));
        expect(onSelect.mock.calls).toEqual([[PANES[1]], [PANES[0]]]);
    });

    it("moves to the next pane with the arrow keys", async () => {
        const onSelect = renderTabs();
        const main = screen.getByRole("tab", { name: /Main/ });
        act(() => main.focus());
        await act(async () => {
            fireEvent.keyDown(main, { key: "ArrowRight" });
        });
        expect(onSelect).toHaveBeenCalledWith(PANES[1]);
    });
});
