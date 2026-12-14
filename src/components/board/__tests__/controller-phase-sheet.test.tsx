// The phase sheet is the shared sheet's bottom mode around the phase list
// (issue #11633). The drag-to-close gesture (issue #1761) is pinned once, on
// the shared sheet (`ui/__tests__/sheet.test.tsx`); this file keeps what is the
// phase sheet's own: it wraps the list, every dismissal reaches `onClose`, and
// the stylesheet override that lets the nested dialog fill and shrink.
import { describe, expect, it, vi } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// `ControllerPhaseList` needs GameContext + SkipPhasePrefsContext; irrelevant
// to the sheet SHELL under test and covered by controller-phase-list.test.tsx.
// The stub still exposes the X close button.
vi.mock("../controller-phase-list", () => ({
    default: ({ onClose }: { onClose: () => void }) => (
        <button type="button" aria-label="Close phase list" onClick={onClose}>
            phase list
        </button>
    ),
}));

const { default: ControllerPhaseSheet } =
    await import("../controller-phase-sheet");

describe("ControllerPhaseSheet — the shared sheet around the phase list", () => {
    it("is the bottom sheet, flagged for the touch-size stylesheet rules", () => {
        render(<ControllerPhaseSheet onClose={vi.fn()} />);
        const panel = document.querySelector("[data-phase-sheet]")!;
        expect(panel.getAttribute("data-slot")).toBe("sheet-content");
        expect(panel.getAttribute("data-side")).toBe("bottom");
        expect(panel.getAttribute("aria-label")).toBe("Phase sheet");
        expect(
            document.querySelector('[data-slot="sheet-grip"]')
        ).not.toBeNull();
    });

    it("the list's X button closes the sheet", () => {
        const onClose = vi.fn();
        const { getByLabelText } = render(
            <ControllerPhaseSheet onClose={onClose} />
        );
        fireEvent.click(getByLabelText("Close phase list"));
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("Escape closes the sheet", () => {
        const onClose = vi.fn();
        render(<ControllerPhaseSheet onClose={onClose} />);
        fireEvent.keyDown(document.activeElement ?? document.body, {
            key: "Escape",
        });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    // The shell's height cap is the shared sheet's; this rule lets the nested
    // `role="dialog"` list fill the flex column and SHRINK below its content so
    // its own `overflow-y-auto` list engages instead of clipping the Ending
    // steps on short viewports. happy-dom has no layout, so the contract is
    // asserted at the source.
    it("the [data-phase-sheet] [role=dialog] override lets the list fill and shrink", () => {
        const css = readFileSync(
            resolve(process.cwd(), "src/index.css"),
            "utf8"
        );
        const marker = '[data-phase-sheet] [role="dialog"] {';
        const start = css.indexOf(marker);
        expect(start).toBeGreaterThan(-1);
        const rule = css.slice(start, css.indexOf("}", start));
        expect(rule).toMatch(/flex:\s*1\s*;/);
        expect(rule).toMatch(/min-height:\s*0\s*;/);
    });
});
