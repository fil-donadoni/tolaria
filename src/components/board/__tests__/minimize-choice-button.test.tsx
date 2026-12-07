// #1770 mobile QA sweep touch-target audit, reshaped by issue #11627: the
// minimize glyph used to be a 24px hand-made button with an invisible
// `::before` hit box. It is now the shared ghost icon button, whose
// `--touch-min` floor grows the plate to 44px under a coarse pointer — so
// there is no pseudo overhang left for a caller inset to clip. Both real
// mounts still import the shared `MINIMIZE_BUTTON_INSET` for positioning.
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MinimizedChoiceContext } from "~/hooks/useMinimizedChoice";
import MinimizeChoiceButton, {
    MINIMIZE_BUTTON_INSET,
} from "../minimize-choice-button";

// The real-mount className (`pending-choice-prompt.tsx`,
// `pile-division-picker.tsx`) — built from the SAME shared constant the real
// mounts import, so this test can't drift from production by hardcoding its
// own copy of the inset value.
const REAL_MOUNT_CLASSNAME = `absolute ${MINIMIZE_BUTTON_INSET}`;

function renderButton(minimize = vi.fn()) {
    return render(
        <MinimizedChoiceContext
            value={{ isMinimized: false, minimize, restore: () => {} }}
        >
            <MinimizeChoiceButton className={REAL_MOUNT_CLASSNAME} />
        </MinimizedChoiceContext>
    );
}

describe("MinimizeChoiceButton touch target (#1770 mobile QA sweep)", () => {
    it("rides the shared icon button's touch floor, not a pseudo hit box", () => {
        renderButton();
        const btn = screen.getByLabelText("Minimize choice dialog");
        expect(btn.className).toContain("min-h-[var(--touch-min)]");
        expect(btn.className).toContain("min-w-[var(--touch-min)]");
        expect(btn.className).not.toContain("before:");
    });

    it("still dispatches minimize through the expanded target", () => {
        const minimize = vi.fn();
        renderButton(minimize);
        screen.getByLabelText("Minimize choice dialog").click();
        expect(minimize).toHaveBeenCalledTimes(1);
    });
});
