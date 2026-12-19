// Unit tests for the smoke generator's exile-until-leaves pair (CR 610.3,
// ADR 0028): the enters trigger that exiles each matching permanent into a
// bundle keyed to its source (`forEach` + `exileWithAttachments` on `$each`),
// and the paired leaves trigger that returns the bundle
// (`returnExiledForSource`). Each half is planned, resolved through the real
// stack, and asserted; the forms the canned run cannot read keep their skip.
// The catalogue sweep that runs these plans over real cards is
// `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import { describe, it, expect } from "vitest";
import type { CardDefinition, EffectOp } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import {
    abilityHost,
    CASTER_ID,
    FILLER_CARD_DEFINITION,
    OPPONENT_ID,
    planSmokeTest,
    SOURCE_PERMANENT_ID,
    type Plan,
    type SmokeHost,
} from "../scenarioGenerator";
import { makeInstance } from "../../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../state";

registerTokenDefinition(FILLER_CARD_DEFINITION);

type RunPlan = Extract<Plan, { kind: "run" }>;

/** "Exile each nonland permanent with mana value 2 or less until this
 *  enchantment leaves the battlefield." */
const EXILE_EACH: EffectOp[] = [
    {
        op: "forEach",
        select: {
            set: "permanents",
            zone: "battlefield",
            filter: { excludeType: "Land", manaValueAtMost: 2 },
        },
        effects: [{ op: "exileWithAttachments", target: { ref: "$each" } }],
    },
];

const RETURN: EffectOp[] = [{ op: "returnExiledForSource" }];

/** A {1}{W}{W} enchantment carrying the pair, the way the catalogue declares
 *  it: one descriptor exiles on entering, one returns on leaving. */
function lockdown(exileOp: EffectOp[]): Partial<CardDefinition> & {
    types: CardDefinition["types"];
} {
    return {
        types: ["Enchantment"],
        manaCost: { generic: 1, W: 2 },
        triggerDescriptors: [
            {
                id: "lockdown-exile",
                oracleText: "exile",
                head: { kind: "entered", scope: "self" },
                effects: exileOp,
            },
            {
                id: "lockdown-return",
                oracleText: "return",
                head: { kind: "left", scope: "self" },
                effects: RETURN,
            },
        ],
    };
}

/** The enters trigger's host: its source is on the battlefield. */
const ENTERS = (definition: Parameters<typeof abilityHost>[0]): SmokeHost =>
    abilityHost(definition, true, false, "PERMANENT_ENTERED");

/** The leaves trigger's host: its source's own departure fired it
 *  (CR 603.10a), so it is gone when the ability resolves. */
const LEAVES = (definition: Parameters<typeof abilityHost>[0]): SmokeHost =>
    abilityHost(definition, true, false, "PERMANENT_LEFT", "graveyard");

function runPlan(effects: EffectOp[], host: SmokeHost): RunPlan {
    const plan = planSmokeTest(effects, host);
    if (plan.kind !== "run") throw new Error(plan.reason);
    return plan;
}

/** Pushes `effects` as an ability of the seeded source, under the id the
 *  generator gave it — the id `$source` binds to (CR 113.7) — and resolves. */
function resolveAbility(plan: RunPlan, effects: EffectOp[], id: string): void {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { W: 1 },
        types: ["Enchantment"],
        activatedAbilities: [
            {
                id: `${id}-ab`,
                oracleText: "smoke",
                cost: {},
                useStack: true,
                effects,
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
    });
    resolveTopOfStack(plan.scenario.state);
}

function failedAssertions(plan: RunPlan): string[] {
    return plan.assertions
        .map((a) => ({ a, r: a.check(plan.scenario.state) }))
        .filter(({ r }) => !r.ok)
        .map(({ a, r }) => `${a.label}: ${r.detail ?? ""}`);
}

describe("exile each matching permanent until the source leaves (CR 610.3, CR 701.13a)", () => {
    it("plans the sweep, exiles every member into a bundle keyed to the source, and spares the rest", () => {
        const plan = runPlan(EXILE_EACH, ENTERS(lockdown(EXILE_EACH)));
        expect(plan.scenario.sourcePermanentId).toBe(SOURCE_PERMANENT_ID);
        expect(plan.assertions.map((a) => a.label)).toEqual([
            expect.stringMatching(/^forEach exileUntilLeaves hits \d+ member/),
        ]);
        // Before resolution nothing is exiled: the assertion is not vacuous.
        expect(failedAssertions(plan)).not.toEqual([]);
        resolveAbility(plan, EXILE_EACH, "gen-test-lockdown-exile");
        expect(failedAssertions(plan)).toEqual([]);
        const state = plan.scenario.state;
        // The source (mana value 3) is no member: it stays, holding the bundles.
        expect(
            state.players[0].battlefield.some(
                (c) => c.id === SOURCE_PERMANENT_ID
            )
        ).toBe(true);
        const held = state.exileHeld ?? [];
        expect(held.length).toBeGreaterThan(0);
        expect(held.every((b) => b.sourceId === SOURCE_PERMANENT_ID)).toBe(
            true
        );
    });

    it("keeps the skip when the seeded source itself would be a member", () => {
        // A {W} source matches "mana value 2 or less": it would exile itself
        // midway, and every later member would stay (CR 610.3b).
        const cheap = { ...lockdown(EXILE_EACH), manaCost: { W: 1 } };
        expect(planSmokeTest(EXILE_EACH, ENTERS(cheap)).kind).toBe("skip");
    });

    it("keeps the skip where no source permanent holds the bundle", () => {
        const host = abilityHost(
            lockdown(EXILE_EACH),
            false,
            false,
            "PERMANENT_ENTERED"
        );
        expect(planSmokeTest(EXILE_EACH, host).kind).toBe("skip");
    });
});

describe("return each permanent exiled with the source when it leaves (CR 610.3c)", () => {
    it("arms the bundle the card's own exile arms, then returns it under its owner's control", () => {
        const plan = runPlan(RETURN, LEAVES(lockdown(EXILE_EACH)));
        expect(plan.scenario.sourcePermanentId).toBe(SOURCE_PERMANENT_ID);
        const state = plan.scenario.state;
        // The bundle is armed before resolution: its member is in exile.
        expect(
            (state.exileHeld ?? []).some(
                (b) => b.sourceId === SOURCE_PERMANENT_ID
            )
        ).toBe(true);
        expect(failedAssertions(plan)).not.toEqual([]);
        resolveAbility(plan, RETURN, "gen-test-lockdown-return");
        expect(failedAssertions(plan)).toEqual([]);
        // CR 610.3c — back on its OWNER's battlefield, under its owner's
        // control, though another player controlled it when it was exiled.
        const back = state.players
            .find((p) => p.id === OPPONENT_ID)!
            .battlefield.filter((c) => c.controllerId === OPPONENT_ID);
        expect(back.length).toBeGreaterThan(0);
        // Another source's bundle stays where it is.
        expect((state.exileHeld ?? []).length).toBe(1);
    });

    it("keeps the card-paired skip when the card arms no bundle", () => {
        // The return beside a plain exile: nothing the card does ever arms
        // the bundle the return reads.
        const plain = lockdown([
            {
                op: "forEach",
                select: {
                    set: "permanents",
                    zone: "battlefield",
                    filter: { excludeType: "Land", manaValueAtMost: 2 },
                },
                effects: [{ op: "exile", target: { ref: "$each" } }],
            },
        ]);
        const plan = planSmokeTest(RETURN, LEAVES(plain));
        expect(plan.kind).toBe("skip");
        if (plan.kind === "skip")
            expect(plan.skips.map((s) => s.code)).toEqual([
                "card-paired-mechanism",
            ]);
    });
});
