import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import GameDialog from "../game-dialog";
import ActionSheet, { type ActionSheetItem } from "../action-sheet";

function makeItems(onSelect = vi.fn()): ActionSheetItem[] {
    return [
        { key: "cast", label: "Cast", onSelect },
        { key: "ability", label: "{T}: Deal 1 damage", onSelect },
    ];
}

describe("ActionSheet", () => {
    it("renders nothing when closed", () => {
        render(
            <ActionSheet open={false} onClose={vi.fn()} items={makeItems()} />
        );
        expect(screen.queryByText("Cast")).toBeNull();
    });

    it("renders one button per item when open", () => {
        render(<ActionSheet open onClose={vi.fn()} items={makeItems()} />);
        expect(screen.getByText("Cast")).toBeTruthy();
        // The label's `{T}` is drawn as the tap symbol (issue #9834).
        const row = screen.getByText(": Deal 1 damage");
        expect(row.querySelector('img[data-symbol="{T}"]')).not.toBeNull();
    });

    it("gives each item the 44px menu-row touch target (ADR 0103 §5)", () => {
        render(<ActionSheet open onClose={vi.fn()} items={makeItems()} />);
        const button = screen.getByText("Cast").closest("button")!;
        expect(button.className).toContain("min-h-[var(--menu-row-h)]");
    });

    it("invokes the item's onSelect then closes on click", () => {
        const onSelect = vi.fn();
        const onClose = vi.fn();
        render(
            <ActionSheet open onClose={onClose} items={makeItems(onSelect)} />
        );
        fireEvent.click(screen.getByText("Cast"));
        expect(onSelect).toHaveBeenCalledOnce();
        expect(onClose).toHaveBeenCalledOnce();
    });

    it("dismisses (onClose) on Escape", () => {
        const onClose = vi.fn();
        render(<ActionSheet open onClose={onClose} items={makeItems()} />);
        fireEvent.keyDown(document.activeElement ?? document.body, {
            key: "Escape",
        });
        expect(onClose).toHaveBeenCalledOnce();
    });

    it("is the shared sheet's bottom mode: grip, scrim, queryable handle", () => {
        render(<ActionSheet open onClose={vi.fn()} items={makeItems()} />);
        expect(document.querySelector("[data-action-sheet]")).not.toBeNull();
        expect(
            document.querySelector('[data-slot="sheet-grip"]')
        ).not.toBeNull();
        expect(
            document.querySelector('[data-slot="sheet-overlay"]')!.className
        ).toContain("modal-scrim");
    });

    // A cast off a graveyard or exile reveal asks from inside a dialog: with no
    // scrim of its own the reveal's buttons stayed live behind the sheet.
    it("keeps its scrim when opened from inside a dialog, and closes alone", () => {
        const onClose = vi.fn();
        const onDialogChange = vi.fn();
        render(
            <GameDialog open onOpenChange={onDialogChange} title="Graveyard">
                <ActionSheet open onClose={onClose} items={makeItems()} />
            </GameDialog>
        );
        const scrim = document.querySelector('[data-slot="sheet-overlay"]');
        expect(scrim).not.toBeNull();
        fireEvent.pointerDown(scrim!);
        fireEvent.mouseDown(scrim!);
        fireEvent.click(scrim!);
        expect(onClose).toHaveBeenCalledOnce();
        expect(onDialogChange).not.toHaveBeenCalled();
    });
});
