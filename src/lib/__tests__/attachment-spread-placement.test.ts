// Issue #15124 — where a host's attachment spread goes. Every host position on
// a grid, every screen size the board supports: a clipped or host-covering
// spread is unreadable, and one that spans both dock bands is covered by the
// preview of its own cards.
import { describe, it, expect } from "vitest";
import {
    seenHostBox,
    spreadPlacement,
    withinAll,
    type SpreadRect,
} from "../attachment-spread-placement";
import { DOCK_EDGE_INSET, DOCK_WIDTH } from "../card-preview-placement";

const rect = (
    left: number,
    top: number,
    width: number,
    height: number
): SpreadRect => ({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
});

const SCREENS = [
    { name: "desktop", vw: 1440, vh: 900, dock: true, card: 104 },
    { name: "laptop", vw: 1180, vh: 720, dock: true, card: 90 },
    { name: "tablet", vw: 820, vh: 1180, dock: false, card: 70 },
    { name: "phone", vw: 390, vh: 844, dock: false, card: 60 },
    { name: "phone landscape", vw: 844, vh: 390, dock: false, card: 43 },
];

describe("spreadPlacement", () => {
    it.each(SCREENS)(
        "$name: on screen, off the host, a dock side free, for every host",
        ({ vw, vh, dock, card }) => {
            const band = DOCK_EDGE_INSET + DOCK_WIDTH;
            const broken: string[] = [];
            for (const tapped of [false, true]) {
                const w = tapped ? card * 1.4 : card;
                const h = tapped ? card : card * 1.4;
                for (let x = 0; x <= vw - w; x += 37)
                    for (let y = 0; y <= vh - h; y += 41)
                        for (const n of [1, 2, 3, 5, 8]) {
                            const s = spreadPlacement(
                                rect(x, y, w, h),
                                n,
                                n > 2,
                                { width: vw, height: vh },
                                dock
                            );
                            const at = `${n} cards, host at ${x},${y}`;
                            if (!s) {
                                broken.push(`${at}: no place`);
                                continue;
                            }
                            const right = s.left + s.width;
                            const bottom = s.top + s.height;
                            if (
                                s.left < 0 ||
                                s.top < 0 ||
                                right > vw ||
                                bottom > vh
                            )
                                broken.push(`${at}: off screen`);
                            if (
                                s.left < x + w &&
                                right > x &&
                                s.top < y + h &&
                                bottom > y
                            )
                                broken.push(`${at}: over the host`);
                            if (dock && s.left < band && right > vw - band)
                                broken.push(`${at}: no side for the dock`);
                        }
            }
            expect(broken).toEqual([]);
        }
    );

    const screen = { width: 1440, height: 900 };

    it("opens to the right of the host, even with more room on its left", () => {
        const s = spreadPlacement(
            rect(900, 400, 100, 140),
            3,
            false,
            screen,
            true
        );
        expect(s?.side).toBe("right");
        expect(s!.left).toBeGreaterThan(1000);
    });

    it("goes above a host on the right edge, below when there is no room above", () => {
        const at = (y: number) =>
            spreadPlacement(rect(1330, y, 100, 140), 3, false, screen, true)
                ?.side;
        expect(at(500)).toBe("above");
        expect(at(10)).toBe("below");
    });

    it("rises off the Pass controls when there is room above them", () => {
        const controls = rect(1108, 583, 320, 189);
        const host = rect(920, 460, 100, 140);
        const free = spreadPlacement(host, 5, false, screen, true, null)!;
        const raised = spreadPlacement(host, 5, false, screen, true, controls)!;
        expect(free.top + free.height).toBeGreaterThan(controls.top);
        expect(raised.top + raised.height).toBeLessThan(controls.top);
    });

    it("has no place for more cards than the screen can hold", () => {
        expect(
            spreadPlacement(
                rect(400, 150, 43, 60),
                40,
                false,
                { width: 844, height: 390 },
                false
            )
        ).toBeNull();
    });
});

describe("seenHostBox", () => {
    it("turns a tapped host's box around its centre", () => {
        expect(seenHostBox(rect(100, 100, 100, 140), true)).toEqual(
            rect(80, 120, 140, 100)
        );
    });
});

describe("withinAll", () => {
    it("holds the way between two separate boxes, not the board around them", () => {
        const boxes = [rect(0, 100, 50, 50), rect(200, 0, 50, 50)];
        expect(withinAll({ x: 120, y: 80 }, boxes)).toBe(true);
        expect(withinAll({ x: 300, y: 80 }, boxes)).toBe(false);
        expect(withinAll({ x: 120, y: 200 }, boxes)).toBe(false);
    });
});
