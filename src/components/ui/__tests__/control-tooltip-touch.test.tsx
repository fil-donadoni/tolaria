// A touch player reads a tooltip with a long press (issue #11632): there is no
// hover to open it, and the native `title=` it replaced never opened on touch.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { LONG_PRESS_THRESHOLD_MS } from "~/hooks/useLongPress";
import { ControlTooltip } from "../control-tooltip";

const HINT = "Copy decklist to clipboard";
const finger = { touches: [{ clientX: 10, clientY: 10 }] };

const popup = () =>
    document.querySelector('[data-slot="tooltip-content"]')?.textContent;
const hold = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

describe("ControlTooltip on touch (issue #11632)", () => {
    const renderCopy = () =>
        render(
            <ControlTooltip label={HINT} trigger={<button>Copy</button>} />
        ).getByRole("button");

    it("opens on a long press, and swallows the release so the control does not fire", () => {
        const button = renderCopy();
        fireEvent.touchStart(button, finger);
        hold(LONG_PRESS_THRESHOLD_MS);
        // `fireEvent` returns false when the default was prevented — which is
        // what stops the browser synthesising the click.
        expect(fireEvent.touchEnd(button)).toBe(false);
        expect(popup()).toContain(HINT);
    });

    it("leaves a short tap alone", () => {
        const button = renderCopy();
        fireEvent.touchStart(button, finger);
        hold(LONG_PRESS_THRESHOLD_MS - 1);
        expect(fireEvent.touchEnd(button)).toBe(true);
        expect(popup()).toBeUndefined();
    });

    it("still takes a tap after a very long hold", () => {
        const button = renderCopy();
        fireEvent.touchStart(button, finger);
        hold(5000);
        fireEvent.touchEnd(button);
        fireEvent.touchStart(button, finger);
        expect(fireEvent.touchEnd(button)).toBe(true);
    });

    it("reads a disabled control's reason through its host", () => {
        const { getByRole } = render(
            <ControlTooltip
                label="Not enough mana"
                disabledHost="inline-flex"
                trigger={<button disabled>Cast</button>}
            />
        );
        const button = getByRole("button");
        expect(button.getAttribute("aria-description")).toBe("Not enough mana");
        const host = button.parentElement!;
        fireEvent.touchStart(host, finger);
        hold(LONG_PRESS_THRESHOLD_MS);
        fireEvent.touchEnd(host);
        expect(popup()).toContain("Not enough mana");
    });
});
