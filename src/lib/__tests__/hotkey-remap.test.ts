// Remappable board hotkeys (issue #7426): the resolver, the handler match,
// the conflict refusal and the tolerant read of a saved record.
import { afterEach, describe, expect, it } from "vitest";
import {
    HOTKEYS,
    ariaKeyShortcuts,
    bindHotkey,
    hotkeysForScope,
    matchesHotkey,
    resolveHotkey,
    sanitizeHotkeyOverrides,
    setHotkeyOverrides,
} from "../hotkeys";

const press = (key: string, code = `Key${key.toUpperCase()}`) => ({
    key,
    code,
});

afterEach(() => setHotkeyOverrides({}));

describe("resolveHotkey", () => {
    it("returns the default with no remap", () => {
        expect(resolveHotkey("passTurn", {}).keys).toEqual(["P"]);
    });
    it("returns the remapped key", () => {
        expect(resolveHotkey("passTurn", { passTurn: "T" }).keys).toEqual([
            "T",
        ]);
    });
});

describe("a remapped key drives the handler, the aria attribute and the legend", () => {
    it("fires the action on the new key and no longer on the default", () => {
        setHotkeyOverrides({ passTurn: "T" });
        expect(matchesHotkey(press("t"), HOTKEYS.passTurn)).toBe(true);
        expect(matchesHotkey(press("p"), HOTKEYS.passTurn)).toBe(false);
        expect(ariaKeyShortcuts(HOTKEYS.passTurn)).toBe("T");
        const legend = hotkeysForScope("board").find(
            (h) => h.label === HOTKEYS.passTurn.label
        );
        expect(legend?.keys).toEqual(["T"]);
    });
    it("a remap onto Space fires on Space", () => {
        setHotkeyOverrides({ passTurn: "Space", passPriority: "Q" });
        expect(matchesHotkey(press(" ", "Space"), HOTKEYS.passTurn)).toBe(true);
        expect(matchesHotkey(press(" ", "Space"), HOTKEYS.passPriority)).toBe(
            false
        );
    });
});

describe("bindHotkey", () => {
    it("refuses a key another board action holds", () => {
        const r = bindHotkey({}, "passTurn", "A");
        expect(r).toEqual({ ok: false, conflict: "autoTap" });
    });
    it("allows a key held only on another surface (Manual Board Enter)", () => {
        expect(bindHotkey({}, "manualSwitchSeat", "Enter").ok).toBe(false);
        expect(bindHotkey({}, "passTurn", "S").ok).toBe(true);
    });
    it("stores only deviations: rebinding to the default drops the entry", () => {
        const r = bindHotkey({ passTurn: "T" }, "passTurn", "P");
        expect(r).toEqual({ ok: true, overrides: {} });
    });
});

describe("sanitizeHotkeyOverrides", () => {
    it("drops unknown actions, bad keys and colliding remaps", () => {
        expect(
            sanitizeHotkeyOverrides({
                retired: "X",
                passTurn: "1",
                undo: "T",
                skip: "T",
                cancel: "Q",
            })
        ).toEqual({ undo: "T" });
    });
    it("tolerates a non-record", () => {
        expect(sanitizeHotkeyOverrides(null)).toEqual({});
    });
});

describe("review fixes (issue #7426)", () => {
    it("keeps a chained remap whose key a later action vacated", () => {
        const saved = { passTurn: "Space", passPriority: "P" };
        expect(sanitizeHotkeyOverrides(saved)).toEqual(saved);
    });

    it("keeps passPriority→P with passTurn→T (order-independent read)", () => {
        const saved = { passPriority: "P", passTurn: "T" };
        expect(sanitizeHotkeyOverrides(saved)).toEqual(saved);
    });

    it("a remapped letter does not fire on a Ctrl/Cmd chord", () => {
        setHotkeyOverrides({ passPriority: "K" });
        expect(matchesHotkey(press("k"), HOTKEYS.passPriority)).toBe(true);
        expect(
            matchesHotkey(
                { ...press("k"), ctrlKey: true },
                HOTKEYS.passPriority
            )
        ).toBe(false);
        expect(
            matchesHotkey(
                { ...press("k"), metaKey: true },
                HOTKEYS.passPriority
            )
        ).toBe(false);
    });
});
