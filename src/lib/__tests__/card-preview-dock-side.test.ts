// Issue #10463 — the hover dock defaults LEFT; it goes RIGHT for a land in
// play, or when the left rect would overlap the hovered card or a lit card.
// The hovered card outranks the lit ones. Pure decision.
import { describe, it, expect } from "vitest";
import {
    DOCK_WIDTH,
    chooseDockSide,
    dockWidth,
    previewFaceCount,
} from "../card-preview-placement";

const VP = { width: 1440, height: 900 };
const card = (left: number, width = 90) => ({ left, right: left + width });
const at = (left: number, width = 90) => ({ rect: card(left, width) });
const LEFT_CARD = 20;
const RIGHT_CARD = 1440 - 8 - 90;

describe("chooseDockSide (issue #10463)", () => {
    it("no overlap → left", () => {
        expect(chooseDockSide(at(600), DOCK_WIDTH, VP)).toBe("left");
        expect(chooseDockSide(at(RIGHT_CARD), DOCK_WIDTH, VP)).toBe("left");
    });

    it("left overlaps the hovered card only → right", () => {
        expect(chooseDockSide(at(LEFT_CARD), DOCK_WIDTH, VP)).toBe("right");
    });

    it("left overlaps a lit card only → right", () => {
        expect(chooseDockSide(at(600), DOCK_WIDTH, VP, [card(LEFT_CARD)])).toBe(
            "right"
        );
    });

    it("lit cards on both sides → left", () => {
        const lit = [card(LEFT_CARD), card(RIGHT_CARD)];
        expect(chooseDockSide(at(600), DOCK_WIDTH, VP, lit)).toBe("left");
    });

    it("never covers the hovered card, even with lit cards on both sides", () => {
        const lit = [card(LEFT_CARD), card(RIGHT_CARD)];
        expect(chooseDockSide(at(LEFT_CARD), DOCK_WIDTH, VP, lit)).toBe(
            "right"
        );
        expect(chooseDockSide(at(RIGHT_CARD), DOCK_WIDTH, VP, lit)).toBe(
            "left"
        );
    });

    it("both docks reach the hovered card → the side away from it", () => {
        const narrow = { width: 700, height: 900 };
        expect(chooseDockSide(at(300, 90), DOCK_WIDTH, narrow)).toBe("right");
        expect(chooseDockSide(at(320, 90), DOCK_WIDTH, narrow)).toBe("left");
    });

    it("a land in play → right, unless the right dock would cover it", () => {
        const land = (left: number) => ({ ...at(left), landInPlay: true });
        const lit = [card(RIGHT_CARD)];
        expect(chooseDockSide(land(600), DOCK_WIDTH, VP, lit)).toBe("right");
        expect(chooseDockSide(land(RIGHT_CARD), DOCK_WIDTH, VP)).toBe("left");
    });

    it("a card ending exactly at the left band's edge is clear → left", () => {
        const edge = 8 + DOCK_WIDTH;
        expect(
            chooseDockSide(
                { rect: { left: edge, right: edge + 90 } },
                DOCK_WIDTH,
                VP
            )
        ).toBe("left");
    });

    it("a double-width dock widens the band", () => {
        const left = 8 + DOCK_WIDTH + 10; // outside 1x left band
        expect(chooseDockSide(at(left, 50), dockWidth(1), VP)).toBe("left");
        expect(chooseDockSide(at(left, 50), dockWidth(2), VP)).toBe("right");
    });
});

// Issue #13746 — the panel is one single-card width per printed face shown.
describe("previewFaceCount / dockWidth by faces (issue #13746)", () => {
    const single = { hasOriginal: false, hasBack: false, hasPrint: true };
    it("Printed card: a DFC shows two faces, a copy of a DFC three", () => {
        expect(previewFaceCount("printed", single)).toBe(1);
        expect(previewFaceCount("printed", { ...single, hasBack: true })).toBe(
            2
        );
        expect(
            previewFaceCount("printed", {
                hasOriginal: true,
                hasBack: true,
                hasPrint: true,
            })
        ).toBe(3);
        expect(
            previewFaceCount("printed", { ...single, hasOriginal: true })
        ).toBe(2);
    });
    it("Live text: a DFC keeps the single width, a copy two", () => {
        expect(previewFaceCount("computed", { ...single, hasBack: true })).toBe(
            1
        );
        expect(
            previewFaceCount("computed", {
                hasOriginal: true,
                hasBack: true,
                hasPrint: true,
            })
        ).toBe(2);
    });
    it("dockWidth scales by face count", () => {
        expect(dockWidth(1)).toBe(DOCK_WIDTH);
        expect(dockWidth(2)).toBe(DOCK_WIDTH * 2);
        expect(dockWidth(3)).toBe(DOCK_WIDTH * 3);
    });
});
