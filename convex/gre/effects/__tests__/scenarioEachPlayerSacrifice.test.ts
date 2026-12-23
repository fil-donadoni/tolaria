// Unit tests for the smoke generator's per-seat permanent pick: "each player
// sacrifices a nontoken creature of their choice" — a players `forEach` whose
// body is a `sacrifice-permanents` choice on `$each` and the `sacrifice` of
// its picks (CR 701.21a, CR 101.4). The generator seeds each seat's
// battlefield, answers each seat's pick through the real submit path, and
// asserts every seat's chosen permanent left and the rest stayed. The
// catalogue sweep is `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import { describe, it, expect } from "vitest";
import type { EffectOp } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import {
    CASTER_ID,
    FILLER_CARD_DEFINITION,
    OPPONENT_ID,
    planSmokeTest,
    type Plan,
} from "../scenarioGenerator";
import { makeInstance } from "../../../cards/__tests__/setup.helper";
import { resolveAnsweringChoices } from "../../../cards/__tests__/smokeChoices.helper";

registerTokenDefinition(FILLER_CARD_DEFINITION);

type RunPlan = Extract<Plan, { kind: "run" }>;

const LABEL = /^each player's sacrifice moves/;

/** "Each player sacrifices a nontoken creature of their choice." */
function eachPlayerSacrifices(
    body: { choice?: object; sacrifice?: object; tail?: EffectOp[] } = {},
    construct: object = { simultaneous: true }
): EffectOp[] {
    return [
        {
            op: "forEach",
            select: { set: "players" },
            ...construct,
            effects: [
                {
                    op: "choice",
                    kind: "sacrifice-permanents",
                    player: { ref: "$each" },
                    zone: "battlefield",
                    filter: { type: "Creature", isToken: false },
                    count: 1,
                    prompt: "Sacrifice a nontoken creature.",
                    bind: "$sacrifice1",
                    ...body.choice,
                },
                {
                    op: "sacrifice",
                    permanents: { ref: "$sacrifice1" },
                    ...body.sacrifice,
                },
                ...(body.tail ?? []),
            ],
        },
    ] as EffectOp[];
}

function pushSpell(plan: RunPlan, effects: EffectOp[], id: string): void {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { B: 1 },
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
}

function failedAssertions(plan: RunPlan): string[] {
    return plan.assertions
        .map((a) => ({ a, r: a.check(plan.scenario.state) }))
        .filter(({ r }) => !r.ok)
        .map(({ a, r }) => `${a.label}: ${r.detail ?? ""}`);
}

function runPlan(effects: EffectOp[]): RunPlan {
    const plan = planSmokeTest(effects);
    if (plan.kind !== "run") throw new Error(plan.reason);
    return plan;
}

describe('"each player sacrifices a nontoken creature of their choice" (CR 701.21a, CR 101.4)', () => {
    it("seeds both seats' battlefields and answers each seat's own pick", () => {
        const plan = runPlan(eachPlayerSacrifices());
        const answers = Object.values(plan.scenario.choiceAnswers ?? {});
        expect(answers.map((a) => a.playerId).sort()).toEqual(
            [CASTER_ID, OPPONENT_ID].sort()
        );
        for (const answer of answers) {
            const board = plan.scenario.state.players
                .find((p) => p.id === answer.playerId)!
                .battlefield.map((c) => c.id);
            expect(answer.picks).toHaveLength(1);
            expect(answer.candidateIds.length).toBeGreaterThan(1);
            expect(board).toEqual(
                expect.arrayContaining([...answer.candidateIds])
            );
        }
    });

    it.each<[string, EffectOp[]]>([
        ["simultaneous (CR 101.4)", eachPlayerSacrifices()],
        ["one seat after another", eachPlayerSacrifices({}, {})],
        [
            "an unfiltered pick",
            eachPlayerSacrifices({ choice: { filter: undefined } }),
        ],
    ])(
        "%s: every seat's chosen permanent is sacrificed and the rest stay, through the real submit path",
        (name, effects) => {
            const plan = runPlan(effects);
            expect(plan.assertions.map((a) => a.label)).toContainEqual(
                expect.stringMatching(LABEL)
            );
            expect(failedAssertions(plan)).not.toEqual([]);
            pushSpell(plan, effects, `gen-each-sac-${name.replace(/\W/g, "")}`);
            resolveAnsweringChoices(plan.scenario.state, plan.scenario);
            expect(plan.scenario.state.pendingChoices).toBeUndefined();
            expect(failedAssertions(plan)).toEqual([]);
        }
    );

    it("a seat whose pick goes unanswered fails the assertion", () => {
        const effects = eachPlayerSacrifices();
        const plan = runPlan(effects);
        const answers = { ...plan.scenario.choiceAnswers };
        const opponentKey = Object.keys(answers).find(
            (key) => answers[key]!.playerId === OPPONENT_ID
        )!;
        delete answers[opponentKey];
        pushSpell(plan, effects, "gen-each-sac-unanswered");
        resolveAnsweringChoices(plan.scenario.state, {
            ...plan.scenario,
            choiceAnswers: answers,
        });
        expect(failedAssertions(plan)).toContainEqual(
            expect.stringMatching(LABEL)
        );
    });

    it.each<[string, EffectOp[]]>([
        [
            "a pick the controller makes for every seat",
            eachPlayerSacrifices({ choice: { player: "controller" } }),
        ],
        [
            "a sacrifice of another binding",
            eachPlayerSacrifices({
                sacrifice: { permanents: { ref: "$other" } },
            }),
        ],
        [
            "a computed count",
            eachPlayerSacrifices({
                choice: { count: { count: "hand", player: { ref: "$each" } } },
            }),
        ],
        [
            "a third Op in the body",
            eachPlayerSacrifices({
                tail: [
                    {
                        op: "draw",
                        player: { ref: "$each" },
                        count: 1,
                    } as EffectOp,
                ],
            }),
        ],
    ])("%s keeps its skip", (_name, effects) => {
        expect(planSmokeTest(effects).kind).toBe("skip");
    });
});
