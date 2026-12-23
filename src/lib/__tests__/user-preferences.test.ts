// Shared vocabulary for the Settings surface (issue #2595): defaults and the
// `applyDocumentPreferences` mechanism that publishes density/motion onto
// `<html>` as `[data-density]`/`[data-motion]` — the "switch the tokens
// live" half of the acceptance criteria (`src/index.css` reads these).
import { describe, it, expect } from "vitest";
import {
    applyDocumentPreferences,
    DEFAULT_DENSITY_PREFERENCE,
    DEFAULT_MOTION_PREFERENCE,
    DEFAULT_PREVIEW_PREFERENCE,
    DENSITY_PREFERENCE_OPTIONS,
    MOTION_PREFERENCE_OPTIONS,
    PREVIEW_PREFERENCE_OPTIONS,
} from "../user-preferences";

describe("applyDocumentPreferences", () => {
    it("writes density and motion onto the given root's dataset", () => {
        const root = { dataset: {} as DOMStringMap };
        applyDocumentPreferences(root, "compact", "reduced");
        expect(root.dataset.density).toBe("compact");
        expect(root.dataset.motion).toBe("reduced");
    });

    it("overwrites a previously-applied preference (a Settings change takes effect live)", () => {
        const root = { dataset: {} as DOMStringMap };
        applyDocumentPreferences(root, "roomy", "system");
        applyDocumentPreferences(root, "compact", "reduced");
        expect(root.dataset.density).toBe("compact");
        expect(root.dataset.motion).toBe("reduced");
    });
});

describe("applyDocumentPreferences effects (issue #7428)", () => {
    it("writes the fast motion rung and the effects switch onto the root", () => {
        const root = { dataset: {} as DOMStringMap };
        applyDocumentPreferences(root, "roomy", "fast", "off");
        expect(root.dataset.motion).toBe("fast");
        expect(root.dataset.effects).toBe("off");
    });
});

describe("option lists", () => {
    it("every default value is present among its own option list", () => {
        expect(DENSITY_PREFERENCE_OPTIONS.map((o) => o.value)).toContain(
            DEFAULT_DENSITY_PREFERENCE
        );
        expect(MOTION_PREFERENCE_OPTIONS.map((o) => o.value)).toContain(
            DEFAULT_MOTION_PREFERENCE
        );
        expect(PREVIEW_PREFERENCE_OPTIONS.map((o) => o.value)).toContain(
            DEFAULT_PREVIEW_PREFERENCE
        );
    });
});
