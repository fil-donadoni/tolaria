// Board Settings section (issue #7429): the per-device Stacked / Separate
// battlefield grouping, bound to localStorage — no Convex round-trip.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, fireEvent, cleanup } from "@testing-library/react";
import SettingsBoardSection from "../settings-board-section";
import {
    loadBattlefieldGrouping,
    loadOneClickAbility,
} from "~/lib/boardViewPrefs";

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("SettingsBoardSection", () => {
    it("shows Stacked checked for a device that never chose", () => {
        const { getByRole } = render(<SettingsBoardSection />);
        expect(
            getByRole("radio", { name: /stacked/i }).getAttribute(
                "aria-checked"
            )
        ).toBe("true");
    });

    it("picking Separate stores it on this device", () => {
        const { getByRole } = render(<SettingsBoardSection />);
        fireEvent.click(getByRole("radio", { name: /separate/i }));
        expect(loadBattlefieldGrouping()).toBe("separate");
        expect(
            getByRole("radio", { name: /separate/i }).getAttribute(
                "aria-checked"
            )
        ).toBe("true");
    });

    it("first-click activation is off until switched on, then stored on this device (issue #11652)", () => {
        const { getByRole } = render(<SettingsBoardSection />);
        const toggle = getByRole("switch", {
            name: /activate a single ability on the first click/i,
        });
        expect(toggle.getAttribute("aria-checked")).toBe("false");
        expect(loadOneClickAbility()).toBe(false);
        fireEvent.click(toggle);
        expect(toggle.getAttribute("aria-checked")).toBe("true");
        expect(loadOneClickAbility()).toBe(true);
    });
});
