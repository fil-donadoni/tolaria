// Total-mana-value cap on a pick ("up to two creature cards with total mana
// value 4 or less") — the leaf predicate behind `choice.maxTotalManaValue`.

import { describe, it, expect } from "vitest";
import {
    canAddUnderTotalManaValue,
    fitsTotalManaValue,
    maxPicksUnderTotalManaValue,
} from "../totalManaValuePick";

const mv: Record<string, number> = {
    one: 1,
    two: 2,
    three: 3,
    five: 5,
    zero: 0,
};
const valueOf = (id: string): number => mv[id] ?? 0;

describe("totalManaValuePick (CR 202.3)", () => {
    it("CR 202.3 — a pick whose summed mana value is at or under the cap is legal", () => {
        expect(fitsTotalManaValue(["one", "three"], valueOf, 4)).toBe(true);
        expect(fitsTotalManaValue([], valueOf, 4)).toBe(true);
    });

    it("CR 202.3 — a pick summing past the cap is refused", () => {
        expect(fitsTotalManaValue(["two", "three"], valueOf, 4)).toBe(false);
        expect(fitsTotalManaValue(["five"], valueOf, 4)).toBe(false);
    });

    it("CR 202.3 — a card may be added only while the total stays under the cap", () => {
        expect(canAddUnderTotalManaValue(["one"], "three", valueOf, 4)).toBe(
            true
        );
        expect(canAddUnderTotalManaValue(["two"], "three", valueOf, 4)).toBe(
            false
        );
        expect(canAddUnderTotalManaValue(["one"], "one", valueOf, 4)).toBe(
            false
        );
    });

    it("CR 608.2b — the ceiling is how many of the cheapest cards fit", () => {
        expect(
            maxPicksUnderTotalManaValue(
                ["five", "three", "two", "one"],
                valueOf,
                4
            )
        ).toBe(2);
        expect(
            maxPicksUnderTotalManaValue(["zero", "zero2", "five"], valueOf, 4)
        ).toBe(2);
        expect(maxPicksUnderTotalManaValue(["five"], valueOf, 4)).toBe(0);
    });
});
