// Unit tests for the smoke generator's milled pick: "mill N cards. You may put
// a land card from among them into your hand" — a `mill` whose `bindAll` names
// the milled cards, a `choose-graveyard-card` choice whose `candidates` are
// exactly that bound set, and the `moveZone` of its pick. The generator seeds
// the top of the library and a card the filter admits already in the
// graveyard, runs the real mill, answers the choice from among the milled
// cards only (CR 701.17a) and asserts the move. The catalogue sweep
// that runs these plans over real cards is
// `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import { describe, it, expect } from "vitest";
import type { EffectOp } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import {
    CASTER_ID,
    FILLER_CARD_DEFINITION,
    planSmokeBranches,
    planSmokeTest,
    type Plan,
} from "../scenarioGenerator";
import { makeInstance } from "../../../cards/__tests__/setup.helper";
import { resolveAnsweringChoices } from "../../../cards/__tests__/smokeChoices.helper";

registerTokenDefinition(FILLER_CARD_DEFINITION);

type RunPlan = Extract<Plan, { kind: "run" }>;

const MILL: EffectOp = {
    op: "mill",
    player: "controller",
    count: 3,
    bindAll: "$milled",
};

const PICK: EffectOp = {
    op: "choice",
    kind: "choose-graveyard-card",
    player: "controller",
    zone: "graveyard",
    candidates: [{ ref: "$milled" }],
    filter: { type: "Land" },
    count: { min: 0, max: 1 },
    prompt: "You may put a land card from among the milled cards into your hand.",
    bind: "$land",
};

const MOVE: EffectOp = {
    op: "moveZone",
    cards: { ref: "$land" },
    player: "controller",
    from: "graveyard",
    to: "hand",
};

/** "Whenever Six attacks, mill three cards. You may put a land card from among
 *  them into your hand." */
const MILLED_PICK: EffectOp[] = [MILL, PICK, MOVE];

/** "…If you put a Town card into your hand this way, you gain 2 life." */
const TOWN_GATE: EffectOp = {
    op: "if",
    predicate: {
        picksMatchFilter: { ref: "$land" },
        player: "controller",
        zone: "hand",
        filter: { subtype: "Town" },
    },
    then: [{ op: "gainLife", player: "controller", amount: 2 }],
};

function runPlan(effects: EffectOp[]): RunPlan {
    const plan = planSmokeTest(effects);
    if (plan.kind !== "run")
        throw new Error(plan.skips.map((s) => s.reason).join("; "));
    return plan;
}

/** Resolves `cast` as a sorcery in the plan's scenario, the canned chooser
 *  answering, and returns the assertions that failed. */
function failedAfterResolving(
    plan: RunPlan,
    cast: EffectOp[],
    id: string
): string[] {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { G: 1 },
        types: ["Sorcery"],
        effects: cast,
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
    return plan.assertions
        .map((a) => ({ a, r: a.check(plan.scenario.state) }))
        .filter(({ r }) => !r.ok)
        .map(({ a, r }) => `${a.label}: ${r.detail ?? ""}`);
}

const caster = (plan: RunPlan) =>
    plan.scenario.state.players.find((p) => p.id === CASTER_ID)!;

describe('"mill three cards. You may put a land card from among them into your hand" (CR 701.17a)', () => {
    it("seeds the top three library cards and a land already in the graveyard, answering one milled land", () => {
        const plan = runPlan(MILLED_PICK);
        const library = caster(plan).library;
        const graveyard = caster(plan).graveyard;
        expect(library).toHaveLength(3);
        // A card the filter refuses on top, then two lands.
        expect(library[0]!.types).not.toContain("Land");
        expect(library.slice(1).every((c) => c.types.includes("Land"))).toBe(
            true
        );
        // The decoy a whole-graveyard pick would reach.
        expect(graveyard).toHaveLength(1);
        expect(graveyard[0]!.types).toContain("Land");
        const answer = plan.scenario.choiceAnswers?.["$land"];
        expect(answer?.candidateIds).toEqual(library.slice(1).map((c) => c.id));
        expect(answer?.picks).toEqual([library[2]!.id]);
    });

    it("the mill, the pick and the move run through the real submit path", () => {
        const plan = runPlan(MILLED_PICK);
        const pickedId = plan.scenario.choiceAnswers!["$land"]!.picks[0]!;
        const priorId = caster(plan).graveyard[0]!.id;
        expect(
            failedAfterResolving(plan, MILLED_PICK, "milled-pick-run")
        ).toEqual([]);
        expect(caster(plan).hand.map((c) => c.id)).toEqual([pickedId]);
        expect(caster(plan).library).toEqual([]);
        expect(caster(plan).graveyard.map((c) => c.id)).toContain(priorId);
        expect(plan.assertions.map((a) => a.label)).toContainEqual(
            expect.stringMatching(/^mill 3 /)
        );
    });

    it("a pick over the whole graveyard offers the card already there, and the run fails", () => {
        const plan = runPlan(MILLED_PICK);
        const unscoped = [
            MILL,
            { ...PICK, candidates: undefined } as EffectOp,
            MOVE,
        ];
        expect(
            failedAfterResolving(plan, unscoped, "milled-pick-unscoped")
        ).not.toEqual([]);
    });

    it("a script that never mills fails the mill's assertion: the top cards stay in the library", () => {
        const plan = runPlan(MILLED_PICK);
        expect(
            failedAfterResolving(plan, [PICK, MOVE], "milled-pick-unmilled")
        ).toContainEqual(
            expect.stringMatching(/^mill 3 .*still in the library/)
        );
    });
});

describe('"If you put a Town card into your hand this way, you gain 2 life" (CR 608.2c)', () => {
    it("plans both branches off the canned pick: a Town land gains the life, another land does not", () => {
        const { plans, skipped } = planSmokeBranches([
            ...MILLED_PICK,
            TOWN_GATE,
        ]);
        expect(skipped).toEqual([]);
        expect(plans).toHaveLength(2);
        const runs = plans.map((plan) => {
            if (plan.kind !== "run")
                throw new Error(plan.skips.map((s) => s.reason).join("; "));
            return plan;
        });
        const gains = runs.map((plan) =>
            plan.assertions.some((a) => /life/i.test(a.label))
        );
        expect(gains.sort()).toEqual([false, true]);
        runs.forEach((plan, i) => {
            expect(
                failedAfterResolving(
                    plan,
                    [...MILLED_PICK, TOWN_GATE],
                    `milled-pick-town-${i}`
                )
            ).toEqual([]);
        });
    });
});

describe("milled picks the canned run cannot size keep their skips", () => {
    const opsSkipped = (effects: EffectOp[]) => {
        const plan = planSmokeTest(effects);
        expect(plan.kind).toBe("skip");
        return plan.kind === "skip"
            ? plan.skips.map((s) => [s.op?.op, s.code])
            : [];
    };

    it.each<[string, EffectOp[]]>([
        [
            "a mill too short to hold a card the filter refuses",
            [{ ...MILL, count: 2 } as EffectOp, PICK, MOVE],
        ],
        [
            "a filter clause the seeded card cannot carry",
            [
                MILL,
                {
                    ...PICK,
                    filter: { type: "Land", manaValueAtMost: 2 },
                } as EffectOp,
                MOVE,
            ],
        ],
        [
            "the opponent's mill",
            [{ ...MILL, player: "opponent" } as EffectOp, PICK, MOVE],
        ],
    ])(
        "with %s, the mill, the pick and the move keep their op-covered skips in order",
        (_name, effects) => {
            expect(opsSkipped(effects)).toEqual([
                ["mill", "op-own-tests"],
                ["choice", "op-own-tests"],
                ["moveZone", "op-own-tests"],
            ]);
        }
    );

    it("a Town gate over a pick the canned run cannot seed keeps the if's card-dependent skip", () => {
        const { plans } = planSmokeBranches([
            { ...MILL, count: 2 } as EffectOp,
            PICK,
            MOVE,
            TOWN_GATE,
        ]);
        expect(plans).toHaveLength(1);
        const plan = plans[0]!;
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(
            plan.skips.filter((s) => s.op?.op === "if").map((s) => s.code)
        ).toContain("runtime-amount");
    });

    it("a mill nothing picks from keeps its skip", () => {
        expect(opsSkipped([MILL])).toEqual([["mill", "op-own-tests"]]);
    });
});
