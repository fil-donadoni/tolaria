// Unit tests for the smoke generator's hand picks read by later Ops (issue
// #15136): "each player chooses a card in their hand, then reveals it; the
// owner of the creature card with the lowest mana value puts it onto the
// battlefield" (Stronghold Gambit). Each pick is a `choose-hand-card` the
// canned run answers; a `reveal`, a `picksMatchFilter`, a `sum` of mana value
// and a `moveZone` out of the hand then read it. The generator seeds each
// chooser's hand, plans one run per outcome, and asserts where every pick and
// every card left over ends. The catalogue sweep that runs these plans over
// real cards is `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import { describe, it, expect } from "vitest";
import type { EffectOp, EffectPredicate } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import { makeInstance } from "../../../cards/__tests__/setup.helper";
import { resolveAnsweringChoices } from "../../../cards/__tests__/smokeChoices.helper";
import {
    CASTER_ID,
    FILLER_CARD_DEFINITION,
    planSmokeBranches,
    type Plan,
} from "../scenarioGenerator";

registerTokenDefinition(FILLER_CARD_DEFINITION);

type RunPlan = Extract<Plan, { kind: "run" }>;
type Seat = "controller" | "opponent";

const BIND: Record<Seat, string> = { controller: "$mine", opponent: "$theirs" };

const pick = (player: Seat): EffectOp =>
    ({
        op: "choice",
        kind: "choose-hand-card",
        player,
        zone: "hand",
        count: 1,
        prompt: "Choose a card in your hand.",
        bind: BIND[player],
    }) as EffectOp;

const reveal = (player: Seat): EffectOp =>
    ({ op: "reveal", player, cards: { ref: BIND[player] } }) as EffectOp;

const enters = (player: Seat): EffectOp =>
    ({
        op: "moveZone",
        cards: { ref: BIND[player] },
        player,
        from: "hand",
        to: "battlefield",
    }) as EffectOp;

const isCreature = (player: Seat): EffectPredicate =>
    ({
        picksMatchFilter: { ref: BIND[player] },
        player,
        zone: "hand",
        filter: { type: "Creature" },
    }) as EffectPredicate;

const manaValue = (player: Seat) => ({
    sum: {
        of: { ref: BIND[player] },
        read: "manaValue",
        zone: "hand",
        player,
    },
});

const lower = (a: Seat, b: Seat): EffectPredicate =>
    ({ left: manaValue(a), op: "lt", right: manaValue(b) }) as EffectPredicate;

const when = (
    predicate: EffectPredicate,
    then: EffectOp[],
    otherwise?: EffectOp[]
): EffectOp =>
    ({
        op: "if",
        predicate,
        then,
        ...(otherwise === undefined ? {} : { else: otherwise }),
    }) as EffectOp;

/** Stronghold Gambit's script (issue #14412), as the card authors it. */
function gambit(
    tie: EffectOp[] = [enters("controller"), enters("opponent")]
): EffectOp[] {
    return [
        pick("controller"),
        pick("opponent"),
        reveal("controller"),
        reveal("opponent"),
        when(
            isCreature("controller"),
            [
                when(
                    isCreature("opponent"),
                    [
                        when(
                            lower("controller", "opponent"),
                            [enters("controller")],
                            [
                                when(
                                    lower("opponent", "controller"),
                                    [enters("opponent")],
                                    tie
                                ),
                            ]
                        ),
                    ],
                    [enters("controller")]
                ),
            ],
            [when(isCreature("opponent"), [enters("opponent")])]
        ),
    ];
}

function runPlans(effects: EffectOp[]): RunPlan[] {
    const { plans } = planSmokeBranches(effects);
    return plans.filter((plan): plan is RunPlan => plan.kind === "run");
}

/** Pushes `effects` as a sorcery cast by the caster and resolves it, the
 *  canned run answering both picks. */
function cast(plan: RunPlan, effects: EffectOp[], id: string): void {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { R: 1 },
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

describe("smoke generator — hand picks read by later Ops (CR 701.20a, CR 202.3, issue #15136)", () => {
    it("plans every outcome of Stronghold Gambit, and each holds when resolved", () => {
        const { plans, skipped } = planSmokeBranches(gambit());
        expect(plans.map((plan) => plan.kind)).not.toContain("skip");
        expect(skipped).toEqual([]);
        // Mine lower, theirs lower, a tie; a lone creature either side; none.
        expect(plans).toHaveLength(6);
        (plans as RunPlan[]).forEach((plan, i) => {
            cast(plan, gambit(), `smoke-hand-pick-gambit-${i}`);
            expect(failed(plan), plan.branch).toEqual([]);
        });
    });

    it("asserts where each pick ends: one run's picks both enter, another's both stay", () => {
        const labels = runPlans(gambit()).map((plan) =>
            plan.assertions.map((a) => a.label).join(" | ")
        );
        expect(labels).toContainEqual(
            expect.stringMatching(
                /moves .* onto p1's battlefield.*moves .* onto p2's battlefield/
            )
        );
        expect(labels).toContainEqual(expect.not.stringMatching(/battlefield/));
    });

    it("tells the outcomes apart: a tie that put only one card in reds its run", () => {
        // The ruling the card's text gives a tie (both enter) is the one the
        // run predicts; a script that drops a card on a tie must not pass it.
        const wrong = gambit([enters("controller")]);
        const plans = runPlans(gambit());
        const reds = plans.filter((plan, i) => {
            cast(plan, wrong, `smoke-hand-pick-wrong-${i}`);
            return failed(plan).length > 0;
        });
        expect(reds).toHaveLength(1);
    });

    it("reads each reveal: the pick that stays in hand is known to both seats", () => {
        const quiet = runPlans(gambit()).find((plan) =>
            plan.assertions.every((a) => !/battlefield/.test(a.label))
        )!;
        expect(quiet.assertions.map((a) => a.label)).toContainEqual(
            expect.stringMatching(/^reveal .* known to p1, p2$/)
        );
        // The same run without the reveals leaves both picks hidden.
        const hidden = gambit().filter((op) => op.op !== "reveal");
        cast(quiet, hidden, "smoke-hand-pick-hidden");
        expect(failed(quiet).join("\n")).toMatch(/reveal/);
    });

    it("keeps the skip for a read the canned run cannot model", () => {
        // A pick read after it left the hand: the `sum` reads a zone the card
        // is no longer in, so the shape is not this planner's.
        const late: EffectOp[] = [
            pick("controller"),
            enters("controller"),
            when(lower("controller", "controller"), [enters("controller")]),
        ];
        const { plans } = planSmokeBranches(late);
        expect(plans.every((plan) => plan.kind === "skip")).toBe(true);
        // A reveal of a pick by a player who did not make it.
        const crossed: EffectOp[] = [
            pick("controller"),
            {
                op: "reveal",
                player: "opponent",
                cards: { ref: "$mine" },
            } as EffectOp,
            enters("controller"),
        ];
        expect(
            planSmokeBranches(crossed).plans.every(
                (plan) => plan.kind === "skip"
            )
        ).toBe(true);
    });
});
