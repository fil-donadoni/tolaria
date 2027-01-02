// The tokens a deck can make (issue #15161).
import { describe, it, expect } from "vitest";
import { tryGetCardByName } from "@convex/cards/catalogue";
import { deckTokens, tokenSizeLabel } from "../deckTokens";

function entry(name: string) {
    const def = tryGetCardByName(name);
    if (!def) throw new Error(`no such card: ${name}`);
    return { cardId: def.id, cardName: name, definitionId: def.id };
}

describe("deckTokens", () => {
    it("names each token once, with every card that makes it", () => {
        const herd = entry("Call of the Herd");
        const ambush = entry("Elephant Ambush");
        const tokens = deckTokens([herd, herd, entry("Duress"), ambush]);
        expect(tokens).toHaveLength(1);
        expect(tokens[0]).toMatchObject({
            spec: { name: "Elephant", power: 3, toughness: 3 },
            sourceId: herd.cardId,
            makers: ["Call of the Herd", "Elephant Ambush"],
            makerIds: [herd.cardId, ambush.cardId],
        });
    });

    it("is empty for a deck that makes none", () => {
        expect(deckTokens([entry("Duress")])).toEqual([]);
    });

    it("keys a token by its printed size", () => {
        const [illusion] = deckTokens([entry("Skyclave Apparition")]);
        expect(illusion.key).toBe("Illusion|X|X");
    });

    it("labels a size only the resolution knows as X", () => {
        expect(tokenSizeLabel({ ref: "$exiled.manaValue" })).toBe("X");
        expect(tokenSizeLabel(0)).toBe(0);
        expect(tokenSizeLabel(undefined)).toBeUndefined();
    });
});
