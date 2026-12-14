import { describe, it, expect } from "vitest";
import { inertClassifyLane } from "./lane-inert-sources.helper";
import {
    classifyScenarioSection,
    owesScenario,
    scenarioRefusal,
} from "../lib/scenario-block";

// The `check:ui` receipt half of these refusals is gone with its parser (ADR
// 0191 §6, issue #12435): no PR owes a walk.

describe("pr-refusals — a cards-lane landing is treated like engine (ADR 0136 §4, issue #3778)", () => {
    // The preset-scenario refusal is path-based (ADR 0044). A card PR used to
    // classify `engine`; it now classifies `cards`, and the decision may not
    // change with it: scenario owed.
    const CARD_DIFF = [
        "convex/cards/sets/lea/red.cards.ts",
        "data/card-index.json",
        "data/cr/citations-ledger.json",
    ];

    it("the card diff really is the cards lane (else the rest proves nothing)", () => {
        expect(inertClassifyLane(CARD_DIFF).lane).toBe("cards");
    });

    it("owes a preset scenario — a body without one is refused", () => {
        expect(owesScenario(CARD_DIFF)).toBe(true);
        expect(
            scenarioRefusal(
                classifyScenarioSection("## Summary\n\nno scenario here\n"),
                owesScenario(CARD_DIFF)
            )
        ).not.toBeNull();
    });
});
