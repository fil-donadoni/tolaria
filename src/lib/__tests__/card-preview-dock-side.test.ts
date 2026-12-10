// Issue #10463 — the hover dock defaults LEFT; it goes RIGHT only when the
// left dock rect would overlap the hovered card or a lit card and the right
// one would not. Pure decision.
import { describe, it, expect } from "vitest";
import {
    DOCK_WIDTH,
    chooseDockSide,
    dockWidth,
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

    it("both sides overlap → left", () => {
        expect(
            chooseDockSide(at(LEFT_CARD), DOCK_WIDTH, VP, [card(RIGHT_CARD)])
        ).toBe("left");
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
        expect(chooseDockSide(at(left, 50), dockWidth(false), VP)).toBe("left");
        expect(chooseDockSide(at(left, 50), dockWidth(true), VP)).toBe("right");
    });
});
