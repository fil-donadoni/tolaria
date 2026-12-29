// Draw odds (issue #15161), against values worked by hand.
import { describe, it, expect } from "vitest";
import { describeCardsSeen, formatOdds, oddsAtLeast } from "../drawOdds";

describe("oddsAtLeast", () => {
    it("a four-of in an opening seven of sixty: 1 - C(56,7)/C(60,7)", () => {
        // The product of (56-i)/(60-i) for i = 0..6 is 0.600500...
        expect(oddsAtLeast(60, 4, 7, 1)).toBeCloseTo(0.3995, 4);
    });

    it("small decks by enumeration: two of four, two drawn", () => {
        // Six pairs; one has both, one has neither.
        expect(oddsAtLeast(4, 2, 2, 1)).toBeCloseTo(5 / 6);
        expect(oddsAtLeast(4, 2, 2, 2)).toBeCloseTo(1 / 6);
    });

    it("is zero with no copies, or fewer copies or draws than wanted", () => {
        expect(oddsAtLeast(60, 0, 7, 1)).toBe(0);
        expect(oddsAtLeast(60, 2, 7, 3)).toBe(0);
        expect(oddsAtLeast(60, 4, 1, 2)).toBe(0);
    });

    it("is certain when the misses run out, or the whole deck is seen", () => {
        expect(oddsAtLeast(5, 4, 2, 1)).toBeCloseTo(1);
        expect(oddsAtLeast(60, 1, 60, 1)).toBeCloseTo(1);
    });
});

describe("formatOdds", () => {
    it("never rounds a possibility to 0% or a doubt to 100%", () => {
        expect([0, 0.001, 0.3995, 0.999, 1].map((p) => formatOdds(p))).toEqual([
            "0%",
            "<1%",
            "40%",
            ">99%",
            "100%",
        ]);
    });
});

describe("describeCardsSeen", () => {
    it("the player on the draw has seen one card more on the same turn", () => {
        expect(describeCardsSeen(6)).toBe("after a mulligan to 6");
        expect(describeCardsSeen(7)).toBe("your opening hand");
        expect(describeCardsSeen(9)).toBe(
            "turn 3 on the play, turn 2 on the draw"
        );
    });
});
