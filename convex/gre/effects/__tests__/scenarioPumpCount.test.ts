// A `pump` sized by a runtime amount (issue #5715): "Whenever this creature
// attacks, it gets +1/+1 until end of turn for each other attacking Kithkin"
// (CR 613.4c) is planned against a seeded battlefield-wide count set — the
// bank on the active player's seat, attacking (CR 508.1k), beside one decoy in
// the other combat role — and its assertion reads the source's effective P/T.
// The catalogue sweep that runs every such card lives in
// `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import { describe, it, expect } from "vitest";
import type { EffectCountSpec, EffectOp } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import {
    abilityHost,
    CASTER_ID,
    FILLER_CARD_DEFINITION,
    planSmokeTest,
    SOURCE_PERMANENT_ID,
    type Plan,
} from "../scenarioGenerator";
import { makeInstance } from "../../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../state";
import { getEffectivePT } from "../../layers";

registerTokenDefinition(FILLER_CARD_DEFINITION);

const HOST = abilityHost(
    { types: ["Creature"], subtypes: ["Kithkin"], power: 1, toughness: 1 },
    true
);

/** "each other attacking Kithkin" — every battlefield (CR 403.1). */
const OTHER_ATTACKING_KITHKIN: EffectCountSpec = {
    zone: "battlefield",
    acrossAllPlayers: true,
    filter: {
        type: "Creature",
        subtype: "Kithkin",
        isAttacking: true,
        excludeSource: true,
    },
};

const pumpPerKithkin = (
    power: Extract<EffectOp, { op: "pump" }>["power"],
    toughness: Extract<EffectOp, { op: "pump" }>["toughness"]
): EffectOp[] => [
    {
        op: "pump",
        target: { ref: "$source" },
        power,
        toughness,
        duration: { phase: "end-of-turn" },
    },
];

/** Resolves `effects` as an ability of the seeded source, the stack item under
 *  the source's id (CR 113.7), as the catalogue sweep pushes it. */
function resolveOnSource(
    plan: Extract<Plan, { kind: "run" }>,
    effects: EffectOp[],
    hostId: string
): void {
    registerTokenDefinition({
        id: hostId,
        name: hostId,
        rarity: "common",
        manaCost: { W: 1 },
        types: ["Creature"],
        power: 1,
        toughness: 1,
        activatedAbilities: [
            {
                id: `${hostId}-ab`,
                oracleText: "smoke",
                cost: {},
                useStack: true,
                effects,
            },
        ],
    });
    plan.scenario.state.stack.push({
        ...makeInstance(hostId, {
            id: SOURCE_PERMANENT_ID,
            controllerId: CASTER_ID,
            ownerId: CASTER_ID,
            zone: "stack",
        }),
        castById: CASTER_ID,
        abilityId: `${hostId}-ab`,
        targets: plan.scenario.targets,
    });
    resolveTopOfStack(plan.scenario.state);
}

function failedAssertions(plan: Extract<Plan, { kind: "run" }>): string[] {
    return plan.assertions
        .map((a) => ({ a, r: a.check(plan.scenario.state) }))
        .filter(({ r }) => !r.ok)
        .map(({ a, r }) => `${a.label}: ${r.detail ?? ""}`);
}

function sourcePT(plan: Extract<Plan, { kind: "run" }>): {
    power: number;
    toughness: number;
} {
    const state = plan.scenario.state;
    const source = state.players
        .flatMap((p) => p.battlefield)
        .find((c) => c.id === SOURCE_PERMANENT_ID)!;
    return getEffectivePT(state, source);
}

describe("pump by a battlefield-wide attacking count (CR 613.4c, CR 508.1k)", () => {
    it.each<[string, EffectOp[], number, number]>([
        [
            "+1/+1 for each",
            pumpPerKithkin(
                { count: OTHER_ATTACKING_KITHKIN },
                { count: OTHER_ATTACKING_KITHKIN }
            ),
            3,
            3,
        ],
        [
            "+3/+0 for each",
            pumpPerKithkin(
                { count: { ...OTHER_ATTACKING_KITHKIN, times: 3 } },
                0
            ),
            9,
            0,
        ],
        [
            "-1/-0 for each",
            pumpPerKithkin({ negate: { count: OTHER_ATTACKING_KITHKIN } }, 0),
            -3,
            0,
        ],
    ])(
        "%s other attacking Kithkin runs and reads the predicted delta",
        (name, effects, dp, dt) => {
            const plan = planSmokeTest(effects, HOST);
            expect(plan.kind).toBe("run");
            if (plan.kind !== "run") return;
            const before = sourcePT(plan);
            // Unresolved, the assertion fails — a green below is the Op's
            // outcome sized by the count, never a vacuous check.
            expect(failedAssertions(plan)).not.toEqual([]);
            resolveOnSource(plan, effects, `gen-5715-${name.length}-${dp}`);
            expect(failedAssertions(plan)).toEqual([]);
            expect(sourcePT(plan)).toEqual({
                power: before.power + dp,
                toughness: before.toughness + dt,
            });
        }
    );

    it("seeds the bank attacking on the active player's seat, beside one non-attacking decoy", () => {
        const plan = planSmokeTest(
            pumpPerKithkin({ count: OTHER_ATTACKING_KITHKIN }, 0),
            HOST
        );
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        const caster = plan.scenario.state.players.find(
            (p) => p.id === CASTER_ID
        )!;
        const kithkin = caster.battlefield.filter(
            (c) =>
                c.id !== SOURCE_PERMANENT_ID &&
                (c.subtypes ?? []).includes("Kithkin")
        );
        expect(kithkin.filter((c) => c.isAttacking === true)).toHaveLength(3);
        expect(kithkin.filter((c) => c.isAttacking !== true)).toHaveLength(1);
    });

    it("skips a battlefield-wide count that would also see a seeded target", () => {
        // "deals damage to any target equal to the number of creatures on the
        // battlefield": the announced target is a seeded creature too.
        const plan = planSmokeTest([
            {
                op: "dealDamage",
                to: { target: 0 },
                amount: {
                    count: {
                        zone: "battlefield",
                        acrossAllPlayers: true,
                        filter: { type: "Creature" },
                    },
                },
            },
        ]);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.reason)).toContain(
            "a battlefield-wide count set would also see a permanent the script seeds for another Op — the predicted count would be a guess"
        );
    });

    it("skips a battlefield-wide count beside a sibling count's bank", () => {
        // "you gain 1 life for each creature on the battlefield, then 1 for
        // each creature an opponent controls": the opponent's bank is a
        // creature the battlefield-wide set counts too.
        const creatures = (scope: object): EffectOp => ({
            op: "gainLife",
            player: "controller",
            amount: {
                count: {
                    zone: "battlefield",
                    ...scope,
                    filter: { type: "Creature" },
                } as EffectCountSpec,
            },
        });
        const plan = planSmokeTest([
            creatures({ acrossAllPlayers: true }),
            creatures({ controller: "opponent" }),
        ]);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.reason)).toContain(
            "a battlefield-wide count set would also see a permanent the script seeds for another Op — the predicted count would be a guess"
        );
    });

    it("still skips a count across every player's graveyard", () => {
        const plan = planSmokeTest(
            pumpPerKithkin(
                {
                    count: {
                        zone: "graveyard",
                        acrossAllPlayers: true,
                        filter: { type: "Creature" },
                    },
                },
                0
            ),
            HOST
        );
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.reason)).toContain(
            "count set spans all players' zones — not faithfully sizable in a canned scenario"
        );
    });

    it("skips a count of distinct card types — the bank sizes a plain cardinality (CR 205.2a)", () => {
        const plan = planSmokeTest(
            pumpPerKithkin(
                {
                    count: {
                        zone: "graveyard",
                        controller: "controller",
                        countTypes: true,
                    },
                },
                0
            ),
            HOST
        );
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.reason)).toContain(
            "count set reads countTypes — the filler banks a plain card count"
        );
    });
});
