// Unit tests for the smoke generator's "<damage> target <type>. If that
// permanent is a <subtype> <type>, <body>" shape: an `if` whose predicate asks
// the announced target for one card type and one subtype (CR 608.2h — the
// target is read as the spell resolves). The canned target is a generic
// filler that carries no subtype, so only the not-taken branch can be run; the
// taken one is reported as a skipped branch, never as an unguarded site.
// The catalogue sweep lives in `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import { describe, it, expect } from "vitest";
import type { EffectOp } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import {
    FILLER_CARD_DEFINITION,
    planSmokeBranches,
} from "../scenarioGenerator";

registerTokenDefinition(FILLER_CARD_DEFINITION);

const gated = (filter: Record<string, unknown>): EffectOp[] =>
    [
        { op: "dealDamage", amount: 5, to: { target: 0 } },
        {
            op: "if",
            predicate: { objectMatchesFilter: { target: 0 }, filter },
            then: [{ op: "draw", player: "controller", count: 1 }],
        },
    ] as EffectOp[];

describe("an if on the announced target's power (CR 208.1, CR 608.2h)", () => {
    /** The one branch the canned target decides, for a power bound. */
    const branchesOf = (filter: Record<string, unknown>) =>
        planSmokeBranches(gated(filter)).plans.map(
            (p) => p.kind === "run" && p.branch
        );

    it("reads the bound off the canned target's own power", () => {
        const [low] = branchesOf({ powerAtMost: 0 });
        const [high] = branchesOf({ powerAtLeast: 1 });
        expect(low).toContain("[0:false]");
        expect(high).toContain("[0:true]");
    });
});

describe("a power gate after an Op that changes the power (CR 608.2c)", () => {
    it("is not read off the board as built", () => {
        const [, gate] = gated({ powerAtMost: 0 });
        const { plans } = planSmokeBranches([
            {
                op: "pump",
                target: { target: 0 },
                power: -9,
                toughness: 0,
                duration: { phase: "end-of-turn" },
            },
            gate!,
        ]);
        expect(plans.every((p) => p.kind === "skip")).toBe(true);
    });
});

describe("an if on the announced target's type and subtype (CR 608.2h)", () => {
    it("runs the branch where the filler target is not that subtype and reports the other", () => {
        const { plans, skipped } = planSmokeBranches(
            gated({ type: "Planeswalker", subtype: "Chandra" }),
            undefined,
            undefined,
            ["Creature", "Planeswalker"]
        );
        expect(plans.map((p) => p.kind)).toEqual(["run"]);
        expect(skipped.map((s) => s.reason).join("\n")).toContain(
            "no canned scenario makes the predicate true"
        );
    });

    it("leaves a filter reading anything else to the legacy runtime-branch skip", () => {
        const { plans } = planSmokeBranches(
            gated({ type: "Planeswalker", subtype: "Chandra", name: "X" })
        );
        expect(
            plans.every(
                (p) =>
                    p.kind === "skip" &&
                    p.skips.some((s) => s.code === "runtime-branch")
            )
        ).toBe(true);
    });
});
