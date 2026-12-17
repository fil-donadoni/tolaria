// `capability:counts` (ADR 0192 Amendment I, point 6): the catalogue in, per
// family how many enablers have a count a rule can read out — the
// measurement owed before an enabler quantity is promised for a family.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../convex/cards";
import type { ExpandedCardDefinition } from "../../convex/cards/types";
import {
    formatCountReport,
    readEnablerCounts,
    readGoalQuantities,
    statesLiteralAmounts,
} from "../lib/capability-counts";

const card = (name: string): ExpandedCardDefinition =>
    getDefinition(getCardByName(name).id);

describe("capability:counts", () => {
    it("reads a family's count through its rule: a count computed in play is not readable", () => {
        const rows = readEnablerCounts(
            ["Thought Scour", "Wheel of Fortune", "Lightning Bolt"].map(card)
        );
        const graveyard = rows.find((row) => row.family === "in-graveyard");
        expect(graveyard).toEqual({
            family: "in-graveyard",
            reading: "quantities",
            enablers: 2,
            readable: 1,
        });
        expect(formatCountReport(rows)).toContain(
            "| `in-graveyard` | quantities | 2 | 1 | 50% |"
        );
    });

    it("reads every other family's through the amounts its cards state", () => {
        expect(
            readEnablerCounts([]).find((row) => row.family === "cheat")?.reading
        ).toBe("proxy");
        // Two cards at random; X cards at random.
        expect(statesLiteralAmounts(card("Hymn to Tourach"))).toBe(true);
        expect(statesLiteralAmounts(card("Mind Twist"))).toBe(false);
    });

    it("counts, per goal, the enablers with a literal count, the chosen and the repeatable", () => {
        const rows = readGoalQuantities(
            ["Entomb", "Bazaar of Baghdad", "Wheel of Fortune"].map(card)
        );
        expect(rows.find((row) => row.goal === "in-graveyard.land")).toEqual({
            goal: "in-graveyard.land",
            enablers: 3,
            literal: 2,
            chosen: 2,
            repeatable: 1,
        });
    });
});
