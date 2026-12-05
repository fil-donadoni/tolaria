// `set-meta-sync`'s pure core (issue #11858): names for every Scryfall Set, an
// icon vendored only for a catalogue Set Keyrune has no glyph for, and the
// gaps the guard reads.
import { describe, expect, it } from "vitest";
import { buildSetMeta, keyruneGlyphCodes, setMetaGaps } from "../lib/set-meta";

const SETS = [
    { code: "trk", name: "Star Trek", icon_svg_uri: "https://x/trk.svg" },
    {
        code: "lea",
        name: "Limited Edition Alpha",
        icon_svg_uri: "https://x/lea.svg",
    },
    { code: "hob", name: "The Hobbit", icon_svg_uri: "https://x/hob.svg" },
];

describe("set-meta (issue #11858)", () => {
    it("reads Keyrune's glyph codes from its stylesheet", () => {
        const css =
            '.ss-lea:before{content:"\\e600"}.ss-2ed:before{content:"\\e601"}.ss-grad{x:1}';
        expect([...keyruneGlyphCodes(css)].sort()).toEqual(["2ed", "lea"]);
    });

    it("names every Scryfall Set and vendors only the catalogue's glyphless ones", () => {
        const { file, icons } = buildSetMeta(SETS, new Set(["lea"]), [
            "LEA",
            "trk",
        ]);
        expect(file.names).toEqual({
            hob: "The Hobbit",
            lea: "Limited Edition Alpha",
            trk: "Star Trek",
        });
        // hob has no glyph either, but no catalogue card is printed in it.
        expect(icons).toEqual([{ code: "trk", url: "https://x/trk.svg" }]);
        expect(file.vendoredIcons).toEqual(["trk"]);
    });

    it("reports a catalogue code with no name and one with no symbol", () => {
        const file = {
            names: { lea: "Limited Edition Alpha", trk: "Star Trek" },
            vendoredIcons: [],
        };
        expect(
            setMetaGaps(file, new Set(["lea"]), ["lea", "trk", "new"])
        ).toEqual({
            unnamed: ["new"],
            noSymbol: ["new", "trk"],
        });
    });
});
