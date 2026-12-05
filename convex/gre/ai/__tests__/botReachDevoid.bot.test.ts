// CR 702.114a — a devoid card is colourless but still costs its coloured pips,
// so the reach census must seed the lands its COST demands: seeded from its
// colour it would hold Plains and never be castable, reading as a Bot Gap.

import { describe, expect, it } from "vitest";
import { botReachSpec } from "../botReach";
import { getDefinition } from "../../../cards/index";

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

describe("bot reach seeds a devoid card's castable lands (CR 702.114a)", () => {
    it("a colourless {1}{G} card gets Forests", () => {
        const names = botReachSpec({
            ...grizzlyBears(),
            staticAbilities: ["devoid"],
        }).cards.map((c) => c.name);
        expect(names).toContain("Forest");
        expect(names).not.toContain("Plains");
    });
});
