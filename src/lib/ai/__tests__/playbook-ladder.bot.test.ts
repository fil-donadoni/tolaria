// Where the Playbook's runners-up hang on the ladder (issue #15005).

import { describe, expect, it } from "vitest";
import { LADDER_ROW, LADDER_SPAN, ladderLayout } from "../playbook-ladder";

describe("ladderLayout", () => {
    it("hangs each move as far down as it is behind", () => {
        const { drop, places } = ladderLayout([
            0,
            LADDER_SPAN / 2,
            LADDER_SPAN,
        ]);
        expect(places.map((p) => p.dot)).toEqual([0, drop / 2, drop]);
        // Room enough: every name sits at its own dot.
        expect(places.map((p) => p.text)).toEqual(places.map((p) => p.dot));
    });

    it("keeps the names apart on a close call, the dots where they are", () => {
        const { places, height } = ladderLayout([0, 0.018, 0.31]);
        expect(places[1].dot).toBeLessThan(5);
        expect(places[1].text).toBe(LADDER_ROW);
        expect(places[2].text).toBe(2 * LADDER_ROW);
        expect(height).toBeGreaterThanOrEqual(3 * LADDER_ROW);
    });

    it("stretches the ruler for a gap wider than its span", () => {
        const { drop, places } = ladderLayout([0, LADDER_SPAN * 2]);
        expect(places[1].dot).toBe(drop);
    });

    it("draws no ruler under a move with nothing behind it", () => {
        expect(ladderLayout([0])).toEqual({
            drop: 0,
            height: LADDER_ROW,
            places: [{ dot: 0, text: 0 }],
        });
    });
});
