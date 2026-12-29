// Issue #15124 — the board's focus veil is cut around what the player SEES: a
// tapped permanent's interactive box never turns, its visual layer does.
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import BoardFocusLayer from "../board-focus-layer";

const ROOT = { current: document.documentElement };
const LIT = new Set(["wurm"]);

function Board({ tapped, veil }: { tapped: boolean; veil?: boolean }) {
    const box = (r: DOMRect) => (el: HTMLElement | null) => {
        if (el) el.getBoundingClientRect = () => r;
    };
    return (
        <div>
            <div
                data-arrow-anchor-permanent="wurm"
                data-tapped={tapped ? "true" : undefined}
                ref={box(new DOMRect(104, 104, 100, 140))}
            >
                <div
                    data-tap-visual
                    ref={box(new DOMRect(84, 124, 140, 100))}
                />
            </div>
            <BoardFocusLayer boardRef={ROOT} nodes={LIT} veil={veil}>
                {() => <p>content</p>}
            </BoardFocusLayer>
        </div>
    );
}

const clip = () => screen.getByTestId("board-focus-veil").style.clipPath;

describe("BoardFocusLayer", () => {
    it("cuts the veil around the box of an untapped card", () => {
        render(<Board tapped={false} />);
        // Padded 4px, corner radius 8: the trace starts at x 100 + 8, y 100.
        expect(clip()).toContain("M 108 100");
    });

    it("cuts it around the turned face of a tapped one", () => {
        render(<Board tapped />);
        expect(clip()).toContain("M 88 120");
    });

    it("draws its content without a veil when the board is already dimmed", () => {
        render(<Board tapped={false} veil={false} />);
        expect(screen.queryByTestId("board-focus-veil")).toBeNull();
        expect(screen.getByText("content")).toBeTruthy();
    });
});
