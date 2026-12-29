// Issue #15196: the basics the deck editor suggests.
import { describe, expect, it } from "vitest";
import { suggestedLands } from "../suggestedLands";

const mana = (pips: Record<string, number>) =>
    Object.entries(pips).map(([color, n]) => ({ color, pips: n })) as never;

describe("suggestedLands", () => {
    it("splits two cards in five by symbols", () => {
        const { target, split } = suggestedLands(
            { mana: mana({ U: 20, R: 10 }), landCount: 0 },
            60
        );
        expect(target).toBe(24);
        expect(Object.fromEntries(split)).toEqual({ U: 16, R: 8 });
    });

    it("always adds up to the room left", () => {
        const { room, split } = suggestedLands(
            { mana: mana({ W: 1, U: 1, B: 1 }), landCount: 3 },
            40
        );
        expect(room).toBe(13);
        expect([...split.values()].reduce((a, b) => a + b)).toBe(13);
    });

    it("suggests nothing to a deck that has its lands, or no spells", () => {
        const full = { mana: mana({ G: 9 }), landCount: 30 };
        expect(suggestedLands(full, 60).split.size).toBe(0);
        const bare = { mana: mana({}), landCount: 0 };
        expect(suggestedLands(bare, 60).split.size).toBe(0);
    });
});
