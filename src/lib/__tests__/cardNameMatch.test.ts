// The deck editor's forgiving name matcher (issue #15196).
import { describe, expect, it } from "vitest";
import {
    closestNames,
    correctedQuery,
    nameRank,
    nearName,
} from "../cardNameMatch";

const KNIGHT = "knight of the reliquary";
const BOLT = "lightning bolt";
const SWORDS = "swords to plowshares";
const URZA = "urza's tower";
const NAMES = [KNIGHT, BOLT, SWORDS, URZA, "sol ring"];

describe("nameRank: the words as typed", () => {
    it.each([
        ["skipped words", KNIGHT, "knight reliqu"],
        ["another order", KNIGHT, "reliq knight"],
        ["no space", BOLT, "lightningbolt"],
        ["no apostrophe", URZA, "urzas tower"],
    ])("finds a name with %s", (_how, name, typed) => {
        expect(nameRank(name, typed)).not.toBeNull();
    });

    it("puts the beginning of a name before the middle of one", () => {
        const start = nameRank(BOLT, "light")!;
        const word = nameRank(BOLT, "bolt")!;
        const inside = nameRank(BOLT, "olt")!;
        expect(start).toBeLessThan(word);
        expect(word).toBeLessThan(inside);
    });

    it("puts the beginnings of its words before their middles", () => {
        expect(nameRank(KNIGHT, "reliq knight")!).toBeLessThan(
            nameRank(KNIGHT, "eliq knight")!
        );
    });

    it("does not accept a typo", () => {
        expect(nameRank(KNIGHT, "knigt reliquary")).toBeNull();
    });
});

describe("nearName: a typo in a word", () => {
    it.each([
        ["a missing letter", KNIGHT, "knigt"],
        ["one missing in each word", KNIGHT, "knigt reliqary"],
        ["two swapped letters", SWORDS, "swrods plowshares"],
        ["an extra letter", BOLT, "boltt"],
        ["two in a long word", BOLT, "lihgtnig"],
    ])("allows %s", (_how, name, typed) => {
        expect(nearName(name, typed)).not.toBeNull();
    });

    it("allows none in a word under four letters", () => {
        expect(nearName("sol ring", "sil")).toBeNull();
        expect(nearName("sol ring", "rnig")).not.toBeNull();
    });

    it("allows one, not two, in a word under eight letters", () => {
        expect(nearName(KNIGHT, "kinhgt")).toBeNull();
    });

    it("wants every word near", () => {
        expect(nearName(BOLT, "lightning helix")).toBeNull();
    });
});

describe("correctedQuery", () => {
    it("answers with the nearest name's own words", () => {
        expect(correctedQuery(NAMES, "knigt reliqary")).toBe(
            "knight reliquary"
        );
        expect(correctedQuery(NAMES, "lightningbolt")).toBe(BOLT);
    });

    it("answers nothing when no name is near", () => {
        expect(correctedQuery(NAMES, "zzzzzzzz")).toBeNull();
    });
});

describe("closestNames", () => {
    const rows = NAMES.map((nameFold) => ({ nameFold }));

    it("offers the nearest whole name first", () => {
        expect(closestNames(rows, "swords to ploughshares")[0]).toEqual({
            nameFold: SWORDS,
        });
    });

    it("puts the nearer of two near names first", () => {
        const two = [{ nameFold: "sol rings" }, { nameFold: "sol ring" }];
        expect(closestNames(two, "sol rin").map((r) => r.nameFold)).toEqual([
            "sol ring",
            "sol rings",
        ]);
    });

    it("offers nothing for a name close to none", () => {
        expect(closestNames(rows, "black lotus")).toEqual([]);
    });
});
