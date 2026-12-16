import { describe, expect, it } from "vitest";
import { avatarSeatIds, normalizeAvatar, seatUserId } from "../avatar";

const PRINT = "0f3c9d6e-2b1a-4c58-9a77-3d1e5f8a1b22";

describe("normalizeAvatar (issue #11678)", () => {
    it("accepts a print id and an in-range crop", () => {
        expect(
            normalizeAvatar({ printId: PRINT, x: 0.4, y: 0.6, zoom: 2 })
        ).toEqual({ printId: PRINT, x: 0.4, y: 0.6, zoom: 2 });
    });

    it("lowercases and trims the print id", () => {
        expect(
            normalizeAvatar({
                printId: ` ${PRINT.toUpperCase()} `,
                x: 0.5,
                y: 0.5,
                zoom: 1,
            }).printId
        ).toBe(PRINT);
    });

    it.each([
        ["a token id", "token:Goblin|R"],
        ["a twin id", `${PRINT}#back`],
        ["a free string", "not-a-card"],
        ["an empty id", ""],
    ])("rejects %s", (_label, printId) => {
        expect(() =>
            normalizeAvatar({ printId, x: 0.5, y: 0.5, zoom: 1 })
        ).toThrow(/print/i);
    });

    it.each([
        { x: -0.1, y: 0.5, zoom: 1 },
        { x: 0.5, y: 1.1, zoom: 1 },
        { x: 0.5, y: 0.5, zoom: 0.9 },
        { x: 0.5, y: 0.5, zoom: 4.1 },
        { x: Number.NaN, y: 0.5, zoom: 1 },
    ])("rejects an out-of-range crop %j", (crop) => {
        expect(() => normalizeAvatar({ printId: PRINT, ...crop })).toThrow(
            /crop/i
        );
    });
});

describe("seatUserId", () => {
    it("strips the solo seat suffix and leaves a user id alone", () => {
        expect(seatUserId("abc123-p1")).toBe("abc123");
        expect(seatUserId("abc123-p2")).toBe("abc123");
        expect(seatUserId("abc123")).toBe("abc123");
    });
});

describe("avatarSeatIds", () => {
    it("drops the Bot seat of a vs-AI game, which would borrow the human's art", () => {
        expect(avatarSeatIds(["u1-p1", "u1-p2"], true)).toEqual(["u1-p1"]);
    });
    it("keeps both seats of a solo hot-seat or a 2-player game", () => {
        expect(avatarSeatIds(["u1-p1", "u1-p2"], false)).toEqual([
            "u1-p1",
            "u1-p2",
        ]);
        expect(avatarSeatIds(["u1", "u2"], true)).toEqual(["u1", "u2"]);
    });
});
