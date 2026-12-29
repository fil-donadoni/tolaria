// Issue #15196: words of the card search that become filters.
import { describe, expect, it } from "vitest";
import { takeSearchTokens } from "../searchTokens";
import { DEFAULT_FILTERS } from "../useCardSearch";

const take = (text: string) => takeSearchTokens(text, DEFAULT_FILTERS);

describe("takeSearchTokens", () => {
    it("turns finished tokens into filters and keeps the other words", () => {
        const { text, filters } = take("bolt t:goblin c:rg mv<=2 s:ICE ");
        expect(text.trim()).toBe("bolt");
        expect(filters).toMatchObject({
            types: ["Goblin"],
            typeMode: "all",
            colors: ["R", "G"],
            colorMode: "include-any",
            manaValues: [0, 1, 2],
            sets: ["ice"],
        });
    });

    it("leaves a token alone while it is being typed", () => {
        const { text, filters } = take("t:gob");
        expect(text).toBe("t:gob");
        expect(filters).toBe(DEFAULT_FILTERS);
    });

    it("reads colourless and the other comparisons", () => {
        expect(take("c<=uc ").filters).toMatchObject({
            colors: ["U"],
            includeColorless: true,
            colorMode: "at-most",
        });
        expect(take("cmc>5 ").filters.manaValues).toEqual([6, 7]);
        expect(take("mv=9 ").filters.manaValues).toEqual([7]);
    });
});
