// Bot-play sweep (ADR 0105 § 7.2, issue #3830) — a card that reaches outside
// the game (CR 400.11b). The position's sideboard holds one card the wish can
// use; a play permission's card must be castable from the lands the wish
// leaves untapped, or the permission plays nothing and passing wins.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import { playBotReachSeats } from "../botReach";
import { outsideGamePose } from "../botReachOutsideGame";

describe("Bot-play sweep (ADR 0105 § 7.2) — outside the game (CR 400.11b)", () => {
    it("poses a bring-to-hand wish against a card its filter matches, a play permission against a colourless two-drop", () => {
        expect(outsideGamePose(getCardByName("Burning Wish"))).toEqual([
            { name: "Mind Twist", owner: "me" },
        ]);
        expect(outsideGamePose(getCardByName("Wish"))).toEqual([
            { name: "Mind Stone", owner: "me" },
        ]);
    });

    it("played — a play permission whose posed card the spare lands cast", () => {
        expect(playBotReachSeats(getCardByName("Wish"))).toEqual([
            { holderId: "p1", verdict: { outcome: "played" } },
            { holderId: "p2", verdict: { outcome: "played" } },
        ]);
    }, 600_000);
});
