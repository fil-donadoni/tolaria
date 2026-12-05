// Guard (issue #11858): every Set the catalogue carries has a full name and a
// symbol. The deck builder's Set filter searches the name — a code with none
// falls back to its upper-cased code, so "star" never found Star Trek — and
// draws the Keyrune glyph or, where Keyrune has none, the vendored Scryfall
// SVG. Both come from `bun scripts/set-meta-sync.ts`; this test names it when they drift.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { keyruneGlyphCodes, setMetaGaps } from "../../../scripts/lib/set-meta";
import { getAllSetCodes } from "../catalogue";
import setMeta from "../../../data/set-meta.json";
import { setIconUrl, setName } from "../setMeta";

const ROOT = join(__dirname, "..", "..", "..");
const keyrune = keyruneGlyphCodes(
    readFileSync(join(ROOT, "node_modules/keyrune/css/keyrune.css"), "utf8")
);

describe("Set metadata covers the catalogue (issue #11858)", () => {
    it("every catalogue Set has a name and a symbol", () => {
        const gaps = setMetaGaps(setMeta, keyrune, getAllSetCodes());
        expect(
            gaps,
            "a catalogue Set has no name or no symbol — run `bun scripts/set-meta-sync.ts` and commit data/set-meta.json and public/set-icons/"
        ).toEqual({ unnamed: [], noSymbol: [] });
    });

    it("every vendored icon is on disk", () => {
        const missing = setMeta.vendoredIcons.filter(
            (code) =>
                !existsSync(join(ROOT, "public", "set-icons", `${code}.svg`))
        );
        expect(missing, "run `bun scripts/set-meta-sync.ts`").toEqual([]);
    });

    it("names Star Trek and points its symbol at the vendored SVG", () => {
        expect(setName("trk")).toBe("Star Trek");
        expect(setName("TRC")).toBe("Star Trek Commander");
        expect(setIconUrl("trk")).toBe("/set-icons/trk.svg");
        // Keyrune draws Alpha's glyph: no vendored icon.
        expect(setIconUrl("lea")).toBeNull();
    });
});
