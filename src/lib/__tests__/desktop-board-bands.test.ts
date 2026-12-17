// Issue #13159 — the desktop hand and the seat medallion in the left corner.
import { describe, expect, it } from "vitest";
import {
    CARD_HEIGHT,
    CARD_WIDTH,
    fanLayout,
    type Placement,
} from "../board-layout";
import {
    DESKTOP_SEAT_RIGHT_PX,
    desktopHandLayout,
} from "../desktop-board-bands";

/** Leftmost painted x of a tilted card. */
function leftEdge(p: Placement): number {
    const a = (Math.abs(p.rotation) * Math.PI) / 180;
    const w = CARD_WIDTH * Math.cos(a) + CARD_HEIGHT * Math.sin(a);
    return p.x - (w * p.scale) / 2;
}

// Hand-band widths: board width minus the pile columns, from a portrait tablet
// to a wide monitor.
const WIDTHS = [600, 950, 1210, 1690];

describe("desktopHandLayout", () => {
    it.each(WIDTHS)(
        "never reaches the seat medallion (band %i px)",
        (width) => {
            for (let count = 1; count <= 15; count++) {
                for (const p of desktopHandLayout({
                    count,
                    width,
                    baseY: 100,
                })) {
                    expect(leftEdge(p)).toBeGreaterThanOrEqual(
                        DESKTOP_SEAT_RIGHT_PX
                    );
                }
            }
        }
    );

    it.each(WIDTHS)("never runs past the band's right end (%i px)", (width) => {
        for (let count = 1; count <= 15; count++) {
            const last = desktopHandLayout({ count, width, baseY: 100 }).at(
                -1
            )!;
            expect(last.x + (CARD_WIDTH * last.scale) / 2).toBeLessThanOrEqual(
                width + 0.001
            );
        }
    });

    it("leaves a hand that clears the medallion exactly where it was", () => {
        const opts = { count: 4, width: 1210, baseY: 100 };
        const moved = desktopHandLayout(opts);
        fanLayout(opts).forEach((p, i) => {
            expect(moved[i].x).toBeCloseTo(p.x);
            expect(moved[i].scale).toBeCloseTo(p.scale);
        });
    });

    it("is empty for an empty hand", () => {
        expect(desktopHandLayout({ count: 0, width: 900, baseY: 0 })).toEqual(
            []
        );
    });
});
