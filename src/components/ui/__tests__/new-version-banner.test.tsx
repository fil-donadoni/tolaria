// The notice of a newer build (issue #15646): the player reloads, the page
// never does it alone.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import NewVersionBanner from "../new-version-banner";
import {
    noteBuildFileFailure,
    resetStaleBuildForTests,
} from "~/lib/stale-build";

const reload = vi.fn();

beforeEach(() => {
    resetStaleBuildForTests();
    reload.mockReset();
    vi.spyOn(window.location, "reload").mockImplementation(reload);
    document.head.innerHTML = `<script type="application/json" src="/assets/index-OLD.js"></script>`;
    vi.stubGlobal("fetch", () =>
        Promise.resolve(
            new Response(
                `<script type="module" src="/assets/index-NEW.js"></script>`
            )
        )
    );
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.head.innerHTML = "";
});

describe("NewVersionBanner", () => {
    it("appears once a newer build is known, and reloads only on the click", async () => {
        render(<NewVersionBanner />);
        expect(screen.queryByRole("status")).toBeNull();
        await act(() => noteBuildFileFailure());
        expect(screen.getByRole("status").textContent).toContain("new version");
        expect(reload).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "Reload" }));
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it("can be put away without reloading", async () => {
        render(<NewVersionBanner />);
        await act(() => noteBuildFileFailure());
        fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
        expect(screen.queryByRole("status")).toBeNull();
        expect(reload).not.toHaveBeenCalled();
    });
});
