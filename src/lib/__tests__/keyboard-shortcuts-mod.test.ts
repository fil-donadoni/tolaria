// `Mod` chords (issue #12184): the deliberate counterpart of
// `acceptsShortcut`, which turns away every modifier.
import { afterEach, describe, expect, it } from "vitest";
import {
    acceptsModShortcut,
    acceptsShortcut,
    isModChord,
} from "../keyboard-shortcuts";

afterEach(() => {
    document.body.innerHTML = "";
});

describe("isModChord", () => {
    it("is Meta alone on a Mac, Ctrl alone elsewhere", () => {
        const none = { altKey: false, shiftKey: false };
        expect(
            isModChord({ ...none, metaKey: true, ctrlKey: false }, true)
        ).toBe(true);
        expect(
            isModChord({ ...none, metaKey: false, ctrlKey: true }, true)
        ).toBe(false);
        expect(
            isModChord({ ...none, metaKey: false, ctrlKey: true }, false)
        ).toBe(true);
        expect(
            isModChord({ ...none, metaKey: true, ctrlKey: false }, false)
        ).toBe(false);
    });

    it("refuses Shift and Alt: those are other chords", () => {
        expect(
            isModChord(
                {
                    metaKey: true,
                    ctrlKey: false,
                    altKey: true,
                    shiftKey: false,
                },
                true
            )
        ).toBe(false);
        expect(
            isModChord(
                {
                    metaKey: true,
                    ctrlKey: false,
                    altKey: false,
                    shiftKey: true,
                },
                true
            )
        ).toBe(false);
    });
});

describe("acceptsModShortcut", () => {
    // jsdom/happy-dom report a non-Mac platform: Ctrl is the Mod key here.
    const chord = (init: KeyboardEventInit = {}) =>
        new KeyboardEvent("keydown", { key: "k", ctrlKey: true, ...init });

    it("admits the chord, where the bare-key test refuses it", () => {
        expect(acceptsModShortcut(chord())).toBe(true);
        expect(acceptsShortcut(chord())).toBe(false);
    });

    it("refuses a bare key and any chord that is not the platform's Mod", () => {
        expect(acceptsModShortcut(chord({ ctrlKey: false }))).toBe(false);
        expect(acceptsModShortcut(chord({ shiftKey: true }))).toBe(false);
        expect(acceptsModShortcut(chord({ metaKey: true }))).toBe(false);
    });

    it("admits it from a text field — Mod + K is never typed text", () => {
        const input = document.createElement("input");
        document.body.append(input);
        input.focus();
        const event = chord();
        Object.defineProperty(event, "target", { value: input });
        expect(acceptsModShortcut(event)).toBe(true);
    });

    it("defers to an open dialog through the shared test", () => {
        const dialog = document.createElement("div");
        dialog.setAttribute("role", "dialog");
        document.body.append(dialog);
        expect(acceptsModShortcut(chord())).toBe(false);
        expect(acceptsModShortcut(chord(), { whileDialogOpen: true })).toBe(
            true
        );
    });

    it("refuses a repeat and an already-handled event", () => {
        expect(acceptsModShortcut(chord({ repeat: true }))).toBe(false);
        const handled = chord({ cancelable: true });
        handled.preventDefault();
        expect(acceptsModShortcut(handled)).toBe(false);
    });
});
