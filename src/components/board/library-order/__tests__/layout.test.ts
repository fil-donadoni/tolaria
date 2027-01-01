import { describe, expect, it } from "vitest";
import { CARD_W } from "../constants";
import { stripLayout } from "../layout";

const TOTAL = 3;
const at = (second: number, detached = false, cardW = CARD_W) =>
    stripLayout(TOTAL, second, TOTAL - second, true, detached, false, cardW);

describe("stripLayout (issue #15260)", () => {
    it.each([false, true])(
        "keeps one width while cards change zone (detached: %s)",
        (detached) => {
            const widths = [0, 1, 2, 3].map((n) => at(n, detached).stripW);
            expect(new Set(widths).size).toBe(1);
        }
    );

    it("holds every card inside that width, centred", () => {
        for (const n of [0, 1, 2, 3]) {
            const l = at(n);
            const left = l.secondStart;
            const right =
                l.center("top", Math.max(0, TOTAL - n - 1)) + CARD_W / 2;
            expect(left).toBeGreaterThanOrEqual(0);
            expect(right).toBeLessThanOrEqual(l.stripW);
            expect(l.stripW - right).toBeCloseTo(left);
        }
    });

    it("tucks the bottom pile under the library, and keeps a graveyard apart", () => {
        const edge = (l: ReturnType<typeof at>) =>
            l.libStart - (l.center("second", 0) + CARD_W / 2);
        expect(edge(at(1))).toBeLessThan(0);
        expect(edge(at(1, true))).toBeGreaterThan(0);
    });

    it("overlaps a bigger card by the same share of itself", () => {
        const step = (w: number) => {
            const l = at(0, false, w);
            return (l.center("top", 1) - l.center("top", 0)) / w;
        };
        expect(step(CARD_W * 2)).toBeCloseTo(step(CARD_W));
    });
});
