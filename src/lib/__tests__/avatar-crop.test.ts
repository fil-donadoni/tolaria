import { describe, expect, it } from "vitest";
import { avatarImageRect, clampAvatarCrop } from "../avatar-crop";

// The art is landscape (563x451), the avatar a circle: the short side fits
// the circle at zoom 1, the long side overflows and the crop picks which part.
const W = 563;
const H = 451;

describe("avatarImageRect (issue #11678)", () => {
    it("zoom 1 fits the short side to the circle and centres the overflow", () => {
        const r = avatarImageRect({ x: 0.5, y: 0.5, zoom: 1 }, W, H);
        expect(r.height).toBeCloseTo(100);
        expect(r.width).toBeCloseTo((W / H) * 100);
        expect(r.top).toBeCloseTo(0);
        expect(r.left).toBeCloseTo((100 - r.width) / 2);
    });

    it("never leaves a gap: the image always covers the whole circle", () => {
        for (const x of [0, 0.2, 0.5, 1]) {
            for (const zoom of [1, 2.5, 4]) {
                const r = avatarImageRect({ x, y: x, zoom }, W, H);
                expect(r.left).toBeLessThanOrEqual(1e-9);
                expect(r.top).toBeLessThanOrEqual(1e-9);
                expect(r.left + r.width).toBeGreaterThanOrEqual(100 - 1e-9);
                expect(r.top + r.height).toBeGreaterThanOrEqual(100 - 1e-9);
            }
        }
    });

    it("zoom scales the image about the chosen centre", () => {
        const r = avatarImageRect({ x: 0.25, y: 0.5, zoom: 2 }, W, H);
        // the chosen point (25% across) sits at the circle's centre (50%)
        expect(r.left + 0.25 * r.width).toBeCloseTo(50);
        expect(r.height).toBeCloseTo(200);
    });

    it("clamps a centre that would expose the edge", () => {
        const r = avatarImageRect({ x: 0, y: 0, zoom: 1 }, W, H);
        expect(r.left).toBeCloseTo(0);
        expect(r.top).toBeCloseTo(0);
    });
});

describe("clampAvatarCrop", () => {
    it("pulls every field into range and rejects NaN", () => {
        expect(clampAvatarCrop({ x: -3, y: 9, zoom: 99 })).toEqual({
            x: 0,
            y: 1,
            zoom: 4,
        });
        expect(clampAvatarCrop({ x: Number.NaN, y: 0.5, zoom: 0 })).toEqual({
            x: 0.5,
            y: 0.5,
            zoom: 1,
        });
    });
});
