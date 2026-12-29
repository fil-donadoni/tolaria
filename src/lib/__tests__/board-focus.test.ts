// Issue #9326 — the focus veil's geometry: which DOM elements a lit node is,
// and the clip path that cuts them out of the veil.
import { describe, it, expect } from "vitest";
import { focusNodeSelectors, veilClipPath } from "../board-focus";
import { zonePileNodeId } from "../target-arrow-geometry";

const holeCount = (d: string) => (d.match(/ M /g) ?? []).length;

/** Is the point painted by the veil? Nonzero winding over the path, corner arcs
 *  read as their chord. */
function isVeiled(d: string, px: number, py: number): boolean {
    let winding = 0;
    let [x, y, sx, sy] = [0, 0, 0, 0];
    const line = (nx: number, ny: number) => {
        if (y <= py !== ny <= py && x + ((py - y) / (ny - y)) * (nx - x) > px)
            winding += ny > y ? 1 : -1;
        [x, y] = [nx, ny];
    };
    for (const [, cmd, rest] of d.matchAll(/([MHVAZ])([^MHVAZ]*)/g)) {
        const n = rest.trim().split(/\s+/).map(Number);
        if (cmd === "M") [x, y, sx, sy] = [n[0], n[1], n[0], n[1]];
        else if (cmd === "H") line(n[0], y);
        else if (cmd === "V") line(x, n[0]);
        else if (cmd === "A") line(n[5], n[6]);
        else line(sx, sy);
    }
    return winding !== 0;
}

describe("focusNodeSelectors", () => {
    it("a zone pile node is its pile anchor", () => {
        expect(focusNodeSelectors(zonePileNodeId("graveyard", "p2"))).toEqual([
            '[data-arrow-anchor-graveyard="p2"]',
        ]);
    });

    it("any other node is looked up as a stack row, a permanent and a player", () => {
        expect(focusNodeSelectors("x1")).toEqual([
            '[data-arrow-anchor-stack="x1"]',
            '[data-arrow-anchor-permanent="x1"]',
            '[data-arrow-anchor-player="x1"]',
            '[data-focus-node="x1"]',
        ]);
    });
});

describe("veilClipPath", () => {
    const r = (left: number, top: number) => ({
        left,
        top,
        width: 100,
        height: 40,
    });

    it("cuts one hole per separate lit element", () => {
        expect(holeCount(veilClipPath([r(0, 0), r(500, 500)], 1000, 800))).toBe(
            2
        );
    });

    it("the same box twice is one hole", () => {
        expect(holeCount(veilClipPath([r(0, 0), r(0, 0)], 1000, 800))).toBe(1);
    });

    it("overlapping holes cut their exact outline: the veil neither fills the overlap back in nor uncovers what is beside them", () => {
        // An L: a tall box, a wide one across it, a third over both.
        const d = veilClipPath(
            [r(100, 100), r(180, 130), r(150, 110)],
            1000,
            800
        );
        expect(isVeiled(d, 110, 110)).toBe(false); // first only
        expect(isVeiled(d, 270, 160)).toBe(false); // second only
        expect(isVeiled(d, 190, 135)).toBe(false); // all three
        expect(isVeiled(d, 270, 104)).toBe(true); // corner of the bounding box
        expect(isVeiled(d, 110, 165)).toBe(true); // the opposite one
        expect(isVeiled(d, 600, 600)).toBe(true);
    });

    it("no lit element: the veil is the whole viewport", () => {
        expect(veilClipPath([], 1000, 800)).toBe("M 0 0 H 1000 V 800 H 0 Z");
    });
});
