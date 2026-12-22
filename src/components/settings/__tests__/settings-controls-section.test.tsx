// Controls Settings section (issue #7426): click a row, press a key, it saves;
// a conflicting key is refused inline; Reset clears the record.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, cleanup } from "@testing-library/react";
import SettingsControlsSection from "../settings-controls-section";

const useQueryMock = vi.fn();
const useMutationMock = vi.fn();
const update = vi.fn().mockResolvedValue(undefined);

vi.mock("convex/react", () => ({
    useQuery: (...args: unknown[]) => useQueryMock(...args),
    useMutation: (...args: unknown[]) => useMutationMock(...args),
}));

vi.mock("@convex/_generated/api", () => {
    const apiProxy: unknown = new Proxy({}, { get: () => apiProxy });
    return { api: apiProxy };
});

beforeEach(() => {
    vi.clearAllMocks();
    useMutationMock.mockReturnValue(update);
    useQueryMock.mockReturnValue(null);
});

afterEach(() => cleanup());

function press(key: string, code = `Key${key.toUpperCase()}`) {
    fireEvent.keyDown(window, { key, code });
}

describe("SettingsControlsSection", () => {
    it("saves a remapped key as a deviation record", () => {
        const { getByLabelText } = render(<SettingsControlsSection />);
        fireEvent.click(getByLabelText("Change key for Pass turn"));
        press("t");
        expect(update).toHaveBeenCalledWith({ hotkeys: { passTurn: "T" } });
    });

    it("refuses a key another action holds and saves nothing", () => {
        const { getByLabelText, getByRole } = render(
            <SettingsControlsSection />
        );
        fireEvent.click(getByLabelText("Change key for Pass turn"));
        press("a");
        expect(update).not.toHaveBeenCalled();
        expect(getByRole("alert").textContent).toContain(
            "Auto-tap while paying a cost"
        );
    });

    it("Escape cancels the capture", () => {
        const { getByLabelText, queryByText } = render(
            <SettingsControlsSection />
        );
        fireEvent.click(getByLabelText("Change key for Pass turn"));
        expect(queryByText("Press a key…")).not.toBeNull();
        press("Escape", "Escape");
        expect(queryByText("Press a key…")).toBeNull();
        expect(update).not.toHaveBeenCalled();
    });

    it("Reset to defaults clears the saved record", () => {
        useQueryMock.mockReturnValue({ hotkeys: { passTurn: "T" } });
        const { getByText } = render(<SettingsControlsSection />);
        fireEvent.click(getByText("Reset to defaults"));
        expect(update).toHaveBeenCalledWith({ hotkeys: {} });
    });
});
