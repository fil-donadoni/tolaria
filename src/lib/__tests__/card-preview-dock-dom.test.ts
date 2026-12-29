// @vitest-environment happy-dom
// Issues #9500, #10463 — the hovered element is classified by its live rect;
// lit nodes skip the hovered card itself.
import { describe, it, expect, afterEach } from "vitest";
import {
    dockAnchorOf,
    keepClearRects,
    litNodeRects,
} from "../card-preview-dock-dom";

afterEach(() => {
    document.body.innerHTML = "";
});

function mount(html: string): HTMLElement {
    document.body.innerHTML = html;
    return document.querySelector<HTMLElement>("[data-hovered]")!;
}

describe("dockAnchorOf (issue #10463)", () => {
    it("is the element's live rect, whatever surface it sits on", () => {
        const el = mount(
            '<div data-arrow-anchor-permanent="pw" data-preview-dock-side="left"><div data-hovered></div></div>'
        );
        expect(dockAnchorOf(el)).toEqual({
            rect: el.getBoundingClientRect(),
            landInPlay: false,
        });
    });

    it("flags a land only on the battlefield", () => {
        const inPlay = mount(
            '<div data-arrow-anchor-permanent="l"><i data-hovered></i></div>'
        );
        expect(dockAnchorOf(inPlay, true).landInPlay).toBe(true);
        expect(dockAnchorOf(inPlay, false).landInPlay).toBe(false);
        const inHand = mount("<i data-hovered></i>");
        expect(dockAnchorOf(inHand, true).landInPlay).toBe(false);
    });
});

describe("litNodeRects (issue #9500)", () => {
    it("measures every lit node but the hovered card", () => {
        const el = mount(
            '<div data-arrow-anchor-permanent="angel"><div data-hovered></div></div>' +
                '<div data-arrow-anchor-permanent="pw"></div>' +
                '<div data-arrow-anchor-player="p2"></div>'
        );
        expect(litNodeRects(new Set(["angel", "pw", "p2"]), el)).toHaveLength(
            2
        );
        expect(litNodeRects(null, el)).toEqual([]);
    });
});

describe("keepClearRects (issue #15124)", () => {
    it("is the whole floating group a card sits in, and nothing for a card on its own", () => {
        document.body.innerHTML = `
            <div data-preview-keep-clear id="group"><i id="in"></i></div>
            <i id="alone"></i>`;
        const group = document.getElementById("group")!;
        const box = new DOMRect(400, 100, 320, 150);
        group.getBoundingClientRect = () => box;
        expect(keepClearRects(document.getElementById("in")!)).toEqual([box]);
        expect(keepClearRects(document.getElementById("alone")!)).toEqual([]);
    });
});
