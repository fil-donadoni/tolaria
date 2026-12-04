// @vitest-environment happy-dom
// vs-AI difficulty persistence (issue #114): stored, defaulted, and tolerant of
// stale values. See `../session`.
import { describe, it, expect, beforeEach } from "vitest";
import { DEFAULT_DIFFICULTY } from "@convex/gre";
import {
    DEFAULT_GAMES_FORMAT,
    getStoredShelfFormat,
    getStoredDifficulty,
    getStoredGamesFormat,
    storeShelfFormat,
    storeDifficulty,
    storeGamesFormat,
} from "../session";

describe("difficulty persistence (issue #114)", () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it("defaults to the default preset when unset", () => {
        expect(getStoredDifficulty()).toBe(DEFAULT_DIFFICULTY);
    });

    // issue #10113 — a browser that picked a level now switched off reads it
    // as the default: the levels are off, the stored choice is stale.
    it("reads a stored level switched off as the default", () => {
        storeDifficulty("hard");
        expect(getStoredDifficulty()).toBe(DEFAULT_DIFFICULTY);
        storeDifficulty("medium");
        expect(getStoredDifficulty()).toBe(DEFAULT_DIFFICULTY);
    });

    // issue #2790 — `expert` is a valid value; a hand-maintained
    // `"medium" | "hard"` whitelist here would silently fall back to
    // the default for it, exactly as if it were a stale string.
    it("round-trips the expert difficulty", () => {
        storeDifficulty("expert");
        expect(getStoredDifficulty()).toBe("expert");
    });

    it("falls back to the default for a stale/invalid stored value", () => {
        localStorage.setItem("tolaria:aiDifficulty", "nightmare");
        expect(getStoredDifficulty()).toBe(DEFAULT_DIFFICULTY);
    });

    it("reads a browser that still stores the retired easy preset as expert", () => {
        localStorage.setItem("tolaria:aiDifficulty", "easy");
        expect(getStoredDifficulty()).toBe("expert");
    });
});

describe("games format persistence (PRD #387)", () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it("defaults to Bo1 when unset", () => {
        expect(getStoredGamesFormat()).toBe(DEFAULT_GAMES_FORMAT);
        expect(DEFAULT_GAMES_FORMAT).toBe(1);
    });

    it("round-trips Bo1 and Bo3", () => {
        storeGamesFormat(3);
        expect(getStoredGamesFormat()).toBe(3);
        storeGamesFormat(1);
        expect(getStoredGamesFormat()).toBe(1);
    });

    it("reads the pre-rename stored key when the new one is unset (issue #5337)", () => {
        localStorage.setItem("tolaria:matchFormat", "3");
        expect(getStoredGamesFormat()).toBe(3);
    });

    it("prefers the new key over the pre-rename one", () => {
        localStorage.setItem("tolaria:matchFormat", "3");
        storeGamesFormat(1);
        expect(getStoredGamesFormat()).toBe(1);
    });

    it("falls back to Bo1 for a stale/invalid stored value", () => {
        localStorage.setItem("tolaria:gamesFormat", "7");
        expect(getStoredGamesFormat()).toBe(1);
    });
});

describe("deck shelf Format persistence (issues #513, #11692)", () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it("is null when nothing was remembered", () => {
        expect(getStoredShelfFormat()).toBeNull();
    });

    it("round-trips the chosen Format", () => {
        storeShelfFormat("alpha-40");
        expect(getStoredShelfFormat()).toBe("alpha-40");
        storeShelfFormat("old-school");
        expect(getStoredShelfFormat()).toBe("old-school");
    });
});
