// The app says it is open while it is visible, and only then (issue #15571).
import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SEEN_THROTTLE_MS } from "@convex/lib/userActivity";
import PresenceEffect from "../presence-effect";

const markSeen = vi.fn(async () => null);
vi.mock("convex/react", () => ({ useMutation: () => markSeen }));

let visibility: DocumentVisibilityState;
const show = (state: DocumentVisibilityState) => {
    visibility = state;
    document.dispatchEvent(new Event("visibilitychange"));
};

beforeEach(() => {
    vi.useFakeTimers();
    markSeen.mockClear();
    visibility = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(
        () => visibility
    );
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("PresenceEffect", () => {
    it("reports at mount and once per window, not on every return", () => {
        render(<PresenceEffect />);
        expect(markSeen).toHaveBeenCalledExactlyOnceWith({ device: "desktop" });
        show("hidden");
        show("visible");
        expect(markSeen).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(SEEN_THROTTLE_MS);
        expect(markSeen).toHaveBeenCalledTimes(2);
    });

    it("is silent while hidden, and reports on coming back", () => {
        render(<PresenceEffect />);
        show("hidden");
        vi.advanceTimersByTime(3 * SEEN_THROTTLE_MS);
        expect(markSeen).toHaveBeenCalledTimes(1);
        show("visible");
        expect(markSeen).toHaveBeenCalledTimes(2);
    });

    it("stops when unmounted", () => {
        render(<PresenceEffect />).unmount();
        vi.advanceTimersByTime(SEEN_THROTTLE_MS);
        expect(markSeen).toHaveBeenCalledTimes(1);
    });
});
