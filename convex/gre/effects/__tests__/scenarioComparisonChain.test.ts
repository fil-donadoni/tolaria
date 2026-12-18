// The smoke generator's branch planner over per-player comparisons: "if an
// opponent controls more lands than you", "… has more life than you", "… has
// more cards in hand than you". Each `if` reads its operands when ITS sentence
// is performed (CR 608.2c), so a later `if` may be read off the canned board
// only when no earlier Op of the script can change what it counts.

import { describe, it, expect } from "vitest";
import type { EffectOp, EffectValue } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import { makeInstance } from "../../../cards/__tests__/setup.helper";
import { EFFECT_TREASURE_TOKEN, FISH_TOKEN } from "../../../cards/sharedTokens";
import { resolveTopOfStack } from "../../state";
import {
    CASTER_ID,
    FILLER_CARD_DEFINITION,
    planSmokeBranches,
} from "../scenarioGenerator";

registerTokenDefinition(FILLER_CARD_DEFINITION);

type Side = "opponent" | "controller";

const opponentHasMore = (
    of: (side: Side) => EffectValue,
    then: EffectOp[],
    otherwise?: EffectOp[]
): EffectOp => ({
    op: "if",
    predicate: { left: of("opponent"), op: "gt", right: of("controller") },
    then,
    ...(otherwise === undefined ? {} : { else: otherwise }),
});

const loseOne: EffectOp[] = [{ op: "loseLife", player: "opponent", amount: 1 }];

const permanentsOf =
    (type: "Land" | "Creature") =>
    (side: Side): EffectValue => ({
        count: { zone: "battlefield", controller: side, filter: { type } },
    });
const handOf = (side: Side): EffectValue => ({
    count: { zone: "hand", controller: side },
});
const lifeOf = (side: Side): EffectValue => ({ lifeTotal: { of: side } });

const fourComparisons: EffectOp[] = [
    opponentHasMore(permanentsOf("Land"), [
        {
            op: "createToken",
            token: EFFECT_TREASURE_TOKEN,
            controller: "controller",
            count: 1,
        },
    ]),
    opponentHasMore(lifeOf, [
        { op: "gainLife", player: "controller", amount: 4 },
    ]),
    opponentHasMore(permanentsOf("Creature"), [
        {
            op: "createToken",
            token: FISH_TOKEN,
            controller: "controller",
            count: 2,
        },
    ]),
    opponentHasMore(handOf, [{ op: "draw", player: "controller", count: 1 }]),
];

/** Plans `effects` as a spell, resolves every run plan through the real
 *  engine and asserts its declared outcomes; returns the branch labels. Only
 *  the outcome whose taken branches hold no Op may go unrun. */
function runEveryBranch(effects: EffectOp[], prefix: string): string[] {
    const { plans, skipped } = planSmokeBranches(effects);
    expect(skipped.map((k) => k.code)).toEqual(
        skipped.map(() => "no-assertable-outcome")
    );
    expect(skipped.length).toBeLessThanOrEqual(1);
    return plans.map((plan, i) => {
        if (plan.kind !== "run")
            throw new Error(
                `expected a run plan: ${JSON.stringify(plan.skips)}`
            );
        const id = `${prefix}-${i}`;
        registerTokenDefinition({
            id,
            name: id,
            rarity: "common",
            manaCost: { W: 1 },
            types: ["Sorcery"],
            effects,
        });
        const state = plan.scenario.state;
        state.stack.push({
            ...makeInstance(id, {
                controllerId: CASTER_ID,
                ownerId: CASTER_ID,
                zone: "hand",
            }),
            castById: CASTER_ID,
            targets: plan.scenario.targets,
        });
        resolveTopOfStack(state);
        for (const a of plan.assertions)
            expect(a.check(state).ok, `${plan.branch}: ${a.label}`).toBe(true);
        return plan.branch ?? "";
    });
}

/** Every `index:outcome` pair the run plans realised. */
function realised(branches: readonly string[]): Set<string> {
    return new Set(
        branches.flatMap((b) => b.slice(1, b.indexOf("]")).split(","))
    );
}

describe("smoke branch planner — per-player comparisons (CR 608.2c, CR 109.5)", () => {
    it("runs both outcomes of a creature count compared across the two seats", () => {
        const branches = runEveryBranch(
            [
                opponentHasMore(
                    permanentsOf("Creature"),
                    [{ op: "gainLife", player: "controller", amount: 3 }],
                    loseOne
                ),
            ],
            "cmp-creatures"
        );
        expect(realised(branches)).toEqual(new Set(["0:true", "0:false"]));
    });

    it("runs both outcomes of a hand size compared across the two seats (CR 402.3)", () => {
        const branches = runEveryBranch(
            [
                opponentHasMore(
                    handOf,
                    [{ op: "draw", player: "controller", count: 1 }],
                    loseOne
                ),
            ],
            "cmp-hand"
        );
        expect(realised(branches)).toEqual(new Set(["0:true", "0:false"]));
    });

    it("runs both outcomes of a life total comparison (CR 119.3)", () => {
        const branches = runEveryBranch(
            [
                opponentHasMore(
                    lifeOf,
                    [{ op: "gainLife", player: "controller", amount: 4 }],
                    [{ op: "draw", player: "controller", count: 1 }]
                ),
            ],
            "cmp-life"
        );
        expect(realised(branches)).toEqual(new Set(["0:true", "0:false"]));
    });

    it("runs both outcomes of each of four sequential comparisons", () => {
        const branches = runEveryBranch(fourComparisons, "cmp-chain");
        expect(realised(branches)).toEqual(
            new Set([0, 1, 2, 3].flatMap((i) => [`${i}:true`, `${i}:false`]))
        );
    });

    it("reads a creature count as built after a draw and a life loss before it", () => {
        const branches = runEveryBranch(
            [
                { op: "draw", player: "controller", count: 1 },
                { op: "loseLife", player: "opponent", amount: 1 },
                opponentHasMore(
                    permanentsOf("Creature"),
                    [{ op: "gainLife", player: "controller", amount: 3 }],
                    [{ op: "gainLife", player: "controller", amount: 1 }]
                ),
            ],
            "cmp-after-draw"
        );
        expect(realised(branches)).toEqual(new Set(["0:true", "0:false"]));
    });

    it("reads a life total as built after a draw before it", () => {
        const branches = runEveryBranch(
            [
                { op: "draw", player: "controller", count: 1 },
                opponentHasMore(
                    lifeOf,
                    [{ op: "gainLife", player: "controller", amount: 4 }],
                    loseOne
                ),
            ],
            "cmp-life-after-draw"
        );
        expect(realised(branches)).toEqual(new Set(["0:true", "0:false"]));
    });

    it("keeps the legacy skip when an earlier Op adds to the counted set", () => {
        const { plans } = planSmokeBranches([
            {
                op: "createToken",
                token: FISH_TOKEN,
                controller: "controller",
                count: 2,
            },
            opponentHasMore(permanentsOf("Creature"), [
                { op: "gainLife", player: "controller", amount: 3 },
            ]),
        ]);
        expect(plans).toHaveLength(1);
        const plan = plans[0]!;
        if (plan.kind !== "skip") throw new Error("expected a skip plan");
        expect(plan.skips.map((k) => k.code)).toContain("runtime-branch");
    });

    it("keeps the legacy skip when an earlier Op changes a compared life total", () => {
        const { plans } = planSmokeBranches([
            { op: "loseLife", player: "opponent", amount: 2 },
            opponentHasMore(lifeOf, [
                { op: "draw", player: "controller", count: 1 },
            ]),
        ]);
        expect(plans).toHaveLength(1);
        expect(plans[0]!.kind).toBe("skip");
    });
});
