import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMotionAllowed } from "../useMotionAllowed";
import {
    resetMotionPreferenceForTests,
    resolveMotionAllowed,
    setMotionPreference,
} from "~/lib/motion-allowed";

// Issue #11672: one answer to "may this animate?" = OS setting x Settings pref.

let systemReduced = false;
let changeListeners: Array<() => void> = [];

beforeEach(() => {
    systemReduced = false;
    changeListeners = [];
    resetMotionPreferenceForTests();
    vi.stubGlobal("matchMedia", (query: string) => ({
        matches: systemReduced && query.includes("reduce"),
        addEventListener: (_: string, l: () => void) => changeListeners.push(l),
        removeEventListener: (_: string, l: () => void) => {
            changeListeners = changeListeners.filter((x) => x !== l);
        },
    }));
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("resolveMotionAllowed", () => {
    it.each([
        [false, "system", true],
        [true, "system", false],
        [false, "reduced", false],
        [true, "reduced", false],
    ] as const)("system=%s pref=%s -> %s", (sys, pref, expected) => {
        expect(resolveMotionAllowed(sys, pref)).toBe(expected);
    });
});

describe("useMotionAllowed", () => {
    it("allows motion when neither the OS nor the preference reduces it", () => {
        const { result } = renderHook(() => useMotionAllowed());
        expect(result.current).toBe(true);
    });

    it("denies motion when only the OS setting is on", () => {
        systemReduced = true;
        const { result } = renderHook(() => useMotionAllowed());
        expect(result.current).toBe(false);
    });

    it("denies motion when only the Settings preference is Reduced, live", () => {
        const { result } = renderHook(() => useMotionAllowed());
        act(() => setMotionPreference("reduced"));
        expect(result.current).toBe(false);
        act(() => setMotionPreference("system"));
        expect(result.current).toBe(true);
    });

    it("follows an OS change at runtime", () => {
        const { result } = renderHook(() => useMotionAllowed());
        systemReduced = true;
        act(() => changeListeners.forEach((l) => l()));
        expect(result.current).toBe(false);
    });

    it("denies motion when both are on", () => {
        systemReduced = true;
        setMotionPreference("reduced");
        const { result } = renderHook(() => useMotionAllowed());
        expect(result.current).toBe(false);
    });
});
