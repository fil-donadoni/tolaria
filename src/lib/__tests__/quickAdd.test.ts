// Issue #15196: the deck editor's quick add.
import { describe, expect, it } from "vitest";
import { foldCardName } from "@convex/cards/textNormalize";
import { parseQuickAdd, quickAddMatches } from "../quickAdd";

const card = (name: string, ...colors: string[]) => ({
    name,
    nameFold: foldCardName(name),
    colors,
});
const POOL = [
    card("Lightning Strike", "R"),
    card("Lightning Bolt", "R"),
    card("Lightning Angel", "R", "W", "U"),
    card("Blue Lightning", "U"),
    card("Swords to Plowshares", "W"),
];
const find = (want: string, owned: string[] = [], colors: string[] = []) =>
    quickAddMatches(POOL, want, {
        has: (name) => owned.includes(name),
        colors,
    }).map((c) => c.name);

describe("parseQuickAdd", () => {
    it.each([
        ["4 lightning bolt", 4, "lightning bolt"],
        ["4x Bolt", 4, "Bolt"],
        ["  bolt", 1, "bolt"],
        ["0 bolt", 1, "bolt"],
        ["99 forest", 60, "forest"],
        // Three digits and more are a name.
        ["1996 world champion", 1, "1996 world champion"],
        ["12", 12, ""],
    ])("reads %j", (typed, count, words) => {
        expect(parseQuickAdd(typed)).toMatchObject({ count, words });
    });
});

describe("quickAddMatches", () => {
    it("puts the deck's own cards first, then its colours", () => {
        expect(find("lightning")[0]).toBe("Lightning Angel");
        expect(find("lightning", ["Lightning Strike"])[0]).toBe(
            "Lightning Strike"
        );
        expect(find("lightning", [], ["U"])[0]).toBe("Blue Lightning");
    });

    it("counts typos only when no name answers as typed", () => {
        expect(find("swrods plowshares")).toEqual(["Swords to Plowshares"]);
        expect(find("lightning bolt")).toEqual(["Lightning Bolt"]);
        expect(find("xyzzy")).toEqual([]);
    });

    it("waits for two letters", () => {
        expect(find("l")).toEqual([]);
    });
});
