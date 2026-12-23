// Unit tests for the smoke generator's "you may exile it. If you do, <body>"
// shape (issue #6746): a `moveZone` of `$source` whose binding gates the rest
// of the script (CR 608.2c). The gate asks only whether the move happened, so
// it is no runtime binding of its own: where the canned run models the move
// (the card seeded in the graveyard it resolves from, CR 113.6b) the branch
// planner replaces the gate by its body and the real stack resolves the
// ORIGINAL script; where it does not (a dies trigger's card, CR 700.4), the
// move keeps its own skip. The catalogue sweep is
// `convex/cards/__tests__/effectScriptSmoke.test.ts`; the Oracle gate reads
// the skips `planSmokeTest` raises.

import { describe, it, expect } from "vitest";
import type { EffectOp } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import {
    abilityHost,
    CASTER_ID,
    FILLER_CARD_DEFINITION,
    planSmokeBranches,
    planSmokeTest,
    type Plan,
    type SmokeHost,
} from "../scenarioGenerator";
import { makeInstance } from "../../../cards/__tests__/setup.helper";
import { resolveAnsweringChoices } from "../../../cards/__tests__/smokeChoices.helper";

registerTokenDefinition(FILLER_CARD_DEFINITION);

type RunPlan = Extract<Plan, { kind: "run" }>;

const CREATURE = {
    types: ["Creature" as const],
    subtypes: ["Elemental"],
    power: 5,
    toughness: 4,
};

/** A compiled "When this creature dies" trigger's host: the source is gone
 *  from the battlefield, and the canned run does not seed its card. */
const DIES_HOST: SmokeHost = abilityHost(
    CREATURE,
    false,
    false,
    "CREATURE_DIED"
);

/** The source's card in its owner's graveyard as the ability resolves — one
 *  activated from there (CR 113.6b). */
const IN_GRAVEYARD: SmokeHost = abilityHost(
    CREATURE,
    false,
    true,
    undefined,
    undefined,
    "graveyard"
);

/** An Op reading what the `$source` move bound — a new object (CR 400.7). */
const TAP_MOVED = {
    op: "tapUntap",
    action: "tap",
    target: { ref: "$did2" },
} as EffectOp;

const DID_READ = 'Op "if" reads ref "$did2" — depends on a runtime binding';

/** Greenwarden of Murasa's / Cavalier of Thorns' compiled death trigger,
 *  with the gated body's destination and the gate's own fields varied. */
function exileGate(
    to: "hand" | "library-top",
    gate: Record<string, unknown> = {},
    move: Record<string, unknown> = {}
): EffectOp[] {
    return [
        {
            op: "mayPay",
            player: "controller",
            prompt: "Exile it?",
            bind: "$may1",
        },
        {
            op: "if",
            predicate: { binding: "$may1" },
            then: [
                {
                    op: "moveZone",
                    target: { ref: "$source" },
                    to: "exile",
                    bind: "$did2",
                    ...move,
                },
                {
                    op: "if",
                    predicate: {
                        boundMatchesFilter: { ref: "$did2" },
                        filter: {},
                    },
                    then: [{ op: "moveZone", target: { target: 0 }, to }],
                    ...gate,
                },
            ],
        },
    ] as EffectOp[];
}

function plansOf(effects: EffectOp[], host: SmokeHost = IN_GRAVEYARD): Plan[] {
    return planSmokeBranches(effects, host, "graveyard").plans;
}

/** Pushes `effects` as the seeded source's ability, under the id the
 *  generator seeded its card with — the id `$source` binds to (CR 113.7). */
function pushAbility(plan: RunPlan, effects: EffectOp[], id: string): void {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { G: 1 },
        types: ["Creature"],
        power: 1,
        toughness: 1,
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
}

function failedAssertions(plan: RunPlan): string[] {
    return plan.assertions
        .map((a) => ({ a, r: a.check(plan.scenario.state) }))
        .filter(({ r }) => !r.ok)
        .map(({ a, r }) => `${a.label}: ${r.detail ?? ""}`);
}

const caster = (plan: RunPlan) =>
    plan.scenario.state.players.find((p) => p.id === CASTER_ID)!;

describe('"you may exile it. If you do" — a gate over the source move (CR 608.2c)', () => {
    it("the gate's binding is no runtime read: only the move's own skip names a dies trigger's dependency", () => {
        const plan = planSmokeTest(exileGate("hand"), DIES_HOST);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        const reasons = plan.skips.map((s) => s.reason);
        expect(reasons).not.toContain(DID_READ);
        expect(
            plan.skips.some(
                (s) =>
                    s.op?.op === "moveZone" &&
                    "target" in s.op &&
                    JSON.stringify(s.op.target) === '{"ref":"$source"}' &&
                    s.code === "unmodelled-object-or-zone"
            )
        ).toBe(true);
    });

    it.each<[string, EffectOp[]]>([
        [
            "a gate asking more than whether the card moved",
            exileGate("hand", {
                predicate: {
                    boundMatchesFilter: { ref: "$did2" },
                    filter: { type: "Creature" },
                },
            }),
        ],
        [
            "a gate with an else",
            exileGate("hand", {
                else: [{ op: "draw", player: "controller", count: 1 }],
            }),
        ],
        [
            "a binding no source move made",
            exileGate("hand", {}, { target: { target: 1 } }),
        ],
    ])("%s keeps the runtime-binding read", (_label, script) => {
        const plan = planSmokeTest(script, DIES_HOST);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.reason)).toContain(DID_READ);
    });

    it.each<["hand" | "library-top", "hand" | "library"]>([
        ["hand", "hand"],
        ["library-top", "library"],
    ])(
        "a graveyard card exiles itself, then moves the target card to the %s",
        (to, zone) => {
            const script = exileGate(to);
            const plans = plansOf(script);
            expect(plans.map((p) => p.kind)).toEqual(["run"]);
            const plan = plans[0] as RunPlan;
            const sourceId = plan.scenario.sourcePermanentId!;
            expect(caster(plan).graveyard.map((c) => c.id)).toContain(sourceId);
            // Before resolution nothing has moved: the assertions bite.
            expect(failedAssertions(plan).length).toBeGreaterThan(1);
            pushAbility(plan, script, `gen-exile-gate-${to}`);
            resolveAnsweringChoices(plan.scenario.state, plan.scenario);
            expect(plan.scenario.state.pendingChoices ?? []).toEqual([]);
            expect(failedAssertions(plan)).toEqual([]);
            expect(caster(plan).exile.map((c) => c.id)).toContain(sourceId);
            const moved = plan.scenario.targets[0];
            expect(
                moved !== undefined &&
                    "id" in moved &&
                    plan.scenario.state.players.some((p) =>
                        p[zone].some((c) => c.id === moved.id)
                    )
            ).toBe(true);
        }
    );

    it("a card already gone from the graveyard fails the exile and the gated body", () => {
        const script = exileGate("hand");
        const plan = plansOf(script)[0] as RunPlan;
        const sourceId = plan.scenario.sourcePermanentId!;
        caster(plan).graveyard = caster(plan).graveyard.filter(
            (c) => c.id !== sourceId
        );
        pushAbility(plan, script, "gen-exile-gate-gone");
        resolveAnsweringChoices(plan.scenario.state, plan.scenario);
        expect(failedAssertions(plan)).toHaveLength(2);
    });

    it.each<[string, (script: EffectOp[]) => EffectOp[]]>([
        [
            "beside the gate",
            (script) => {
                const branch = script[1] as Extract<EffectOp, { op: "if" }>;
                return [
                    script[0]!,
                    { ...branch, then: [...branch.then, TAP_MOVED] },
                ] as EffectOp[];
            },
        ],
        [
            "after the branch holding the move",
            (script) => [...script, TAP_MOVED],
        ],
    ])(
        "another Op reading the move's binding %s keeps the move's own skip (CR 400.7)",
        (_label, widen) => {
            const plans = plansOf(widen(exileGate("hand")));
            expect(plans.map((p) => p.kind)).not.toContain("run");
            const skips = plans.flatMap((p) =>
                p.kind === "skip" ? p.skips : []
            );
            expect(
                skips.some(
                    (s) =>
                        s.op?.op === "moveZone" &&
                        "target" in s.op &&
                        JSON.stringify(s.op.target) === '{"ref":"$source"}'
                )
            ).toBe(true);
        }
    );

    it.each<[string, EffectOp[], SmokeHost]>([
        [
            "the gate asks more than whether the card moved",
            exileGate("hand", {
                predicate: {
                    boundMatchesFilter: { ref: "$did2" },
                    filter: { type: "Creature" },
                },
            }),
            IN_GRAVEYARD,
        ],
        [
            "the gate has an else",
            exileGate("hand", {
                else: [{ op: "draw", player: "controller", count: 1 }],
            }),
            IN_GRAVEYARD,
        ],
        ["a dies trigger's card is not seeded", exileGate("hand"), DIES_HOST],
        [
            "a battlefield source goes to exile (that is the exile Op)",
            exileGate("hand"),
            abilityHost(CREATURE, true, false),
        ],
    ])("%s — the branch planner runs nothing", (_label, script, host) => {
        expect(plansOf(script, host).map((p) => p.kind)).not.toContain("run");
    });
});
