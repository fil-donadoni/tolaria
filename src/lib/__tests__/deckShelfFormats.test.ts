// The deck shelf's rail logic (issue #11692): fixed order, no Limited,
// "mine + presets" counts, the Format a visit lands on.
import { describe, expect, it } from "vitest";
import { FORMAT_IDS } from "@convex/formats";
import type { LobbyDeck } from "../deckTypes";
import {
    limitedDeckCount,
    resolveShelfFormat,
    SHELF_FORMATS,
    shelfFormatCount,
} from "../deckShelfFormats";

const deck = (format: string, kind: "user" | "preset"): LobbyDeck =>
    ({ format, kind, presetId: `${format}-${kind}` }) as unknown as LobbyDeck;

describe("deck shelf Formats", () => {
    it("keeps the registry order and never offers Limited", () => {
        expect(SHELF_FORMATS).toEqual(
            FORMAT_IDS.filter((f) => f !== "limited")
        );
        expect(SHELF_FORMATS).not.toContain("limited");
    });

    it("a new player lands on the first Format", () => {
        expect(resolveShelfFormat(null)).toBe(SHELF_FORMATS[0]);
    });

    it("remembers a shelf Format", () => {
        const last = SHELF_FORMATS[SHELF_FORMATS.length - 1];
        expect(resolveShelfFormat(last)).toBe(last);
    });

    it.each(["all", "limited", "standard", ""])(
        "falls back to the first Format for stored %j",
        (stored) => {
            expect(resolveShelfFormat(stored)).toBe(SHELF_FORMATS[0]);
        }
    );

    it("counts mine and presets of one Format only", () => {
        const decks = [
            deck("premodern", "user"),
            deck("premodern", "user"),
            deck("premodern", "preset"),
            deck("freeform", "user"),
            deck("limited", "user"),
        ];
        expect(shelfFormatCount(decks, "premodern")).toEqual({
            mine: 2,
            presets: 1,
        });
        expect(shelfFormatCount(decks, "alpha-40")).toEqual({
            mine: 0,
            presets: 0,
        });
        expect(limitedDeckCount(decks)).toBe(1);
    });
});
