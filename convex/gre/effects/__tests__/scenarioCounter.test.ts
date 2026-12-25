// The canned smoke scenario's spell on the stack (issue #11298): a `counter`
// script is planned against a spell the generator seeds beneath it, one the
// host's own requirement admits, and its assertion reads the countered spell
// in the zone the Op names (CR 701.6a). The catalogue sweep that runs every
// counterspell lives in `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import { describe, it, expect } from "vitest";
import type {
    CounterDestination,
    EffectOp,
    TargetRequirement,
} from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import { wardAbility } from "../../../cards/abilities/ward";
import {
    CASTER_ID,
    FILLER_CARD_DEFINITION,
    GRANTED_ABILITY_HOST,
    OPPONENT_ID,
    announcedSlotZone,
    announcedSpellRequirement,
    announcedTargetTypes,
    planSmokeBranches,
    planSmokeTest,
    SMOKE_SKIP_CLASS,
    SOURCE_PERMANENT_ID,
    SPELL_HOST,
    type Plan,
} from "../scenarioGenerator";
import { makeInstance } from "../../../cards/__tests__/setup.helper";
import { resolveAnsweringChoices } from "../../../cards/__tests__/smokeChoices.helper";

registerTokenDefinition(FILLER_CARD_DEFINITION);

const TARGET_SPELL: TargetRequirement = { type: "spell", count: 1 };

const counter = (destination?: CounterDestination): EffectOp[] => [
    {
        op: "counter",
        target: { target: 0 },
        ...(destination === undefined ? {} : { destination }),
    } as EffectOp,
];

/** Resolves a spell-site plan as a counterspell announcing `requirement` —
 *  the requirement the resolution re-checks its spell target against
 *  (CR 608.2b), as the catalogue sweep does. */
function resolveCounterspell(
    plan: Extract<Plan, { kind: "run" }>,
    effects: EffectOp[],
    id: string,
    requirement: TargetRequirement
): void {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { U: 2 },
        types: ["Instant"],
        effects,
        targetRequirement: requirement,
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

function runPlan(plan: Plan): Extract<Plan, { kind: "run" }> {
    expect(plan.kind, plan.kind === "skip" ? plan.reason : "").toBe("run");
    return plan as Extract<Plan, { kind: "run" }>;
}

function failed(plan: Extract<Plan, { kind: "run" }>): string[] {
    return plan.assertions
        .map((a) => ({ a, r: a.check(plan.scenario.state) }))
        .filter(({ r }) => !r.ok)
        .map(({ a, r }) => `${a.label} — ${r.detail ?? ""}`);
}

describe("counter — a spell seeded on the stack (CR 701.6a, issue #11298)", () => {
    const cases: {
        destination?: CounterDestination;
        zone: "graveyard" | "hand" | "library" | "exile";
    }[] = [
        { zone: "graveyard" },
        { destination: "hand", zone: "hand" },
        { destination: "library-top", zone: "library" },
        { destination: "exile", zone: "exile" },
    ];

    for (const { destination, zone } of cases) {
        it(`counters the seeded spell into its owner's ${destination ?? "graveyard"}`, () => {
            const effects = counter(destination);
            const plan = runPlan(
                planSmokeTest(
                    effects,
                    SPELL_HOST,
                    undefined,
                    undefined,
                    TARGET_SPELL
                )
            );
            expect(plan.scenario.targetKind).toBe("spell");
            const spellId = plan.scenario.targetSpellIds?.[0];
            expect(plan.scenario.targets).toEqual([
                { type: "spell", id: spellId },
            ]);
            const seeded = plan.scenario.state.stack.find(
                (item) => item.id === spellId
            );
            expect(seeded?.controllerId).toBe(OPPONENT_ID);
            // Still on the stack: the assertion is red before resolution.
            expect(failed(plan)).toHaveLength(plan.assertions.length);

            resolveCounterspell(
                plan,
                effects,
                `smoke-counter-${destination ?? "default"}`,
                TARGET_SPELL
            );

            const opponent = plan.scenario.state.players.find(
                (p) => p.id === OPPONENT_ID
            )!;
            expect(
                plan.scenario.state.stack.some((item) => item.id === spellId)
            ).toBe(false);
            const index = opponent[zone].findIndex((c) => c.id === spellId);
            expect(index).toBeGreaterThanOrEqual(0);
            if (destination === "library-top") expect(index).toBe(0);
            expect(failed(plan)).toEqual([]);
        });
    }

    it("seeds a spell every filter of the requirement admits, re-checked on resolution", () => {
        const requirement: TargetRequirement = {
            type: "spell",
            count: 1,
            colorFilter: "B",
            spellTypeFilter: "Creature",
            mvFilter: { equals: 3 },
            spellCreaturePtFilter: { maxPowerOrToughness: 1 },
        };
        const effects = counter();
        const plan = runPlan(
            planSmokeTest(
                effects,
                SPELL_HOST,
                undefined,
                undefined,
                requirement
            )
        );
        const spellId = plan.scenario.targetSpellIds?.[0];
        const seeded = plan.scenario.state.stack.find(
            (item) => item.id === spellId
        )!;
        expect(seeded.types).toEqual(["Creature"]);
        resolveCounterspell(
            plan,
            effects,
            "smoke-counter-filtered",
            requirement
        );
        expect(failed(plan)).toEqual([]);
    });

    it('seeds the caster\'s own spell for "target spell you control"', () => {
        const requirement: TargetRequirement = {
            type: "spell",
            count: 1,
            controller: "you",
        };
        const effects = counter();
        const plan = runPlan(
            planSmokeTest(
                effects,
                SPELL_HOST,
                undefined,
                undefined,
                requirement
            )
        );
        const spellId = plan.scenario.targetSpellIds?.[0];
        resolveCounterspell(plan, effects, "smoke-counter-yours", requirement);
        const caster = plan.scenario.state.players.find(
            (p) => p.id === CASTER_ID
        )!;
        expect(caster.graveyard.some((c) => c.id === spellId)).toBe(true);
        expect(failed(plan)).toEqual([]);
    });

    it("a ward-shaped requirement seeds a spell targeting the ability's source (CR 702.21a)", () => {
        const ward = wardAbility({ cost: { life: 1 }, costLabel: "" });
        const plan = runPlan(
            planSmokeTest(
                counter(),
                GRANTED_ABILITY_HOST,
                undefined,
                undefined,
                ward.targetRequirement
            )
        );
        expect(plan.scenario.sourcePermanentId).toBe(SOURCE_PERMANENT_ID);
        const caster = plan.scenario.state.players.find(
            (p) => p.id === CASTER_ID
        )!;
        expect(
            caster.battlefield.some((c) => c.id === SOURCE_PERMANENT_ID)
        ).toBe(true);
        const spell = plan.scenario.state.stack.find(
            (item) => item.id === plan.scenario.targetSpellIds?.[0]
        )!;
        expect(spell.targets).toEqual([
            { type: "permanent", id: SOURCE_PERMANENT_ID },
        ]);
    });

    it("a ward trigger keeps only its op-covered skips: the counter behind `mayPay` + `if` is modelled", () => {
        const ward = wardAbility({ cost: { life: 1 }, costLabel: "" });
        const plan = planSmokeTest(
            ward.effects!,
            GRANTED_ABILITY_HOST,
            undefined,
            undefined,
            ward.targetRequirement
        );
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(
            plan.skips.filter(
                (skip) => SMOKE_SKIP_CLASS[skip.code] !== "op-covered"
            )
        ).toEqual([]);
        // Without the requirement the same counter is card-dependent.
        const blind = planSmokeTest(ward.effects!, GRANTED_ABILITY_HOST);
        expect(
            blind.kind === "skip" &&
                blind.skips.some(
                    (skip) => skip.code === "unmodelled-object-or-zone"
                )
        ).toBe(true);
    });

    it("stays a skip when the caller names no spell requirement (fail-closed)", () => {
        const plan = planSmokeTest(counter());
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips[0]!.code).toBe("unmodelled-object-or-zone");
    });

    it("stays a skip naming the key when the requirement narrows the spell by one the seed cannot meet", () => {
        const unmet: [TargetRequirement, RegExp][] = [
            [
                {
                    type: "spell",
                    count: 1,
                    spellWouldDestroyLandYouControl: true,
                },
                /"spellWouldDestroyLandYouControl"/,
            ],
            [
                { type: "spell", count: 1, spellStackKind: "ability" },
                /seeds a spell, never an ability/,
            ],
            [
                { type: "spell", count: 1, mvFilter: { equals: "X" } },
                /runtime value/,
            ],
        ];
        for (const [requirement, reason] of unmet) {
            const plan = planSmokeTest(
                counter(),
                SPELL_HOST,
                undefined,
                undefined,
                requirement
            );
            expect(plan.kind).toBe("skip");
            if (plan.kind !== "skip") continue;
            expect(plan.skips[0]!.code).toBe("unmodelled-object-or-zone");
            expect(plan.skips[0]!.reason).toMatch(reason);
        }
    });
});

describe("a counter before an `if` on a battlefield count (CR 701.6a, CR 608.2c)", () => {
    it("plans and holds both outcomes: the countered spell moves no permanent", () => {
        const effects: EffectOp[] = [
            ...counter(),
            {
                op: "if",
                predicate: {
                    left: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                            filter: { type: ["Creature"] },
                        },
                    },
                    op: "ge",
                    right: 1,
                },
                then: [{ op: "draw", player: "controller", count: 1 }],
            },
        ];
        const { plans } = planSmokeBranches(
            effects,
            SPELL_HOST,
            announcedSlotZone(TARGET_SPELL, undefined),
            announcedTargetTypes(TARGET_SPELL, undefined),
            announcedSpellRequirement(TARGET_SPELL, undefined)
        );
        expect(plans.map((plan) => plan.kind)).toEqual(["run", "run"]);
        plans.forEach((plan, i) => {
            const run = runPlan(plan);
            resolveCounterspell(
                run,
                effects,
                `gen-counter-then-count-${i}`,
                TARGET_SPELL
            );
            expect(failed(run)).toEqual([]);
        });
    });
});
