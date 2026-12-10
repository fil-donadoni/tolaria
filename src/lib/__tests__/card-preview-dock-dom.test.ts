// @vitest-environment happy-dom
// Issues #9500, #10463 — the hovered element is classified by its live rect;
// lit nodes skip the hovered card itself.
import { describe, it, expect, afterEach } from "vitest";
import { dockAnchorOf, litNodeRects } from "../card-preview-dock-dom";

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
        expect(dockAnchorOf(el)).toEqual({ rect: el.getBoundingClientRect() });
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
