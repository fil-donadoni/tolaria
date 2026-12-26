// Unit tests for the smoke generator's "return target <permanent>. If a
// permanent was returned this way, <body>" shape: an announced-slot `moveZone`
// whose binding gates the rest of the script (CR 608.2c). The canned run seeds
// the announced object where the move finds it, so the move happens and the
// gate holds; the branch planner replaces the gate by its body and the real
// stack resolves the ORIGINAL script. Sibling of `scenarioSourceExileGate`
// (the same gate over a `$source` move).

import { describe, it, expect } from "vitest";
import type { EffectOp } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import {
    abilityHost,
    FILLER_CARD_DEFINITION,
    planSmokeBranches,
} from "../scenarioGenerator";

registerTokenDefinition(FILLER_CARD_DEFINITION);

const HOST = abilityHost(
    { types: ["Creature" as const], power: 1, toughness: 1 },
    true,
    false,
    "PERMANENT_ENTERED"
);

function bounceThenCounter(gate: Record<string, unknown> = {}): EffectOp[] {
    return [
        {
            op: "moveZone",
            target: { target: 0 },
            to: "hand",
            bind: "$returned",
        },
        {
            op: "if",
            predicate: { boundMatchesFilter: { ref: "$returned" }, filter: {} },
            then: [
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: { ref: "$source" },
                    count: 1,
                },
            ],
            ...gate,
        },
    ] as EffectOp[];
}

describe("smoke generator — gate over an announced-slot move (CR 608.2c)", () => {
    it("plans a run: the gate holds because the seeded target is returned", () => {
        const { plans } = planSmokeBranches(
            bounceThenCounter(),
            HOST,
            "battlefield",
            ["Creature"]
        );
        expect(plans.some((p) => p.kind === "run")).toBe(true);
    });

    it("a gate with an else branch stays a skip (fail-closed)", () => {
        const { plans } = planSmokeBranches(
            bounceThenCounter({ else: [] }),
            HOST,
            "battlefield",
            ["Creature"]
        );
        expect(plans.every((p) => p.kind === "skip")).toBe(true);
    });
});
