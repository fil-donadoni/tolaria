// Unit tests for the smoke generator's sacrifice-then-find form (issue
// #15312): "Sacrifice an artifact. If you do, search your library for an
// artifact card. If that card's mana value is less than or equal to the
// sacrificed artifact's mana value, put it onto the battlefield. If it's
// greater, <else>. Then shuffle." (Transmute Artifact). The plan seeds the
// `then` world: an artifact to sacrifice, one it spares, a library artifact of
// lesser mana value the canned search finds, and one it does not take. The
// catalogue sweep that runs the plan over the real card is
// `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import { describe, it, expect } from "vitest";
import type { EffectOp } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import { makeInstance } from "../../../cards/__tests__/setup.helper";
import { resolveAnsweringChoices } from "../../../cards/__tests__/smokeChoices.helper";
import {
    CASTER_ID,
    FILLER_CARD_DEFINITION,
    SMOKE_SKIP_CLASS,
    planSmokeBranches,
    type Plan,
} from "../scenarioGenerator";

registerTokenDefinition(FILLER_CARD_DEFINITION);

type RunPlan = Extract<Plan, { kind: "run" }>;

const foundMv = {
    sum: {
        of: { ref: "$found" },
        read: "manaValue",
        zone: "library",
        player: "controller",
    },
};

const toBattlefield = (to: string): EffectOp =>
    ({
        op: "moveZone",
        cards: { ref: "$found" },
        player: "controller",
        from: "library",
        to,
    }) as EffectOp;

/** The script's shape; `compare` is the comparison operator the `if` reads. */
function script(compare: string = "le", shuffle = true): EffectOp[] {
    return [
        {
            op: "choice",
            kind: "sacrifice-permanents",
            player: "controller",
            zone: "battlefield",
            filter: { type: "Artifact" },
            count: 1,
            prompt: "Sacrifice an artifact.",
            bind: "$sacPick",
        },
        { op: "sacrifice", permanents: { ref: "$sacPick" }, bind: "$sac" },
        {
            op: "if",
            predicate: { boundMatchesFilter: { ref: "$sac" }, filter: {} },
            then: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { type: "Artifact" },
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for an artifact card.",
                    bind: "$found",
                },
                {
                    op: "if",
                    predicate: {
                        left: foundMv,
                        op: compare,
                        right: { ref: "$sac.manaValue" },
                    },
                    then: [toBattlefield("battlefield")],
                    else: [
                        {
                            op: "mayPay",
                            player: "controller",
                            cost: {
                                genericEqualTo: {
                                    difference: {
                                        from: foundMv,
                                        minus: { ref: "$sac.manaValue" },
                                    },
                                },
                            },
                            prompt: "Pay the difference?",
                            bind: "$paid",
                        },
                        {
                            op: "if",
                            predicate: { binding: "$paid" },
                            then: [toBattlefield("battlefield")],
                            else: [toBattlefield("graveyard")],
                        },
                    ],
                },
                ...(shuffle
                    ? [
                          {
                              op: "libraryLook",
                              action: "shuffle",
                              player: "controller",
                          } as EffectOp,
                      ]
                    : []),
            ],
        },
    ] as EffectOp[];
}

function runPlans(effects: EffectOp[]): RunPlan[] {
    const { plans } = planSmokeBranches(effects);
    return plans.filter((plan): plan is RunPlan => plan.kind === "run");
}

function cast(plan: RunPlan, effects: EffectOp[], id: string): void {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { U: 2 },
        types: ["Sorcery"],
        effects,
    });
    plan.scenario.state.stack.push({
        ...makeInstance(id, {
            controllerId: CASTER_ID,
            ownerId: CASTER_ID,
            zone: "hand",
        }),
        castById: CASTER_ID,
        targets: plan.scenario.targets,
    });
    resolveAnsweringChoices(plan.scenario.state, plan.scenario);
}

function failed(plan: RunPlan): string[] {
    return plan.assertions
        .map((a) => ({ a, r: a.check(plan.scenario.state) }))
        .filter(({ r }) => !r.ok)
        .map(({ a, r }) => `${a.label}: ${r.detail ?? ""}`);
}

describe("smoke generator — sacrifice, find, compare mana value (CR 701.21a, CR 701.23a, CR 202.3, issue #15312)", () => {
    it("plans the `then` world as one run, and every assertion holds when resolved", () => {
        const { plans } = planSmokeBranches(script());
        expect(plans).toHaveLength(1);
        expect(plans[0]!.kind).toBe("run");
        const plan = plans[0] as RunPlan;
        cast(plan, script(), "smoke-sacrifice-find-ok");
        expect(failed(plan)).toEqual([]);
        const labels = plan.assertions.map((a) => a.label).join(" | ");
        expect(labels).toMatch(/sacrifice/);
        expect(labels).toMatch(/battlefield/);
    });

    it("leaves the untaken `else` an op-covered skip, never a card-dependent one", () => {
        const { skipped } = planSmokeBranches(script());
        expect(skipped.length).toBeGreaterThan(0);
        for (const skip of skipped)
            expect(SMOKE_SKIP_CLASS[skip.code]).toBe("op-covered");
    });

    it("reds a script that sends the found card to the graveyard instead", () => {
        const wrong = script();
        const inner = (
            (wrong[2] as { then: EffectOp[] }).then[1] as {
                then: EffectOp[];
            }
        ).then;
        inner[0] = toBattlefield("graveyard");
        const plan = runPlans(script())[0]!;
        cast(plan, wrong, "smoke-sacrifice-find-wrong-dest");
        expect(failed(plan).length).toBeGreaterThan(0);
    });

    it("reds a script that fails to sacrifice the picked artifact", () => {
        const wrong = script();
        wrong.splice(1, 1);
        const plan = runPlans(script())[0]!;
        cast(plan, wrong, "smoke-sacrifice-find-no-sacrifice");
        expect(failed(plan).length).toBeGreaterThan(0);
    });

    it("plans no run for a comparison other than 'less than or equal'", () => {
        // A `gt` gate puts the seeded (lesser) find on the else side: this
        // form's `then` world does not apply.
        expect(runPlans(script("gt"))).toEqual([]);
    });
});
