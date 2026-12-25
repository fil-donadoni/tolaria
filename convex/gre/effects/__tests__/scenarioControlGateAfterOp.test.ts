// Unit tests for the smoke generator's "<one Op>. If you control a <kind>,
// <body>" shape: a zone-count `if` read after an earlier Op of the script.
// The count is read off the scenario as built, so the earlier Op must leave
// the counted set as it was (CR 608.2c — the sentences are performed in
// order). The catalogue sweep that resolves every such card lives in
// `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import { describe, it, expect } from "vitest";
import type { EffectOp, EffectValue } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import { makeInstance } from "../../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../state";
import {
    CASTER_ID,
    FILLER_CARD_DEFINITION,
    planSmokeBranches,
} from "../scenarioGenerator";

registerTokenDefinition(FILLER_CARD_DEFINITION);

const youControl = (
    filter: Record<string, unknown>,
    controller: "controller" | "opponent" = "controller"
): EffectValue =>
    ({
        count: { zone: "battlefield", controller, filter },
    }) as EffectValue;

/** "<first>. If you control an artifact, draw a card." */
const gated = (first: EffectOp, left = youControl({ type: "Artifact" })) =>
    [
        first,
        {
            op: "if",
            predicate: { left, op: "ge", right: 1 },
            then: [{ op: "draw", player: "controller", count: 1 }],
        },
    ] as EffectOp[];

/** Resolves every run plan of `effects` as a spell; per plan, its branch
 *  label and the cards the caster drew. Every plan assertion must hold. */
function resolveEachBranch(
    effects: EffectOp[],
    prefix: string,
    slotZone?: "graveyard"
): { branch: string | undefined; drew: number }[] {
    const { plans } = planSmokeBranches(effects, undefined, slotZone);
    return plans.map((plan, i) => {
        if (plan.kind !== "run")
            throw new Error(
                `expected a run plan: ${plan.skips.map((s) => s.reason).join("; ")}`
            );
        const id = `${prefix}-${i}`;
        registerTokenDefinition({
            id,
            name: id,
            rarity: "common",
            manaCost: { U: 1 },
            types: ["Instant"],
            effects,
        });
        const state = plan.scenario.state;
        const caster = () => state.players.find((p) => p.id === CASTER_ID)!;
        const before = caster().hand.length;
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
            expect(a.check(state).ok, a.label).toBe(true);
        return { branch: plan.branch, drew: caster().hand.length - before };
    });
}

const BOTH = [
    { branch: "[0:true] count set seeded", drew: 1 },
    { branch: "[0:false] count set empty", drew: 0 },
];

describe("a battlefield-count if after an Op that leaves the count alone (CR 608.2c)", () => {
    it("a pump changes only power and toughness (CR 613.4c)", () => {
        const pump: EffectOp = {
            op: "pump",
            target: { target: 0 },
            power: -1,
            toughness: -1,
            duration: { phase: "end-of-turn" },
        };
        expect(
            resolveEachBranch(
                gated(pump, youControl({ subtype: "Faerie" })),
                "gate-pump"
            )
        ).toEqual(BOTH);
    });

    it("a forEach of pumps over the caster's creatures: the if is sized, only the forEach's own skip stays", () => {
        const anthem: EffectOp = {
            op: "forEach",
            select: {
                set: "permanents",
                zone: "battlefield",
                controller: "controller",
                filter: { type: "Creature" },
            },
            effects: [
                {
                    op: "pump",
                    target: { ref: "$each" },
                    power: 1,
                    toughness: 1,
                    duration: { phase: "end-of-turn" },
                },
            ],
        } as EffectOp;
        const { plans } = planSmokeBranches(gated(anthem));
        const reasons = plans.flatMap((p) =>
            p.kind === "skip" ? p.skips.map((k) => k.reason) : []
        );
        expect(
            reasons.filter((r) =>
                r.includes("the canned generator does not size it")
            )
        ).toEqual([]);
        expect(
            reasons.some((r) => r.includes('construct "forEach" sits beside'))
        ).toBe(true);
    });

    it("damage destroys nothing until state-based actions (CR 704.3)", () => {
        const burn: EffectOp = {
            op: "dealDamage",
            amount: 4,
            to: { target: 0 },
        };
        expect(
            resolveEachBranch(
                gated(burn, youControl({ subtype: "Giant" })),
                "gate-burn"
            )
        ).toEqual(BOTH);
    });

    it("a discard moves cards out of a hand, never off the battlefield (CR 701.9a)", () => {
        const [discard, ...rest] = gated(
            { op: "discard", player: "opponent", cards: { ref: "$d" } },
            youControl({ subtype: "Vampire" })
        );
        const { plans } = planSmokeBranches([
            {
                op: "choice",
                kind: "discard-hand",
                player: "opponent",
                zone: "hand",
                count: 2,
                prompt: "Discard two cards.",
                bind: "$d",
            } as EffectOp,
            discard!,
            ...rest,
        ]);
        expect(
            plans.map((p) => p.kind === "run" && p.branch).filter(Boolean)
        ).toEqual(["[0:true] count set seeded", "[0:false] count set empty"]);
    });

    it("'another <kind>' leaves the source out of the count (CR 608.2c)", () => {
        const pump: EffectOp = {
            op: "pump",
            target: { target: 0 },
            power: 1,
            toughness: 1,
            duration: { phase: "end-of-turn" },
        };
        expect(
            resolveEachBranch(
                gated(
                    pump,
                    youControl({ subtype: "Lizard", excludeSource: true })
                ),
                "gate-another"
            )
        ).toEqual(BOTH);
    });

    it("an if nested in an earlier if's else reads the same board", () => {
        const draw = (count: number): EffectOp =>
            ({ op: "draw", player: "controller", count }) as EffectOp;
        const nested = (first: EffectOp[]): EffectOp[] =>
            [
                {
                    op: "if",
                    predicate: {
                        left: youControl({ type: "Enchantment" }),
                        op: "ge",
                        right: 1,
                    },
                    then: [draw(2)],
                    else: [
                        ...first,
                        {
                            op: "if",
                            predicate: {
                                left: youControl({ type: "Artifact" }),
                                op: "ge",
                                right: 1,
                            },
                            then: [draw(1)],
                        },
                    ],
                },
            ] as EffectOp[];
        const drawn = resolveEachBranch(nested([]), "gate-nested").map(
            (b) => b.drew
        );
        expect(new Set(drawn)).toEqual(new Set([2, 1, 0]));
        // A creature token made in front of it can be the counted artifact.
        const token = {
            op: "createToken",
            token: {
                name: "Thopter",
                types: ["Artifact", "Creature"],
                power: 1,
                toughness: 1,
            },
            controller: "controller",
        } as EffectOp;
        expect(
            planSmokeBranches(nested([token])).plans.every(
                (p) => p.kind === "skip"
            )
        ).toBe(true);
    });

    it("destroying a target the count does not read (CR 701.8a)", () => {
        const destroy: EffectOp = { op: "destroy", target: { target: 0 } };
        expect(resolveEachBranch(gated(destroy), "gate-destroy")).toEqual(BOTH);
    });

    it("returning a graveyard target to its owner's hand", () => {
        const regrow: EffectOp = {
            op: "moveZone",
            target: { target: 0 },
            to: "hand",
        } as EffectOp;
        expect(
            resolveEachBranch(gated(regrow), "gate-regrow", "graveyard")
        ).toEqual(BOTH);
    });
});

describe("a battlefield-count if the earlier Op can change stays a skip", () => {
    it("destroying a target the count reads: no branch runs off the board as built", () => {
        const destroy: EffectOp = { op: "destroy", target: { target: 0 } };
        const { plans } = planSmokeBranches(
            gated(destroy, youControl({ type: "Creature" }, "opponent"))
        );
        expect(plans.every((p) => p.kind === "skip")).toBe(true);
    });

    it("destroying a target into the graveyard the count reads (CR 701.8a)", () => {
        const destroy: EffectOp = { op: "destroy", target: { target: 0 } };
        const graveyardCount = {
            count: {
                zone: "graveyard",
                controller: "opponent",
                filter: { type: "Creature" },
            },
        } as EffectValue;
        const { plans } = planSmokeBranches(gated(destroy, graveyardCount));
        expect(plans.every((p) => p.kind === "skip")).toBe(true);
    });

    it("returning a permanent to the battlefield", () => {
        const reanimate: EffectOp = {
            op: "moveZone",
            target: { target: 0 },
            to: "battlefield",
        } as EffectOp;
        const { plans } = planSmokeBranches(
            gated(reanimate, youControl({ type: "Creature" })),
            undefined,
            "graveyard"
        );
        expect(plans.every((p) => p.kind === "skip")).toBe(true);
    });

    it("damage still changes a life-total operand", () => {
        const burn: EffectOp = {
            op: "dealDamage",
            amount: 2,
            to: { player: "opponent" },
        };
        const { plans } = planSmokeBranches(
            gated(burn, { lifeTotal: { of: "opponent" } } as EffectValue)
        );
        expect(plans.every((p) => p.kind === "skip")).toBe(true);
    });
});
