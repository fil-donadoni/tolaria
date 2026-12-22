// Unit tests for the smoke generator's seeded mill (CR 701.17a): a script
// whose one Op mills a player — "Target player mills X cards", "Each player
// mills X cards" — runs against a seeded library instead of raising the `mill`
// row's op-covered skip, so a chosen-cost X count is sized by the announced X
// (CR 107.3a) rather than withholding the card. The catalogue sweep that runs
// these plans over real cards is `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import { describe, it, expect } from "vitest";
import type { EffectOp } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import {
    abilityHost,
    CASTER_ID,
    FILLER_CARD_DEFINITION,
    OPPONENT_ID,
    planSmokeTest,
    SMOKE_SKIP_CLASS,
    type Plan,
    type SmokeHost,
} from "../scenarioGenerator";
import { makeInstance } from "../../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../state";

registerTokenDefinition(FILLER_CARD_DEFINITION);

type RunPlan = Extract<Plan, { kind: "run" }>;

/** "{X}, {T}: Target player mills X cards." */
const TARGET_MILLS_X: EffectOp[] = [
    { op: "mill", player: { target: 0 }, count: { X: true } },
];

/** "Each player mills X cards." */
const EACH_MILLS_X: EffectOp[] = [
    {
        op: "forEach",
        select: { set: "players" },
        effects: [{ op: "mill", player: { ref: "$each" }, count: { X: true } }],
    },
];

const ARTIFACT_HOST: SmokeHost = abilityHost(
    { types: ["Artifact"] },
    true,
    true
);

function runPlan(effects: EffectOp[], host?: SmokeHost): RunPlan {
    const plan = planSmokeTest(effects, host);
    if (plan.kind !== "run")
        throw new Error(plan.skips.map((s) => s.reason).join("; "));
    return plan;
}

/** Resolves `effects` as a sorcery (`withX`: the stack item carries the
 *  scenario's announced X, as a cast one does) and returns the assertions
 *  that failed. */
function failedAsSpell(
    plan: RunPlan,
    effects: EffectOp[],
    id: string,
    withX: boolean
): string[] {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { U: 1 },
        types: ["Sorcery"],
        effects,
        ...(plan.scenario.targetKind === "player"
            ? { targetRequirement: { type: "player", count: 1 } }
            : {}),
    });
    plan.scenario.state.stack.push({
        ...makeInstance(id, {
            controllerId: CASTER_ID,
            ownerId: CASTER_ID,
            zone: "hand",
        }),
        castById: CASTER_ID,
        targets: plan.scenario.targets,
        ...(withX ? { chosenX: plan.scenario.chosenX } : {}),
    });
    resolveTopOfStack(plan.scenario.state);
    return failed(plan);
}

/** Resolves `effects` as the seeded source's activated ability. */
function failedAsAbility(
    plan: RunPlan,
    effects: EffectOp[],
    id: string
): string[] {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { C: 3 },
        types: ["Artifact"],
        activatedAbilities: [
            {
                id: `${id}-ab`,
                oracleText: "smoke",
                cost: { tap: true },
                useStack: true,
                effects,
                targetRequirement: { type: "player", count: 1 },
            },
        ],
    });
    plan.scenario.state.stack.push({
        ...makeInstance(id, {
            id: plan.scenario.sourcePermanentId!,
            controllerId: CASTER_ID,
            ownerId: CASTER_ID,
            zone: "stack",
        }),
        castById: CASTER_ID,
        abilityId: `${id}-ab`,
        targets: plan.scenario.targets,
        chosenX: plan.scenario.chosenX,
    });
    resolveTopOfStack(plan.scenario.state);
    return failed(plan);
}

function failed(plan: RunPlan): string[] {
    return plan.assertions
        .map((a) => ({ a, r: a.check(plan.scenario.state) }))
        .filter(({ r }) => !r.ok)
        .map(({ a, r }) => `${a.label}: ${r.detail ?? ""}`);
}

const seat = (plan: RunPlan, id: string) =>
    plan.scenario.state.players.find((p) => p.id === id)!;

/** The seeded library cards in a seat's graveyard — the resolved sorcery
 *  lands there too. */
const milled = (plan: RunPlan, id: string) =>
    seat(plan, id).graveyard.filter((c) => c.id.startsWith("gen-lib"));

describe("a script that only mills runs against a seeded library (CR 701.17a)", () => {
    it("a targeted player's X mill is sized by the announced X", () => {
        const plan = runPlan(TARGET_MILLS_X);
        expect(plan.scenario.chosenX).toBe(4);
        expect(seat(plan, OPPONENT_ID).library.length).toBeGreaterThan(4);
        expect(plan.assertions.map((a) => a.label)).toEqual([
            expect.stringContaining("mill 4"),
        ]);
    });

    it("the announced X mills the top cards into the graveyard", () => {
        const plan = runPlan(TARGET_MILLS_X);
        const top = seat(plan, OPPONENT_ID)
            .library.slice(0, 4)
            .map((c) => c.id);
        expect(
            failedAsSpell(plan, TARGET_MILLS_X, "mill-x-spell", true)
        ).toEqual([]);
        expect(seat(plan, OPPONENT_ID).graveyard.map((c) => c.id)).toEqual(
            expect.arrayContaining(top)
        );
    });

    it("a stack item without the announcement fails the assertion", () => {
        const plan = runPlan(TARGET_MILLS_X);
        expect(
            failedAsSpell(plan, TARGET_MILLS_X, "mill-x-unannounced", false)
        ).toHaveLength(1);
    });

    it("an activated ability's X mill runs on its seeded source", () => {
        const plan = runPlan(TARGET_MILLS_X, ARTIFACT_HOST);
        expect(plan.scenario.chosenX).toBe(4);
        expect(failedAsAbility(plan, TARGET_MILLS_X, "mill-x-ability")).toEqual(
            []
        );
    });

    it("a literal count mills the controller's own library", () => {
        const effects: EffectOp[] = [
            { op: "mill", player: "controller", count: 3 },
        ];
        const plan = runPlan(effects);
        expect(failedAsSpell(plan, effects, "mill-3-self", false)).toEqual([]);
        expect(milled(plan, CASTER_ID)).toHaveLength(3);
    });

    it("each player mills the announced X off their own library", () => {
        const plan = runPlan(EACH_MILLS_X);
        expect(plan.assertions.map((a) => a.label)).toEqual([
            expect.stringContaining("mills 4"),
        ]);
        expect(failedAsSpell(plan, EACH_MILLS_X, "mill-x-each", true)).toEqual(
            []
        );
        for (const id of [CASTER_ID, OPPONENT_ID])
            expect(milled(plan, id)).toHaveLength(4);
    });

    it("an each-player mill without the announcement fails the assertion", () => {
        const plan = runPlan(EACH_MILLS_X);
        expect(
            failedAsSpell(plan, EACH_MILLS_X, "mill-x-each-unannounced", false)
        ).toHaveLength(1);
    });
});

describe("a mill the seeded library cannot size keeps its skip", () => {
    const classes = (effects: EffectOp[], host?: SmokeHost) => {
        const plan = planSmokeTest(effects, host);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return [];
        return plan.skips.map((s) => SMOKE_SKIP_CLASS[s.code]);
    };

    it("a triggered ability announces no X: card-dependent", () => {
        expect(
            classes(TARGET_MILLS_X, abilityHost({ types: ["Artifact"] }, true))
        ).toContain("card-dependent");
    });

    it("a mill beside another Op stays the row's op-covered skip; its X stays card-dependent", () => {
        const effects: EffectOp[] = [
            ...TARGET_MILLS_X,
            { op: "draw", player: "controller", count: 1 },
        ];
        expect(classes(effects)).toEqual(["op-covered", "card-dependent"]);
    });

    it("a literal count past the seeded library stays op-covered", () => {
        expect(
            classes([{ op: "mill", player: "controller", count: 20 }])
        ).toEqual(["op-covered"]);
    });
});
