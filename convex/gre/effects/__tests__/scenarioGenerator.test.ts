// Unit tests for the canned-scenario auto-test generator (issue #804). Covers
// the three moving parts the acceptance criteria call out: scenario
// construction, per-Op assertion derivation, and unsatisfiable-requirement
// reporting (an explicit skip with a reason, never a silent pass). The
// end-to-end sweep that RUNS the generated plans over the real catalogue lives
// in `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import { describe, it, expect } from "vitest";
import type {
    EffectCardFilter,
    EffectOp,
    EffectValue,
    GameEventType,
} from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import {
    abilityHost,
    activatedAbilitySourceOnBattlefield,
    announcedSlotController,
    announcedSlotZone,
    announcedTargetTypes,
    ASSERTED_OP_KINDS,
    compiledTriggerSourceOnBattlefield,
    CASTER_ID,
    EVENT_SUBJECT_PERMANENT_ID,
    FILLER_CARD_DEFINITION,
    GRANTED_ABILITY_HOST,
    OPPONENT_ID,
    opCoverageGaps,
    planSmokeBranches,
    planSmokePartial,
    planSmokeTest,
    SMOKE_SKIP_CLASS,
    SMOKE_SKIP_CODES,
    smokeSkipGuard,
    SKIPPED_OP_KINDS,
    SOURCE_PERMANENT_ID,
    SPELL_HOST,
    triggeredAbilitySourceDeparture,
    triggeredAbilitySourceOnBattlefield,
    type Plan,
} from "../scenarioGenerator";
import { MODULAR_TRIGGER } from "../../../cards/abilities/modular";
import { leftTrigger } from "../../../cards/abilities/triggers/leftTrigger";
import { EFFECT_OP_REGISTRY } from "../../../cards/mechanicsRegistry";
import { makeInstance } from "../../../cards/__tests__/setup.helper";
import { getEffectiveColors } from "../../../cards/effectiveColors";
import { resolveTopOfStack } from "../../state";
import { applyPendingChoiceSubmit } from "../../pendingChoiceSubmit";
import { resolveAnsweringChoices } from "../../../cards/__tests__/smokeChoices.helper";
import OP_DISPOSITION_SNAPSHOT from "./scenarioOpDisposition.json";
import { UnsupportedEffectShapeError } from "../unsupportedShape";

// The generator references FILLER_CARD_ID by id; register the ONE canonical
// definition (the catalogue sweep in `effectScriptSmoke.test.ts` registers the
// same object — `registerTokenDefinition` is idempotent for identical
// registrations, but NOT safe for two divergent literals racing on
// module-load order under the node project's `isolate: false`; see the
// docstring on `FILLER_CARD_DEFINITION`, issue #926).
registerTokenDefinition(FILLER_CARD_DEFINITION);

describe("scenario construction (issue #804)", () => {
    it("builds a two-seat state with a stocked library for a controller draw", () => {
        const plan = planSmokeTest([
            { op: "draw", player: "controller", count: 2 },
        ]);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        const caster = plan.scenario.state.players.find(
            (p) => p.id === CASTER_ID
        )!;
        expect(caster.library.length).toBeGreaterThanOrEqual(2);
        expect(plan.scenario.targetKind).toBe("none");
        expect(plan.scenario.targets).toEqual([]);
    });

    it("spawns an opponent-controlled permanent for a permanent target slot", () => {
        const plan = planSmokeTest([{ op: "destroy", target: { target: 0 } }]);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(plan.scenario.targetKind).toBe("permanent");
        const permId = plan.scenario.targetPermanentIds[0];
        expect(permId).toBeTruthy();
        const opp = plan.scenario.state.players.find(
            (p) => p.id === OPPONENT_ID
        )!;
        expect(opp.battlefield.map((c) => c.id)).toContain(permId);
        expect(plan.scenario.targets[0]).toEqual({
            type: "permanent",
            id: permId,
        });
    });

    it("plans a script mixing a player slot and a permanent slot (CR 115.4 any target)", () => {
        const plan = planSmokeTest([
            { op: "draw", player: { target: 0 }, count: 1 },
            { op: "dealDamage", amount: 1, to: { target: 1 } },
        ]);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(plan.scenario.targetKind).toBe("permanent");
        expect(plan.scenario.targets[0]).toEqual({
            type: "player",
            id: OPPONENT_ID,
        });
        expect(plan.scenario.targets[1]?.type).toBe("permanent");
    });

    it("records a two-colour payment for a converge amount (CR 207.2c, CR 105.1)", () => {
        const plan = planSmokeTest([
            {
                op: "gainLife",
                player: "controller",
                amount: { colorsSpentToCast: true },
            },
        ]);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(plan.scenario.notedManaSpent).toEqual({ W: 1, U: 1, C: 2 });
    });

    it("announces the opponent as the player target for a targeted-player Op", () => {
        const plan = planSmokeTest([
            { op: "loseLife", player: { target: 0 }, amount: 2 },
        ]);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(plan.scenario.targetKind).toBe("player");
        expect(plan.scenario.targets[0]).toEqual({
            type: "player",
            id: OPPONENT_ID,
        });
    });

    it("populates a count set so the count is a fixed, non-zero size", () => {
        const plan = planSmokeTest([
            {
                op: "draw",
                player: "controller",
                count: {
                    count: {
                        zone: "battlefield",
                        controller: "controller",
                        filter: { type: "Creature" },
                    },
                },
            },
        ]);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        const caster = plan.scenario.state.players.find(
            (p) => p.id === CASTER_ID
        )!;
        // Count set seeded 3 creatures on the caster's battlefield.
        expect(caster.battlefield.length).toBe(3);
    });
});

describe("assertion derivation per Op kind (issue #804)", () => {
    it("derives a life-delta assertion for dealDamage to a player", () => {
        const plan = planSmokeTest([
            { op: "dealDamage", amount: 3, to: { player: "opponent" } },
        ]);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(plan.assertions).toHaveLength(1);
        expect(plan.assertions[0].label).toContain("dealDamage 3");
        // The assertion passes on a state with the expected delta applied…
        const post = structuredClone(plan.scenario.state);
        post.players.find((p) => p.id === OPPONENT_ID)!.life -= 3;
        expect(plan.assertions[0].check(post).ok).toBe(true);
        // …and fails on an unchanged state.
        expect(plan.assertions[0].check(plan.scenario.state).ok).toBe(false);
    });

    it("seeds floating mana and derives an empty-pool assertion for drainManaPool (CR 106.4)", () => {
        const plan = planSmokeTest([
            { op: "drainManaPool", player: "opponent" },
        ]);
        if (plan.kind !== "run") throw new Error("expected run");
        const seeded = plan.scenario.state.players.find(
            (p) => p.id === OPPONENT_ID
        )!;
        expect(Object.values(seeded.manaPool).some((n) => n > 0)).toBe(true);
        // Unchanged (still floating) → fails; emptied → passes.
        expect(plan.assertions[0].check(plan.scenario.state).ok).toBe(false);
        const post = structuredClone(plan.scenario.state);
        post.players.find((p) => p.id === OPPONENT_ID)!.manaPool = {};
        expect(plan.assertions[0].check(post).ok).toBe(true);
    });

    it("derives a hand-size assertion for draw", () => {
        const plan = planSmokeTest([
            { op: "draw", player: "controller", count: 2 },
        ]);
        if (plan.kind !== "run") throw new Error("expected run");
        const post = structuredClone(plan.scenario.state);
        const caster = post.players.find((p) => p.id === CASTER_ID)!;
        caster.hand.push(caster.library.pop()!, caster.library.pop()!);
        expect(plan.assertions[0].check(post).ok).toBe(true);
    });

    it("derives a zone-change assertion for destroy (battlefield → graveyard)", () => {
        const plan = planSmokeTest([{ op: "destroy", target: { target: 0 } }]);
        if (plan.kind !== "run") throw new Error("expected run");
        const permId = plan.scenario.targetPermanentIds[0];
        const post = structuredClone(plan.scenario.state);
        const opp = post.players.find((p) => p.id === OPPONENT_ID)!;
        const idx = opp.battlefield.findIndex((c) => c.id === permId);
        const [moved] = opp.battlefield.splice(idx, 1);
        opp.graveyard.push(moved);
        expect(plan.assertions[0].check(post).ok).toBe(true);
        // Still on the battlefield → assertion fails.
        expect(plan.assertions[0].check(plan.scenario.state).ok).toBe(false);
    });

    it("derives a zone-change assertion for exile (battlefield → exile)", () => {
        const plan = planSmokeTest([{ op: "exile", target: { target: 0 } }]);
        if (plan.kind !== "run") throw new Error("expected run");
        const permId = plan.scenario.targetPermanentIds[0];
        const post = structuredClone(plan.scenario.state);
        const opp = post.players.find((p) => p.id === OPPONENT_ID)!;
        const idx = opp.battlefield.findIndex((c) => c.id === permId);
        const [moved] = opp.battlefield.splice(idx, 1);
        opp.exile.push(moved);
        expect(plan.assertions[0].check(post).ok).toBe(true);
    });

    it("derives one assertion per Op for a flat composite (draw + loseLife)", () => {
        const plan = planSmokeTest([
            { op: "draw", player: { target: 0 }, count: 2 },
            { op: "loseLife", player: { target: 0 }, amount: 2 },
        ]);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(plan.assertions).toHaveLength(2);
    });

    it("predicts a count-driven amount from the seeded set size", () => {
        const plan = planSmokeTest([
            {
                op: "dealDamage",
                to: { player: "opponent" },
                amount: {
                    count: {
                        zone: "graveyard",
                        controller: "opponent",
                    },
                },
            },
        ]);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        // Seeded 3 cards in the opponent's graveyard → 3 damage predicted.
        expect(plan.assertions[0].label).toContain("dealDamage 3");
    });
});

describe("unsatisfiable-requirement reporting (issue #804)", () => {
    it("skips an empty script with a reason", () => {
        const plan = planSmokeTest([]);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.reason).toMatch(/empty/);
    });

    it("skips a script whose amount is a numeric ref (unpredictable outcome)", () => {
        const plan = planSmokeTest([
            { op: "exile", target: { target: 0 }, bind: "$c" },
            {
                op: "gainLife",
                player: { ref: "$c.controller" },
                amount: { ref: "$c.power" },
            },
        ] as EffectOp[]);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.reason).toMatch(/ref/);
    });

    it("skips a script that mixes a player and a permanent target slot", () => {
        const plan = planSmokeTest([
            { op: "dealDamage", amount: 1, to: { target: 0 } },
            { op: "draw", player: { target: 0 }, count: 1 },
        ]);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.reason).toMatch(/both|mix/i);
    });

    it("skips a script with a `choice` Op — a canned scenario cannot submit picks (issue #805)", () => {
        // A `choice` Op suspends resolution for a live player decision; a
        // canned scenario answers only the picks it seeds the chooser's own
        // zone for, so a pick from another player's zone is an explicit skip
        // with a reason (never a silent pass or a crash). Execution coverage
        // for those choice cards comes from their own suspension/resume tests.
        const plan = planSmokeTest([
            {
                op: "choice",
                kind: "choose-graveyard-card",
                player: "controller",
                zone: "graveyard",
                zoneOwnerId: "opponent",
                count: 1,
                prompt: "return a card",
                bind: "$picked",
            },
            {
                op: "moveZone",
                cards: { ref: "$picked" },
                player: "controller",
                from: "graveyard",
                to: "hand",
            },
        ] as EffectOp[]);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.reason).toMatch(/choice|player input/i);
    });
});

describe("Op vocabulary coverage guard (issue #804)", () => {
    it("every registered Effect Op has a scenario assertor or a skip row (no silent gap)", () => {
        expect(opCoverageGaps()).toEqual([]);
    });

    it("ASSERTED_OP_KINDS and SKIPPED_OP_KINDS partition the registry (issue #4450)", () => {
        expect(
            ASSERTED_OP_KINDS.filter((op) => SKIPPED_OP_KINDS.includes(op))
        ).toEqual([]);
        expect([...ASSERTED_OP_KINDS, ...SKIPPED_OP_KINDS].sort()).toEqual(
            EFFECT_OP_REGISTRY.map((r) => r.op).sort()
        );
    });
});

type SmokeSkipRow = { code: string; reason: string };

/**
 * Issue #4450 — what the generator does with each Op ON ITS OWN: `"runs"` when
 * its analyser reads the Op's arguments (so the outcome is card-dependent and
 * the catalogue sweep decides), or the one `{ code, reason }` skip it raises
 * without reading anything past the Op name. The probe is a stub holding only
 * `op`, wrapped so any other field read is seen: an analyser that reads a field
 * is a real analyser, whatever it then does with `undefined`. So `"runs"`
 * means "card-dependent": whether a given card's script then runs or skips is
 * the catalogue sweep's verdict (`effectScriptSmoke.test.ts`), not this one's.
 */
function scenarioOpDisposition(
    name: string
): "runs" | SmokeSkipRow | SmokeSkipRow[] {
    let readAField = false;
    const stub = new Proxy({ op: name } as object, {
        get(target, key, receiver) {
            if (key !== "op" && typeof key === "string") readAField = true;
            return Reflect.get(target, key, receiver);
        },
    }) as EffectOp;
    let plan: Plan;
    try {
        plan = planSmokeTest([stub]);
    } catch (error) {
        // Only an analyser that read a field may throw on the bare stub.
        if (!readAField) throw error;
        return "runs";
    }
    if (readAField || plan.kind === "run") return "runs";
    const rows = plan.skips.map(({ code, reason }) => ({ code, reason }));
    return rows.length === 1 ? rows[0]! : rows;
}

describe("Op run/skip snapshot (issue #4450)", () => {
    it("every Op of the union runs, or skips with the committed (code, reason)", () => {
        const actual = Object.fromEntries(
            EFFECT_OP_REGISTRY.map((r) => r.op)
                .sort()
                .map((name) => [name, scenarioOpDisposition(name)])
        );
        // A change here is a reviewed change: an Op that used to run and now
        // skips (or the reverse, or a reworded reason) edits this file.
        expect(actual).toEqual(OP_DISPOSITION_SNAPSHOT);
    });
});

describe("smoke skip classes (ADR 0105 § 7.1, issue #3823)", () => {
    it("every skip code has exactly one class, and every class key is a code", () => {
        expect(Object.keys(SMOKE_SKIP_CLASS).sort()).toEqual(
            [...SMOKE_SKIP_CODES].sort()
        );
        for (const code of SMOKE_SKIP_CODES)
            expect(["op-covered", "card-dependent"]).toContain(
                SMOKE_SKIP_CLASS[code]
            );
    });

    it("a skipped script reports its NESTED skips, not only the container's", () => {
        const plan = planSmokeTest([
            {
                op: "mayPay",
                player: "controller",
                cost: { U: 1 },
                prompt: "Return it?",
                bind: "$may1",
            },
            {
                op: "if",
                predicate: { binding: "$may1" },
                then: [
                    { op: "moveZone", target: { ref: "$source" }, to: "hand" },
                ],
            },
        ] as EffectOp[]);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(
            plan.skips.map((s) => [s.op?.op, SMOKE_SKIP_CLASS[s.code]])
        ).toEqual([
            ["mayPay", "op-covered"],
            ["if", "op-covered"],
            ["moveZone", "card-dependent"],
        ]);
    });

    it("a comparison predicate's `op` is not walked as a nested Op", () => {
        const plan = planSmokeTest([
            {
                op: "if",
                predicate: { left: 1, op: "gt", right: 0 },
                then: [{ op: "draw", player: "controller", count: 1 }],
            },
        ] as EffectOp[]);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.op?.op)).toEqual(["if"]);
    });

    it("a chosen-source shield reading a pick-source choice's picks is op-covered only; a source bound by any other Op stays card-dependent (CR 609.7a)", () => {
        const shield = (ref: string): EffectOp =>
            ({
                op: "preventDamage",
                mode: "next-from-source",
                source: { ref },
                to: { player: "controller" },
                duration: { phase: "end-of-turn" },
            }) as EffectOp;
        const classes = (effects: EffectOp[]) => {
            const plan = planSmokeTest(effects);
            expect(plan.kind).toBe("skip");
            if (plan.kind !== "skip") return [];
            return plan.skips.map((s) => [s.op?.op, SMOKE_SKIP_CLASS[s.code]]);
        };
        expect(
            classes([
                {
                    op: "choice",
                    kind: "pick-source",
                    player: "controller",
                    zone: "battlefield-or-stack",
                    count: 1,
                    prompt: "Choose a source.",
                    bind: "$chosen",
                },
                shield("$chosen"),
            ] as EffectOp[])
        ).toEqual([
            ["choice", "op-covered"],
            ["preventDamage", "op-covered"],
        ]);
        expect(
            classes([
                {
                    op: "selectAtRandom",
                    zone: "library",
                    top: 1,
                    count: 1,
                    bind: "$random",
                },
                shield("$random"),
            ] as EffectOp[])
        ).toContainEqual(["preventDamage", "card-dependent"]);
    });

    it("a script that runs reports no skips at all", () => {
        const plan = planSmokeTest([
            { op: "draw", player: "controller", count: 1 },
        ] as EffectOp[]);
        expect(plan.kind).toBe("run");
    });
});

/** Resolves `effects` as an ACTIVATED ability of the seeded source — the same
 *  shape the catalogue sweep (`effectScriptSmoke.test.ts`) pushes: a synthetic
 *  host card carries the ability, and the stack item goes under the seeded
 *  source's id, which is what `$source` binds to (CR 113.7). */
function resolveOnSeededSource(
    plan: Extract<Plan, { kind: "run" }>,
    effects: EffectOp[],
    hostId: string,
    /** Snapshot the scenario's announced {X} onto the stack item, as the
     *  catalogue sweep does for an activated ability (CR 107.3a). */
    withX = false
): void {
    registerTokenDefinition({
        id: hostId,
        name: hostId,
        rarity: "common",
        manaCost: { R: 1 },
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
                ...(plan.scenario.targetKind === "permanent"
                    ? { targetRequirement: { type: "any", count: 1 } }
                    : {}),
            },
        ],
    });
    plan.scenario.state.stack.push({
        ...makeInstance(hostId, {
            id: plan.scenario.sourcePermanentId!,
            controllerId: CASTER_ID,
            ownerId: CASTER_ID,
            zone: "stack",
        }),
        castById: CASTER_ID,
        abilityId: `${hostId}-ab`,
        targets: plan.scenario.targets,
        ...(withX ? { chosenX: plan.scenario.chosenX } : {}),
    });
    resolveTopOfStack(plan.scenario.state);
}

function failedAssertions(plan: Extract<Plan, { kind: "run" }>): string[] {
    return plan.assertions
        .map((a) => ({ a, r: a.check(plan.scenario.state) }))
        .filter(({ r }) => !r.ok)
        .map(({ a, r }) => `${a.label}: ${r.detail ?? ""}`);
}

/** The ability host every pre-#3879 `"ability"` call site meant: an ordinary
 *  creature permanent, still on the battlefield when its ability resolves. */
const CREATURE_HOST = abilityHost(
    { types: ["Creature"], subtypes: ["Bear"], power: 2, toughness: 2 },
    true
);

describe("$source subjects — the seeded ability source (issue #3831, CR 113.7)", () => {
    const pumpSelf: EffectOp[] = [
        {
            op: "pump",
            target: { ref: "$source" },
            power: 2,
            toughness: 1,
            duration: { phase: "end-of-turn" },
        },
    ];

    it("seeds the source on the caster's battlefield, untapped and able to act", () => {
        const plan = planSmokeTest(pumpSelf, CREATURE_HOST);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(plan.scenario.sourcePermanentId).toBe(SOURCE_PERMANENT_ID);
        const source = plan.scenario.state.players
            .find((p) => p.id === CASTER_ID)!
            .battlefield.find((c) => c.id === SOURCE_PERMANENT_ID);
        expect(source).toMatchObject({
            controllerId: CASTER_ID,
            isTapped: false,
            isSummoningSick: false,
        });
    });

    it.each<[string, EffectOp[]]>([
        ["pump", pumpSelf],
        [
            "counters",
            [
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: { ref: "$source" },
                    count: 2,
                },
            ],
        ],
        ["regenerate", [{ op: "regenerate", target: { ref: "$source" } }]],
        [
            "grantAbility",
            [
                {
                    op: "grantAbility",
                    target: { ref: "$source" },
                    ability: "flying",
                    duration: { phase: "end-of-turn" },
                },
            ],
        ],
        [
            "tapUntap tap",
            [{ op: "tapUntap", action: "tap", target: { ref: "$source" } }],
        ],
        [
            "tapUntap untap",
            [{ op: "tapUntap", action: "untap", target: { ref: "$source" } }],
        ],
        [
            "markAssignsNoCombatDamage",
            // Its assertor reads a GAME-scoped list (`sourcePreventionShields`)
            // rather than a field on the instance — the one subject-routed Op
            // whose evidence is not an instance read.
            [
                {
                    op: "markAssignsNoCombatDamage",
                    target: { ref: "$source" },
                },
            ],
        ],
        [
            "skipNextUntap",
            [{ op: "skipNextUntap", target: { ref: "$source" } }],
        ],
    ])(
        "a $source %s executes through resolution and its declared outcome holds",
        (name, effects) => {
            const plan = planSmokeTest(effects, CREATURE_HOST);
            expect(plan.kind).toBe("run");
            if (plan.kind !== "run") return;
            expect(plan.assertions.length).toBeGreaterThan(0);
            // The assertions read the seeded source — unresolved, they fail,
            // so a green below is the Op's outcome, not a vacuous check.
            expect(failedAssertions(plan)).not.toEqual([]);
            resolveOnSeededSource(
                plan,
                effects,
                `gen-3831-${name.replace(" ", "-")}`
            );
            expect(failedAssertions(plan)).toEqual([]);
        }
    );

    // CR 707.2 — "{X}, {T}: This land becomes a copy of target nontoken
    // artifact you control with mana value X." (The Mycosynth Gardens): the
    // source is seeded as the host's own kind, the slot as the filler, so the
    // copy is observable in both directions.
    const LAND_HOST = abilityHost(
        { types: ["Land"], subtypes: ["Sphere"] },
        true,
        true
    );
    it.each<[string, EffectOp]>([
        [
            "source-becomes-target",
            {
                op: "becomeCopy",
                target: { ref: "$source" },
                source: { target: 0 },
            },
        ],
        [
            "target-becomes-source",
            {
                op: "becomeCopy",
                target: { target: 0 },
                source: { ref: "$source" },
            },
        ],
    ])(
        "a becomeCopy between $source and an announced slot (%s) executes through resolution and its declared outcome holds",
        (name, op) => {
            const plan = planSmokeTest([op], LAND_HOST);
            if (plan.kind !== "run") throw new Error(plan.reason);
            expect(plan.assertions.length).toBe(1);
            expect(failedAssertions(plan)).not.toEqual([]);
            resolveOnSeededSource(plan, [op], `gen-7509-${name}`);
            expect(failedAssertions(plan)).toEqual([]);
        }
    );

    it.each<[string, EffectOp, ReturnType<typeof abilityHost>, string[]]>([
        [
            "two announced slots (the same filler on both sides)",
            { op: "becomeCopy", target: { target: 0 }, source: { target: 1 } },
            LAND_HOST,
            ["op-own-tests"],
        ],
        [
            "a timed copy (CR 611.2a)",
            {
                op: "becomeCopy",
                target: { ref: "$source" },
                source: { target: 0 },
                duration: { phase: "end-of-turn" },
            },
            LAND_HOST,
            ["op-own-tests", "source-or-each-subject"],
        ],
        [
            "an except clause (CR 707.9)",
            {
                op: "becomeCopy",
                target: { ref: "$source" },
                source: { target: 0 },
                except: { additionalTypes: ["Artifact"] },
            },
            LAND_HOST,
            ["op-own-tests", "source-or-each-subject"],
        ],
        [
            "a spell-site $source",
            {
                op: "becomeCopy",
                target: { ref: "$source" },
                source: { target: 0 },
            },
            SPELL_HOST,
            ["op-own-tests", "source-or-each-subject"],
        ],
    ])("a becomeCopy with %s keeps the Op's skip", (_name, op, host, codes) => {
        const plan = planSmokeTest([op], host);
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.skips.map((s) => s.code)).toEqual(codes);
    });

    // CR 205.1b / 613.4b — "{1}: This land becomes a 1/1 Blinkmoth artifact
    // creature with flying until end of turn. It's still a land." The source
    // is seeded as the host's own land, so the animation is proven against
    // the kind of permanent the card really animates.
    const animateSelf = {
        op: "animate",
        target: { ref: "$source" },
        power: 2,
        toughness: 1,
        subtype: "Warrior",
        additionalTypes: ["Artifact"],
        colors: ["R"],
        grantedAbilities: ["first strike"],
        duration: { phase: "end-of-turn" },
    } as const satisfies EffectOp;
    const MANLAND_HOST = abilityHost({ types: ["Land"] }, true);

    it("an animate on a land $source executes through resolution and its declared outcome holds", () => {
        const plan = planSmokeTest([animateSelf], MANLAND_HOST);
        if (plan.kind !== "run") throw new Error(plan.reason);
        expect(plan.assertions.length).toBe(1);
        const source = plan.scenario.state.players
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === SOURCE_PERMANENT_ID);
        expect(source?.types).toEqual(["Land"]);
        expect(failedAssertions(plan)).not.toEqual([]);
        resolveOnSeededSource(plan, [animateSelf], "gen-5336-animate");
        expect(failedAssertions(plan)).toEqual([]);
    });

    it.each<[string, EffectOp, ReturnType<typeof abilityHost>, string[]]>([
        [
            "an announced slot",
            { ...animateSelf, target: { target: 0 } },
            MANLAND_HOST,
            ["op-own-tests"],
        ],
        [
            "a spell-site $source",
            animateSelf,
            SPELL_HOST,
            ["op-own-tests", "source-or-each-subject"],
        ],
        [
            "no declared base P/T (CR 301.7b)",
            { ...animateSelf, power: undefined, toughness: undefined },
            MANLAND_HOST,
            ["runtime-amount"],
        ],
        [
            "a granted quoted static",
            { ...animateSelf, grantedStaticId: "host-template" },
            MANLAND_HOST,
            ["unmodelled-object-or-zone"],
        ],
    ])("an animate with %s keeps a skip", (_name, op, host, codes) => {
        const plan = planSmokeTest([op], host);
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.skips.map((s) => s.code)).toEqual(codes);
    });

    it("runs an animate with a 0-toughness base (CR 704.5f) instead of skipping it", () => {
        const plan = planSmokeTest(
            [{ ...animateSelf, power: 0, toughness: 0 }],
            MANLAND_HOST
        );
        expect(plan.kind).toBe("run");
    });

    // CR 613.1f — "{2}: This creature loses flying until end of turn." The
    // source is seeded carrying the keyword its host prints, so the removal
    // is proven against a permanent that really has it.
    const loseFlyingSelf = {
        op: "loseAbility",
        target: { ref: "$source" },
        ability: "flying",
        duration: { phase: "end-of-turn" },
    } as const satisfies EffectOp;
    const FLYER_HOST = abilityHost(
        {
            types: ["Creature"],
            subtypes: ["Snake"],
            power: 2,
            toughness: 3,
            staticAbilities: ["flying"],
        },
        true
    );

    it("a loseAbility on a $source that has the keyword executes through resolution and its declared outcome holds", () => {
        const plan = planSmokeTest([loseFlyingSelf], FLYER_HOST);
        if (plan.kind !== "run") throw new Error(plan.reason);
        expect(plan.assertions.length).toBe(1);
        const source = plan.scenario.state.players
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === SOURCE_PERMANENT_ID);
        expect(source?.staticAbilities).toEqual(["flying"]);
        expect(failedAssertions(plan)).not.toEqual([]);
        resolveOnSeededSource(plan, [loseFlyingSelf], "gen-9637-lose");
        expect(failedAssertions(plan)).toEqual([]);
    });

    it.each<[string, EffectOp, ReturnType<typeof abilityHost>, string[]]>([
        [
            "an announced slot",
            { ...loseFlyingSelf, target: { target: 0 } },
            FLYER_HOST,
            ["op-own-tests"],
        ],
        [
            "a spell-site $source",
            loseFlyingSelf,
            SPELL_HOST,
            ["op-own-tests", "source-or-each-subject"],
        ],
        [
            "a host without the keyword",
            loseFlyingSelf,
            CREATURE_HOST,
            ["op-own-tests", "source-or-each-subject"],
        ],
    ])("a loseAbility with %s keeps its skip", (_name, op, host, codes) => {
        const plan = planSmokeTest([op], host);
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.skips.map((s) => s.code)).toEqual(codes);
    });

    it("seeds no keyword on a $source no loseAbility names", () => {
        const plan = planSmokeTest(
            [{ op: "tapUntap", action: "untap", target: { ref: "$source" } }],
            FLYER_HOST
        );
        if (plan.kind !== "run") throw new Error(plan.reason);
        const source = plan.scenario.state.players
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === SOURCE_PERMANENT_ID);
        expect(source?.staticAbilities).toEqual([]);
    });

    it("seeds the source TAPPED when the script untaps it, so the untap is observable", () => {
        const plan = planSmokeTest(
            [{ op: "tapUntap", action: "untap", target: { ref: "$source" } }],
            CREATURE_HOST
        );
        if (plan.kind !== "run") throw new Error(plan.reason);
        const source = plan.scenario.state.players
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === SOURCE_PERMANENT_ID);
        expect(source?.isTapped).toBe(true);
    });

    it("a spell-site $source is not seeded — the default site fails closed", () => {
        for (const plan of [
            planSmokeTest(pumpSelf),
            planSmokeTest(pumpSelf, SPELL_HOST),
        ]) {
            expect(plan.kind).toBe("skip");
            if (plan.kind !== "skip") continue;
            expect(plan.skips.map((s) => s.code)).toEqual([
                "source-or-each-subject",
            ]);
        }
    });

    it("a $each subject stays a card-dependent skip at an ability site", () => {
        const plan = planSmokeTest(
            [{ ...pumpSelf[0], target: { ref: "$each" } } as EffectOp],
            CREATURE_HOST
        );
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.code)).toEqual([
            "source-or-each-subject",
        ]);
    });

    it("a script that both taps and untaps its source is skipped, not mis-asserted", () => {
        const plan = planSmokeTest(
            [
                { op: "tapUntap", action: "tap", target: { ref: "$source" } },
                { op: "tapUntap", action: "untap", target: { ref: "$source" } },
            ],
            CREATURE_HOST
        );
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.code)).toEqual([
            "source-or-each-subject",
        ]);
    });

    it("an op-covered Op still does not hide a $source subject it cannot run", () => {
        // `preventDamage` registers a dormant shield (op-covered) — nothing is
        // executed against the seeded source, so its `$source` subject stays
        // card-dependent (ADR 0105 § 7.1) even at an ability site.
        const plan = planSmokeTest(
            [
                {
                    op: "preventDamage",
                    mode: "next-n",
                    to: { ref: "$source" },
                    amount: 1,
                    duration: { phase: "end-of-turn" },
                },
            ],
            CREATURE_HOST
        );
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(
            plan.skips.map((s) => [s.code, SMOKE_SKIP_CLASS[s.code]])
        ).toContainEqual(["source-or-each-subject", "card-dependent"]);
    });

    it("a choice's literal { min, max } count range is op-covered, not a runtime amount", () => {
        const choice = (count: unknown): EffectOp[] => [
            {
                op: "choice",
                kind: "search-library",
                player: "controller",
                zone: "library",
                filter: { type: "Land" },
                count,
                prompt: "Search for up to two land cards",
            } as EffectOp,
        ];
        const literal = planSmokeTest(choice({ min: 0, max: 2 }));
        expect(literal.kind).toBe("skip");
        if (literal.kind !== "skip") return;
        expect(
            literal.skips.map((s) => SMOKE_SKIP_CLASS[s.code])
        ).not.toContain("card-dependent");

        // A computed ceiling is still card-dependent, under its own reason.
        const computed = planSmokeTest(choice({ min: 0, max: { X: true } }));
        expect(computed.kind).toBe("skip");
        if (computed.kind !== "skip") return;
        expect(computed.skips.map((s) => SMOKE_SKIP_CLASS[s.code])).toContain(
            "card-dependent"
        );
    });

    it("a delayedTrigger's $source capture is bookkeeping, not a card-dependent subject (CR 603.7)", () => {
        const plan = planSmokeTest(
            [
                {
                    op: "delayedTrigger",
                    timing: "next-cleanup-step",
                    oracleText: "Return this land to its owner's hand.",
                    capture: { $self: { ref: "$source" } },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$self" },
                            to: "hand",
                        },
                    ],
                } as EffectOp,
            ],
            CREATURE_HOST
        );
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        const codes = plan.skips.map((s) => s.code);
        expect(codes).toContain("later-outcome");
        // the payload walk still reports the body's own card-dependent clause
        expect(codes).toContain("unmodelled-object-or-zone");
        expect(codes).not.toContain("source-or-each-subject");
        expect(codes).not.toContain("runtime-amount");
    });
});

describe("the seeded $source is the HOST card, where it really is (issue #3879)", () => {
    const ARTIFACT_HOST = abilityHost({ types: ["Artifact"] }, true);
    const CLASS_HOST = abilityHost(
        { types: ["Enchantment"], subtypes: ["Class"] },
        true
    );
    const tapSelf: EffectOp[] = [
        { op: "tapUntap", action: "tap", target: { ref: "$source" } },
    ];

    it("seeds a source whose types are the host's, not the filler creature's", () => {
        for (const [host, types, subtypes] of [
            [ARTIFACT_HOST, ["Artifact"], []],
            [CLASS_HOST, ["Enchantment"], ["Class"]],
        ] as const) {
            const plan = planSmokeTest(tapSelf, host);
            if (plan.kind !== "run") throw new Error(plan.reason);
            const source = plan.scenario.state.players
                .find((p) => p.id === CASTER_ID)!
                .battlefield.find((c) => c.id === SOURCE_PERMANENT_ID)!;
            expect(source.types).toEqual(types);
            expect(source.subtypes).toEqual(subtypes);
        }
    });

    it.each(["exileOnDeath", "lockDamage", "preventRegeneration", "pump"])(
        "%s on a non-creature $source is a card-dependent skip, not a green run",
        (op) => {
            const effects = [
                {
                    op,
                    target: { ref: "$source" },
                    // `pump` is the one member whose primitive does NOT gate on
                    // Creature: its ASSERTION is a power/toughness read, and
                    // only a creature card has those (CR 208.1).
                    ...(op === "pump"
                        ? {
                              power: 1,
                              toughness: 1,
                              duration: { phase: "end-of-turn" },
                          }
                        : {}),
                },
            ] as unknown as EffectOp[];
            // The same script on a CREATURE host runs — so the skip below is
            // about the host's kind, not about the Op.
            expect(planSmokeTest(effects, CREATURE_HOST).kind).toBe("run");
            const plan = planSmokeTest(effects, ARTIFACT_HOST);
            expect(plan.kind).toBe("skip");
            if (plan.kind !== "skip") return;
            expect(
                plan.skips.map((s) => [s.code, SMOKE_SKIP_CLASS[s.code]])
            ).toContainEqual(["source-or-each-subject", "card-dependent"]);
        }
    );

    it("a source that is gone at resolution is unmodelled, exactly like a spell site", () => {
        // CR 603.10 / 608.2h — the ability resolves with its source already
        // out of the battlefield, so `$source` binds to nothing.
        const departed = abilityHost(
            { types: ["Creature"], power: 2, toughness: 2 },
            false
        );
        const plan = planSmokeTest(tapSelf, departed);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.code)).toEqual([
            "source-or-each-subject",
        ]);
        // ...and the SAME script with the source still there runs.
        expect(planSmokeTest(tapSelf, CREATURE_HOST).kind).toBe("run");
    });

    it("seeds the host's printed power and toughness, not the filler's", () => {
        const plan = planSmokeTest(
            tapSelf,
            abilityHost({ types: ["Creature"], power: 4, toughness: 7 }, true)
        );
        if (plan.kind !== "run") throw new Error(plan.reason);
        const source = plan.scenario.state.players
            .find((p) => p.id === CASTER_ID)!
            .battlefield.find((c) => c.id === SOURCE_PERMANENT_ID)!;
        expect([source.power, source.toughness]).toEqual([4, 7]);
    });

    it("reads the zone an ability functions in off its own flags (CR 113.6b)", () => {
        // Activated: the two activation-zone flags the engine dispatches on.
        expect(activatedAbilitySourceOnBattlefield({})).toBe(true);
        expect(
            activatedAbilitySourceOnBattlefield({ activateFromGraveyard: true })
        ).toBe(false);
        expect(
            activatedAbilitySourceOnBattlefield({ activateFromHand: true })
        ).toBe(false);
        // Triggered: the hand-authored zone flags. This is the reader the whole
        // catalogue sweep goes through, so it is pinned here too.
        expect(triggeredAbilitySourceOnBattlefield({})).toBe(true);
        for (const flag of [
            { zone: "graveyard" } as const,
            { functionsFromStack: true } as const,
            { functionsFromOwnDiscard: true } as const,
        ])
            expect(triggeredAbilitySourceOnBattlefield(flag)).toBe(false);
    });

    it("a compiled head keyed on the source's OWN departure says it is gone (CR 603.10)", () => {
        // `self` is the source dying; `host` is an Aura's "whenever enchanted
        // creature dies" — the Aura follows its host to the graveyard by the
        // attachment SBA (CR 704.5m) before the trigger resolves.
        for (const scope of ["self", "host"] as const)
            expect(
                compiledTriggerSourceOnBattlefield({ kind: "died", scope })
            ).toBe(false);
        for (const scope of ["any", "yours", "another-yours"] as const)
            expect(
                compiledTriggerSourceOnBattlefield({ kind: "died", scope })
            ).toBe(true);
        expect(
            compiledTriggerSourceOnBattlefield({
                kind: "entered",
                scope: "self",
            })
        ).toBe(true);
        expect(compiledTriggerSourceOnBattlefield({ kind: "attacks" })).toBe(
            true
        );
    });

    it("counts the seeded source in a controller battlefield count it really appears in", () => {
        // The count filler seeds COUNT_SET_SIZE permanents on the caster's
        // battlefield and the source is a fourth: the script reads 4, so the
        // prediction must be 4 (issue #3879 — it used to be 3, a false red).
        const effects: EffectOp[] = [
            { op: "tapUntap", action: "tap", target: { ref: "$source" } },
            {
                op: "gainLife",
                player: "controller",
                amount: {
                    count: { zone: "battlefield", controller: "controller" },
                },
            },
        ];
        const plan = planSmokeTest(effects, CREATURE_HOST);
        if (plan.kind !== "run") throw new Error(plan.reason);
        expect(failedAssertions(plan)).not.toEqual([]);
        resolveOnSeededSource(plan, effects, "gen-3879-count");
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("skips a count filter the seeded source's kind cannot decide", () => {
        const plan = planSmokeTest(
            [
                { op: "tapUntap", action: "tap", target: { ref: "$source" } },
                {
                    op: "gainLife",
                    player: "controller",
                    amount: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                            filter: { supertype: "Legendary" },
                        },
                    },
                },
            ],
            CREATURE_HOST
        );
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.code)).toEqual(["runtime-amount"]);
    });
});

/** Resolves `effects` as a SPELL with the plan's announced {X} — the shape the
 *  catalogue sweep pushes. `withX: false` drops the announcement, the stack
 *  item a cast-less push would leave without the scenario's `chosenX`. */
function resolveAsSpell(
    plan: Extract<Plan, { kind: "run" }>,
    effects: EffectOp[],
    id: string,
    withX: boolean
): void {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { R: 1 },
        types: ["Sorcery"],
        effects,
        targetRequirement: { type: "player", count: 1 },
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
}

describe("a paid variable amount (CR 107.3f, issue #11617)", () => {
    // Decree of Justice's cycled trigger: "you may pay {X}. If you do, create
    // X 1/1 white Soldier creature tokens."
    const paidSoldiers = (player: "controller" | "opponent"): EffectOp[] =>
        [
            {
                op: "payVariableMana",
                player,
                prompt: "Pay {X}",
                bind: "$paid1",
            },
            {
                op: "createToken",
                token: {
                    name: "Soldier",
                    types: ["Creature"],
                    subtypes: ["Soldier"],
                    power: 1,
                    toughness: 1,
                    colors: ["W"],
                },
                controller: "controller",
                count: { ref: "$paid1" },
            },
        ] as EffectOp[];

    function pushPaidSpell(
        plan: Extract<Plan, { kind: "run" }>,
        effects: EffectOp[],
        id: string
    ): void {
        registerTokenDefinition({
            id,
            name: id,
            rarity: "common",
            manaCost: { W: 1 },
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
        });
    }

    it("the controller pays the canned amount and the count reads it", () => {
        const effects = paidSoldiers("controller");
        const plan = planSmokeTest(effects);
        if (plan.kind !== "run") throw new Error(plan.reason);
        expect(plan.assertions.map((a) => a.label)).toEqual([
            expect.stringContaining("payVariableMana"),
            expect.stringContaining("createToken"),
        ]);
        pushPaidSpell(plan, effects, "gen-paid-variable");
        resolveAnsweringChoices(plan.scenario.state, plan.scenario);
        expect(plan.scenario.state.pendingChoices).toBeUndefined();
        expect(failedAssertions(plan)).toEqual([]);
        const soldiers = plan.scenario.state.players
            .find((p) => p.id === CASTER_ID)!
            .battlefield.filter((c) => c.subtypes?.includes("Soldier"));
        expect(soldiers.length).toBeGreaterThan(0);
    });

    it("an unanswered nomination fails the run's assertions", () => {
        const effects = paidSoldiers("controller");
        const plan = planSmokeTest(effects);
        if (plan.kind !== "run") throw new Error(plan.reason);
        pushPaidSpell(plan, effects, "gen-paid-variable-unanswered");
        resolveTopOfStack(plan.scenario.state);
        expect(failedAssertions(plan)).toHaveLength(2);
    });

    it("a second payment out of the one seeded pool stays the suspension skip", () => {
        const [pay, make] = paidSoldiers("controller");
        const plan = planSmokeTest([
            pay!,
            make!,
            { ...pay!, bind: "$paid2" } as EffectOp,
        ]);
        expect(plan.kind).toBe("skip");
    });

    it("another player's payment stays the suspension skip", () => {
        const plan = planSmokeTest(paidSoldiers("opponent"));
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.skips.map((s) => s.code)).toEqual(
            expect.arrayContaining(["suspends-for-input", "runtime-amount"])
        );
    });
});

describe("chosen-cost X amounts (CR 107.3a, issue #4022)", () => {
    // Death Grasp's shape: "deals X damage to any target. You gain X life."
    const effects: EffectOp[] = [
        { op: "dealDamage", amount: { X: true }, to: { target: 0 } },
        { op: "gainLife", player: "controller", amount: { X: true } },
    ];

    it("announces an X and predicts every X amount from it", () => {
        const plan = planSmokeTest(effects);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(plan.scenario.chosenX).toBe(4);
        expect(plan.assertions.map((a) => a.label)).toEqual([
            expect.stringContaining("dealDamage 4"),
            expect.stringContaining("gainLife 4"),
        ]);
    });

    it("an activated ability announces its X too", () => {
        const host = abilityHost({ types: ["Artifact"] }, true, true);
        const plan = planSmokeTest(
            [{ op: "gainLife", player: "controller", amount: { X: true } }],
            host
        );
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(plan.scenario.chosenX).toBe(4);
    });

    it("a triggered or granted ability's X stays a card-dependent skip", () => {
        const script: EffectOp[] = [
            { op: "gainLife", player: "controller", amount: { X: true } },
        ];
        for (const host of [
            abilityHost({ types: ["Creature"] }, true),
            GRANTED_ABILITY_HOST,
        ]) {
            const plan = planSmokeTest(script, host);
            expect(plan.kind).toBe("skip");
            if (plan.kind !== "skip") continue;
            expect(plan.skips.map((s) => s.code)).toEqual(["unannounced-x"]);
            expect(SMOKE_SKIP_CLASS["unannounced-x"]).toBe("card-dependent");
        }
    });

    it("an op-covered Op's X amount stays card-dependent — it never runs", () => {
        const plan = planSmokeTest([
            {
                op: "revealTopAndRoute",
                player: "controller",
                count: { X: true },
            },
        ] as EffectOp[]);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.code)).toContain("runtime-amount");
        expect(
            plan.skips.some(
                (s) => SMOKE_SKIP_CLASS[s.code] === "card-dependent"
            )
        ).toBe(true);
    });

    it("the announced X resolves to the predicted outcome", () => {
        const plan = planSmokeTest(effects);
        if (plan.kind !== "run") throw new Error("expected a run plan");
        resolveAsSpell(plan, effects, "smoke-x-announced", true);
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("a stack item without the announcement fails the assertions", () => {
        const plan = planSmokeTest(effects);
        if (plan.kind !== "run") throw new Error("expected a run plan");
        resolveAsSpell(plan, effects, "smoke-x-unannounced", false);
        expect(failedAssertions(plan)).toHaveLength(2);
    });

    it("a script with no X announces none", () => {
        const plan = planSmokeTest([
            { op: "gainLife", player: "controller", amount: 3 },
        ]);
        if (plan.kind !== "run") throw new Error("expected a run plan");
        expect(plan.scenario.chosenX).toBeUndefined();
    });
});

describe("chosen-cost X counter counts (CR 107.3a, issue #5267)", () => {
    // Blast Zone's shape: "{X}{X}, {T}: Put X charge counters on this land."
    const xCounters: EffectOp[] = [
        {
            op: "counters",
            action: "add",
            counter: "charge",
            target: { ref: "$source" },
            count: { X: true },
        },
    ];
    const LAND_HOST = abilityHost({ types: ["Land"] }, true, true);

    it("an activated ability's X counter count is predicted from the announced X", () => {
        const plan = planSmokeTest(xCounters, LAND_HOST);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(plan.scenario.chosenX).toBe(4);
        expect(plan.assertions.map((a) => a.label)).toEqual([
            expect.stringContaining("add 4 charge counter(s)"),
        ]);
    });

    it("the announced X resolves to the predicted counter tally", () => {
        const plan = planSmokeTest(xCounters, LAND_HOST);
        if (plan.kind !== "run") throw new Error("expected a run plan");
        resolveOnSeededSource(plan, xCounters, "smoke-x-counters", true);
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("a stack item without the announcement fails the assertion", () => {
        const plan = planSmokeTest(xCounters, LAND_HOST);
        if (plan.kind !== "run") throw new Error("expected a run plan");
        resolveOnSeededSource(plan, xCounters, "smoke-x-counters-no-x", false);
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    it("a triggered ability's X counter count stays a card-dependent skip", () => {
        const plan = planSmokeTest(
            xCounters,
            abilityHost({ types: ["Land"] }, true)
        );
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.code)).toEqual(["unannounced-x"]);
    });
});

describe("chosen-cost X token counts (CR 107.3a, CR 111.1)", () => {
    // Secure the Wastes' shape: "Create X 1/1 white Warrior creature tokens."
    const xTokens: EffectOp[] = [
        {
            op: "createToken",
            token: {
                name: "Warrior",
                types: ["Creature"],
                subtypes: ["Warrior"],
                power: 1,
                toughness: 1,
                colors: ["W"],
            },
            count: { X: true },
            controller: "controller",
        } as EffectOp,
    ];

    it("a spell's X token count is predicted from the announced X", () => {
        const plan = planSmokeTest(xTokens);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(plan.scenario.chosenX).toBe(4);
        expect(plan.assertions.map((a) => a.label)).toEqual([
            expect.stringContaining("createToken 4×"),
        ]);
    });

    it("the announced X resolves to the predicted token tally", () => {
        const plan = planSmokeTest(xTokens);
        if (plan.kind !== "run") throw new Error("expected a run plan");
        resolveAsSpell(plan, xTokens, "smoke-x-tokens", true);
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("a stack item without the announcement fails the assertion", () => {
        const plan = planSmokeTest(xTokens);
        if (plan.kind !== "run") throw new Error("expected a run plan");
        resolveAsSpell(plan, xTokens, "smoke-x-tokens-no-x", false);
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    it("a token count the amount analysis does not model skips under its own reason", () => {
        const plan = planSmokeTest([
            { ...xTokens[0], count: { ref: "$paid" } } as EffectOp,
        ]);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.code)).toEqual(["runtime-amount"]);
        expect(plan.skips[0]!.reason).toContain('numeric ref "$paid"');
    });
});

describe("a target group announced later (CR 603.3d)", () => {
    const codesOf = (targetRequirement: object) => {
        const plan = planSmokeTest([
            {
                op: "reflexiveTrigger",
                oracleText: "When you do, …",
                targetRequirement,
                effects: [{ op: "destroy", target: { target: 0 } }],
            } as EffectOp,
        ]);
        return plan.kind === "skip" ? plan.skips.map((s) => s.code) : [];
    };

    it("its count is how many targets, no amount", () => {
        const optional = { type: "Creature", count: { min: 0, max: 1 } };
        expect(codesOf(optional)).not.toContain("runtime-amount");
        expect(codesOf(optional)).toEqual(
            codesOf({ type: "Creature", count: 1 })
        );
    });

    it("the contrast: a computed limit inside its filters is still one", () => {
        expect(
            codesOf({
                type: "Creature",
                count: 1,
                mvFilter: { max: { ref: "$paid" } },
            })
        ).toContain("runtime-amount");
    });
});

describe("random discard (CR 701.9b, issue #5943)", () => {
    // Mind Twist's shape: "Target player discards X cards at random."
    const twist: EffectOp[] = [
        { op: "discardAtRandom", player: { target: 0 }, count: { X: true } },
    ];
    const handOf = (plan: Extract<Plan, { kind: "run" }>, id: string) =>
        plan.scenario.state.players.find((p) => p.id === id)!.hand;

    it("seeds the discarding player's hand and sizes an announced X", () => {
        const plan = planSmokeTest(twist);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(plan.scenario.chosenX).toBe(4);
        expect(handOf(plan, OPPONENT_ID)).toHaveLength(7);
        expect(handOf(plan, CASTER_ID)).toHaveLength(0);
        expect(plan.assertions.map((a) => a.label)).toEqual([
            expect.stringContaining("hand 7→3"),
        ]);
    });

    it("the discard resolves to the predicted hand and graveyard (CR 701.9a)", () => {
        const plan = planSmokeTest(twist);
        if (plan.kind !== "run") throw new Error("expected a run plan");
        resolveAsSpell(plan, twist, "smoke-discard-random", true);
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("a discard of the wrong count fails the assertion", () => {
        const plan = planSmokeTest(twist);
        if (plan.kind !== "run") throw new Error("expected a run plan");
        resolveAsSpell(plan, twist, "smoke-discard-random-no-x", false);
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    it("an activated ability's announced X runs too", () => {
        const plan = planSmokeTest(
            twist,
            abilityHost({ types: ["Creature"] }, true, true)
        );
        expect(plan.kind).toBe("run");
    });

    it("discards in two branches of one if are not two discards", () => {
        const plan = planSmokeTest([
            {
                op: "if",
                predicate: { left: 1, op: "gt", right: 0 },
                then: [{ op: "discardAtRandom", player: "opponent", count: 1 }],
                else: [{ op: "discardAtRandom", player: "opponent", count: 2 }],
            },
        ] as EffectOp[]);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => SMOKE_SKIP_CLASS[s.code])).not.toContain(
            "card-dependent"
        );
    });

    it("a hand another Op of the script also changes is a card-dependent skip", () => {
        for (const script of [
            [
                { op: "draw", player: "controller", count: 2 },
                { op: "discardAtRandom", player: "controller", count: 1 },
            ],
            [
                { op: "discardAtRandom", player: "opponent", count: 1 },
                { op: "discardAtRandom", player: { target: 0 }, count: 1 },
            ],
            [
                { op: "armGraveyardRedirect", player: "opponent" },
                { op: "discardAtRandom", player: "opponent", count: 1 },
            ],
        ] as EffectOp[][]) {
            const plan = planSmokeTest(script);
            expect(plan.kind).toBe("skip");
            if (plan.kind !== "skip") continue;
            expect(plan.skips.map((s) => s.code)).toEqual(["runtime-amount"]);
        }
    });
});

describe("hand count sets (CR 402.3, issue #4206)", () => {
    // Inner Fire's shape: "Add {R} for each card in your hand."
    const innerFire: EffectOp[] = [
        {
            op: "addMana",
            mana: { R: { count: { zone: "hand", controller: "controller" } } },
        },
    ];
    // Gerrard Capashen's shape: "you gain 1 life for each card in target
    // opponent's hand."
    const opponentsHand: EffectOp[] = [
        {
            op: "gainLife",
            player: "controller",
            amount: { count: { zone: "hand", controller: { target: 0 } } },
        },
    ];
    const handOf = (plan: Extract<Plan, { kind: "run" }>, id: string) =>
        plan.scenario.state.players.find((p) => p.id === id)!.hand;

    it("banks the count in the counted hand and predicts its size", () => {
        const plan = planSmokeTest(innerFire);
        if (plan.kind !== "run") throw new Error(plan.reason);
        expect(handOf(plan, CASTER_ID)).toHaveLength(3);
        expect(handOf(plan, OPPONENT_ID)).toHaveLength(0);
        expect(failedAssertions(plan)).not.toEqual([]);
        resolveAsSpell(plan, innerFire, "smoke-hand-count", true);
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("announces a targeted player's hand as the opponent's", () => {
        const plan = planSmokeTest(opponentsHand);
        if (plan.kind !== "run") throw new Error(plan.reason);
        expect(handOf(plan, OPPONENT_ID)).toHaveLength(3);
        resolveAsSpell(plan, opponentsHand, "smoke-hand-count-target", true);
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("skips a hand another part of the script changes", () => {
        for (const touch of [
            { op: "draw", player: "controller", count: 1 },
            { op: "discardAtRandom", player: "controller", count: 1 },
            ...innerFire,
        ] as EffectOp[]) {
            const plan = planSmokeTest([touch, ...innerFire]);
            expect(plan.kind).toBe("skip");
            if (plan.kind !== "skip") continue;
            expect(plan.skips).toContainEqual(
                expect.objectContaining({
                    code: "runtime-amount",
                    reason: expect.stringContaining("counts a HAND"),
                })
            );
        }
    });
});

describe("sacrifice this permanent — if you do (CR 701.21a, issue #6423)", () => {
    // Aang's Iceberg's shape: "Sacrifice this enchantment. If you do, <body>",
    // with a body the sweep can assert.
    const gated = (
        predicate: Record<string, unknown> = {
            boundMatchesFilter: { ref: "$sacrificed1" },
            filter: {},
        },
        rest: Record<string, unknown> = {}
    ): EffectOp[] =>
        [
            {
                op: "sacrifice",
                target: { ref: "$source" },
                bind: "$sacrificed1",
            },
            {
                op: "if",
                predicate,
                then: [{ op: "gainLife", player: "controller", amount: 3 }],
                ...rest,
            },
        ] as EffectOp[];
    const ENCHANTMENT_HOST = abilityHost({ types: ["Enchantment"] }, true);
    const SACRIFICE_SKIP = `Op "sacrifice" consumes a choice binding — covered by the card's own suspension/resume tests`;

    it("plans a run asserting the sacrifice and the gated body", () => {
        const plan = planSmokeTest(gated(), ENCHANTMENT_HOST);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(plan.assertions.map((a) => a.label)).toEqual([
            expect.stringContaining("sacrifice moves source permanent"),
            expect.stringContaining("gainLife 3"),
        ]);
    });

    it("the source goes to the graveyard and the body resolves", () => {
        const script = gated();
        const plan = planSmokeTest(script, ENCHANTMENT_HOST);
        if (plan.kind !== "run") throw new Error("expected a run plan");
        resolveOnSeededSource(plan, script, "smoke-sacrifice-source");
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("a source already gone fails both assertions", () => {
        const script = gated();
        const plan = planSmokeTest(script, ENCHANTMENT_HOST);
        if (plan.kind !== "run") throw new Error("expected a run plan");
        const caster = plan.scenario.state.players.find(
            (p) => p.id === CASTER_ID
        )!;
        caster.battlefield = caster.battlefield.filter(
            (c) => c.id !== SOURCE_PERMANENT_ID
        );
        resolveOnSeededSource(plan, script, "smoke-sacrifice-source-gone");
        expect(failedAssertions(plan)).toHaveLength(2);
    });

    it('a gate inside a costless "you may" branch plans the same run (CR 608.2d)', () => {
        // Mindstab Thrull's shape: "You may sacrifice it. If you do, <body>".
        const script = [
            {
                op: "mayPay",
                player: "controller",
                prompt: "Sacrifice it?",
                bind: "$may",
            },
            { op: "if", predicate: { binding: "$may" }, then: gated() },
        ] as EffectOp[];
        const { plans } = planSmokeBranches(script, ENCHANTMENT_HOST);
        expect(plans.map((plan) => plan.kind)).toEqual(["run"]);
        const [plan] = plans;
        if (plan.kind !== "run") return;
        expect(plan.scenario.mayPayAnswers).toEqual({ $may: true });
        expect(plan.assertions.map((a) => a.label)).toEqual([
            expect.stringContaining("sacrifice moves source permanent"),
            expect.stringContaining("gainLife 3"),
        ]);
    });

    it("a script that runs no gated body still asserts the sacrifice", () => {
        const plan = planSmokeTest(
            [
                { op: "sacrifice", target: { ref: "$source" } },
                { op: "draw", player: "controller", count: 1 },
            ] as EffectOp[],
            ENCHANTMENT_HOST
        );
        expect(plan.kind).toBe("run");
    });

    it("every shape the canned scenario cannot prove stays a card-dependent skip", () => {
        const cases: [EffectOp[], ReturnType<typeof abilityHost>][] = [
            // No seeded source: a spell, or a source gone at resolution.
            [gated(), SPELL_HOST],
            [gated(), abilityHost({ types: ["Enchantment"] }, false)],
            // A later read of the sacrificed source.
            [
                [
                    ...gated(),
                    {
                        op: "counters",
                        action: "add",
                        counter: "+1/+1",
                        count: 1,
                        target: { ref: "$source" },
                    },
                ] as EffectOp[],
                ENCHANTMENT_HOST,
            ],
        ];
        for (const [script, host] of cases) {
            const plan = planSmokeTest(script, host);
            expect(plan.kind).toBe("skip");
            if (plan.kind !== "skip") continue;
            expect(plan.skips.map((s) => s.reason)).toContain(SACRIFICE_SKIP);
        }
        // A predicate that asks more than "did it happen", or an else branch,
        // stays the binding read the generator does not model.
        for (const script of [
            gated({
                boundMatchesFilter: { ref: "$sacrificed1" },
                filter: { types: ["Creature"] },
            }),
            gated(undefined, {
                else: [{ op: "draw", player: "controller", count: 1 }],
            }),
        ]) {
            const plan = planSmokeTest(script, ENCHANTMENT_HOST);
            expect(plan.kind).toBe("skip");
            if (plan.kind !== "skip") continue;
            expect(plan.skips.map((s) => s.reason)).toContain(
                `Op "if" reads ref "$sacrificed1" — depends on a runtime binding`
            );
        }
    });
});

describe("$source counter-count amounts (CR 608.2h, issue #5265)", () => {
    // Ratchet Bomb's shape, reduced to an amount the sweep can assert: the
    // ability reads the number of charge counters on its own source.
    const readsCharge: EffectOp[] = [
        {
            op: "gainLife",
            player: "controller",
            amount: { counters: { of: { ref: "$source" }, type: "charge" } },
        },
    ];
    const ARTIFACT_HOST = abilityHost({ types: ["Artifact"] }, true, true);

    function seededSource(plan: Extract<Plan, { kind: "run" }>) {
        return plan.scenario.state.players
            .find((p) => p.id === CASTER_ID)!
            .battlefield.find((c) => c.id === SOURCE_PERMANENT_ID);
    }

    it("seeds the read counters on the source and predicts that count", () => {
        const plan = planSmokeTest(readsCharge, ARTIFACT_HOST);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(plan.scenario.sourceCounters).toEqual({ charge: 6 });
        expect(seededSource(plan)?.counters).toEqual({ charge: 6 });
        expect(plan.assertions.map((a) => a.label)).toEqual([
            expect.stringContaining("gainLife 6"),
        ]);
    });

    it("the seeded count resolves to the predicted outcome", () => {
        const plan = planSmokeTest(readsCharge, ARTIFACT_HOST);
        if (plan.kind !== "run") throw new Error("expected a run plan");
        resolveOnSeededSource(plan, readsCharge, "smoke-counters-seeded");
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("a source without the seeded counters fails the assertion", () => {
        const plan = planSmokeTest(readsCharge, ARTIFACT_HOST);
        if (plan.kind !== "run") throw new Error("expected a run plan");
        const source = seededSource(plan)!;
        source.counters = {};
        resolveOnSeededSource(plan, readsCharge, "smoke-counters-unseeded");
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    it("a count read off a spell, a departed source, a target or $each stays a card-dependent skip", () => {
        const of = (subject: unknown): EffectOp[] =>
            [
                {
                    op: "gainLife",
                    player: "controller",
                    amount: { counters: { of: subject, type: "charge" } },
                },
            ] as EffectOp[];
        for (const [script, host] of [
            [readsCharge, SPELL_HOST],
            [readsCharge, abilityHost({ types: ["Artifact"] }, false, true)],
            [of({ target: 0 }), ARTIFACT_HOST],
            [of({ ref: "$each" }), ARTIFACT_HOST],
        ] as const) {
            const plan = planSmokeTest(script, host);
            expect(plan.kind).toBe("skip");
            if (plan.kind !== "skip") continue;
            expect(plan.skips.map((s) => s.reason)).toContain(
                `amount reads a permanent's "charge" counter count — the canned generator does not pre-seed counters`
            );
        }
    });

    it("a count the same script changes on $source is not predicted", () => {
        const plan = planSmokeTest(
            [
                {
                    op: "counters",
                    action: "add",
                    counter: "charge",
                    target: { ref: "$source" },
                    count: 1,
                },
                ...readsCharge,
            ],
            ARTIFACT_HOST
        );
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.code)).toEqual(["runtime-amount"]);
    });

    it("a script reading no counter count seeds none", () => {
        const plan = planSmokeTest(
            [
                {
                    op: "counters",
                    action: "add",
                    counter: "charge",
                    target: { ref: "$source" },
                    count: 1,
                },
            ],
            ARTIFACT_HOST
        );
        if (plan.kind !== "run") throw new Error("expected a run plan");
        expect(plan.scenario.sourceCounters).toBeUndefined();
        expect(seededSource(plan)?.counters).toBeUndefined();
    });
});

describe("$source counter removal (CR 122.1, CR 609.3, issue #14547)", () => {
    const ARTIFACT_HOST = abilityHost({ types: ["Artifact"] }, true, true);
    const remove = (count = 1): EffectOp => ({
        op: "counters",
        action: "remove",
        counter: "ice",
        target: { ref: "$source" },
        count,
    });
    const iceCount = { counters: { of: { ref: "$source" }, type: "ice" } };
    const gainIce: EffectOp = {
        op: "gainLife",
        player: "controller",
        amount: iceCount,
    };
    const whenIce = (
        op: "eq" | "lt" | "ge",
        right: number,
        then: EffectOp[]
    ): EffectOp => ({
        op: "if",
        predicate: { left: iceCount, op, right },
        then,
    });
    const run = (effects: EffectOp[]) => {
        const plan = planSmokeTest(effects, ARTIFACT_HOST);
        if (plan.kind !== "run") throw new Error(plan.reason);
        return plan;
    };
    const labels = (plan: Extract<Plan, { kind: "run" }>) =>
        plan.assertions.map((a) => a.label);
    const codes = (effects: EffectOp[]) => {
        const plan = planSmokeTest(effects, ARTIFACT_HOST);
        return plan.kind === "skip" ? plan.skips.map((s) => s.code) : [];
    };

    it("seeds the counters on the source and asserts the tally after removal", () => {
        const plan = run([remove()]);
        expect(plan.scenario.sourceCounters).toEqual({ ice: 6 });
        expect(labels(plan)).toEqual([
            expect.stringMatching(/^remove 1 ice counter\(s\).*\(6→5\)$/),
        ]);
        resolveOnSeededSource(plan, [remove()], "smoke-ice-remove");
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("the assertion fails when nothing was removed", () => {
        const plan = run([remove()]);
        resolveOnSeededSource(plan, [], "smoke-ice-kept");
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    it("removes no more than are there (CR 609.3)", () => {
        const plan = run([remove(9)]);
        resolveOnSeededSource(plan, [remove(9)], "smoke-ice-clamped");
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("predicts a read that follows the removal", () => {
        const script = [remove(2), gainIce];
        const plan = run(script);
        expect(labels(plan)[1]).toContain("gainLife 4");
        resolveOnSeededSource(plan, script, "smoke-ice-read-after");
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("takes the branch the post-removal count selects", () => {
        const script = [
            remove(),
            whenIce("eq", 5, [
                { op: "gainLife", player: "controller", amount: 3 },
            ]),
        ];
        const { plans } = planSmokeBranches(script, ARTIFACT_HOST);
        const runs = plans.filter((p) => p.kind === "run");
        expect(runs).toHaveLength(1);
        const plan = runs[0]!;
        if (plan.kind !== "run") return;
        expect(labels(plan)).toHaveLength(2);
        resolveOnSeededSource(plan, script, "smoke-ice-branch");
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("runs Thing in the Ice's thaw: removal asserted, transform branch reported", () => {
        const script = [
            remove(),
            whenIce("lt", 1, [{ op: "transform", target: { ref: "$source" } }]),
        ];
        const { plans, skipped } = planSmokeBranches(script, ARTIFACT_HOST);
        expect(plans.map((p) => p.kind)).toEqual(["run"]);
        expect(skipped.map((s) => s.code)).toEqual(["runtime-branch"]);
    });

    it("does not predict a read, or a predicate, that precedes the removal", () => {
        expect(codes([gainIce, remove()])).toEqual(["runtime-amount"]);
        const { plans } = planSmokeBranches(
            [whenIce("ge", 6, [remove()])],
            ARTIFACT_HOST
        );
        expect(plans.map((p) => p.kind)).toEqual(["skip"]);
    });

    it("does not predict two changes to the same count", () => {
        expect(codes([remove(), remove()])).toEqual(["runtime-amount"]);
        const add: EffectOp = {
            op: "counters",
            action: "add",
            counter: "ice",
            target: { ref: "$source" },
            count: 1,
        };
        expect(codes([remove(), add])).toEqual(["runtime-amount"]);
        expect(codes([add, remove()])).toEqual(["runtime-amount"]);
    });

    it("keeps the skip for a removal off a target or by a computed count", () => {
        expect(
            codes([
                {
                    op: "counters",
                    action: "remove",
                    counter: "ice",
                    target: { target: 0 },
                    count: 1,
                },
            ])
        ).toEqual(["unmodelled-object-or-zone"]);
        expect(codes([{ ...remove(), count: iceCount } as EffectOp])).toEqual([
            "unmodelled-object-or-zone",
        ]);
    });
});

describe("$host subjects of an Aura's ability (CR 303.4)", () => {
    const AURA = { types: ["Enchantment" as const], subtypes: ["Aura"] };
    const AURA_HOST = abilityHost(AURA, true);
    const tapHost: EffectOp = {
        op: "tapUntap",
        action: "tap",
        target: { ref: "$host" },
    };

    it("attaches the source to a seeded creature and asserts what lands on it", () => {
        const script = [tapHost];
        const plan = planSmokeTest(script, AURA_HOST);
        if (plan.kind !== "run") throw new Error(plan.reason);
        expect(plan.assertions).toHaveLength(1);
        resolveOnSeededSource(plan, script, "smoke-host-tap");
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("the assertion fails when the script does nothing", () => {
        const plan = planSmokeTest([tapHost], AURA_HOST);
        if (plan.kind !== "run") throw new Error(plan.reason);
        resolveOnSeededSource(plan, [], "smoke-host-idle");
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    it("keeps the skip off an Aura, and beside a count set the host could join", () => {
        const equipment = { types: ["Artifact" as const] };
        expect(
            planSmokeTest([tapHost], abilityHost(equipment, true)).kind
        ).toBe("skip");
        const gainPerCreature: EffectOp = {
            op: "gainLife",
            player: "controller",
            amount: {
                count: {
                    zone: "battlefield",
                    controller: "opponent",
                    filter: { type: "Creature" },
                },
            },
        };
        expect(planSmokeTest([gainPerCreature], AURA_HOST).kind).toBe("run");
        expect(planSmokeTest([tapHost, gainPerCreature], AURA_HOST).kind).toBe(
            "skip"
        );
    });
});

describe("if-branch scenario-ization (issue #1707, CR 702.33)", () => {
    const kickedBurn: EffectOp[] = [
        {
            op: "if",
            predicate: { left: { kickerCount: true }, op: "ge", right: 1 },
            then: [{ op: "dealDamage", to: { player: "opponent" }, amount: 5 }],
            else: [{ op: "dealDamage", to: { player: "opponent" }, amount: 2 }],
        },
    ];

    it("plans one run per branch, the kicked one announcing its payment", () => {
        const { plans, skipped } = planSmokeBranches(kickedBurn);
        expect(skipped).toEqual([]);
        const runs = plans.filter((p) => p.kind === "run");
        expect(runs).toHaveLength(2);
        const kicked = runs.filter(
            (p) => p.kind === "run" && p.scenario.kickerPayments !== undefined
        );
        expect(kicked).toHaveLength(1);
        expect(
            kicked[0]!.kind === "run" && kicked[0]!.scenario.kickerPayments
        ).toEqual({ kicker: 1 });
    });

    it("asserts the branch the interpreter really takes (resolved end to end)", () => {
        const { plans } = planSmokeBranches(kickedBurn);
        const lifeLost: number[] = [];
        for (const [i, plan] of plans.entries()) {
            if (plan.kind !== "run") throw new Error("expected a run plan");
            const id = `branch-burn-${i}`;
            registerTokenDefinition({
                id,
                name: id,
                rarity: "common",
                manaCost: { R: 1 },
                types: ["Sorcery"],
                effects: kickedBurn,
            });
            const state = plan.scenario.state;
            const before = state.players.find(
                (p) => p.id === OPPONENT_ID
            )!.life;
            state.stack.push({
                ...makeInstance(id, {
                    controllerId: CASTER_ID,
                    ownerId: CASTER_ID,
                    zone: "hand",
                }),
                castById: CASTER_ID,
                targets: plan.scenario.targets,
                ...(plan.scenario.kickerPayments
                    ? { kickerPayments: { ...plan.scenario.kickerPayments } }
                    : {}),
            });
            resolveTopOfStack(state);
            for (const a of plan.assertions)
                expect(a.check(state).ok, a.label).toBe(true);
            lifeLost.push(
                before - state.players.find((p) => p.id === OPPONENT_ID)!.life
            );
        }
        expect(lifeLost.sort()).toEqual([2, 5]);
    });

    it("keeps a count predicate it cannot size a skip", () => {
        const { plans } = planSmokeBranches([
            {
                op: "if",
                predicate: {
                    left: {
                        count: {
                            zone: "graveyard",
                            controller: "controller",
                            countTypes: true,
                        },
                    },
                    op: "ge",
                    right: 1,
                },
                then: [{ op: "gainLife", player: "controller", amount: 3 }],
                else: [{ op: "gainLife", player: "controller", amount: 1 }],
            },
        ]);
        expect(plans).toHaveLength(1);
        expect(plans[0]!.kind).toBe("skip");
    });

    it("keeps a count predicate an earlier Op could move cards under a skip", () => {
        // A mill puts cards in the counted graveyard before the `if` reads it
        // (CR 608.2c); a draw would not, and is read as built.
        const { plans } = planSmokeBranches([
            { op: "mill", player: "controller", count: 2 },
            {
                op: "if",
                predicate: {
                    left: {
                        count: { zone: "graveyard", controller: "controller" },
                    },
                    op: "ge",
                    right: 1,
                },
                then: [{ op: "gainLife", player: "controller", amount: 3 }],
            },
        ]);
        expect(plans.every((p) => p.kind === "skip")).toBe(true);
    });
    it("runs an empty taken branch as the quiet outcome: the untaken branch must not happen (CR 608.2c)", () => {
        const kickedDraw: EffectOp[] = [
            {
                op: "if",
                predicate: { left: { kickerCount: true }, op: "ge", right: 1 },
                then: [{ op: "draw", player: "controller", count: 1 }],
            },
        ];
        const { plans, skipped } = planSmokeBranches(kickedDraw);
        expect(skipped).toEqual([]);
        const quiet = plans.find(
            (p) => p.kind === "run" && p.scenario.kickerPayments === undefined
        );
        if (quiet?.kind !== "run") throw new Error("expected a quiet run");
        expect(quiet.assertions.map((a) => a.label)).toEqual([
            "if: the untaken branches change nothing",
        ]);
        const resolveAs = (kicked: boolean): boolean => {
            const { plans: fresh } = planSmokeBranches(kickedDraw);
            const plan = fresh.find(
                (p) =>
                    p.kind === "run" && p.scenario.kickerPayments === undefined
            )!;
            if (plan.kind !== "run") throw new Error("expected a run plan");
            const id = `branch-quiet-${kicked}`;
            registerTokenDefinition({
                id,
                name: id,
                rarity: "common",
                manaCost: { U: 1 },
                types: ["Sorcery"],
                effects: kickedDraw,
            });
            plan.scenario.state.stack.push({
                ...makeInstance(id, {
                    controllerId: CASTER_ID,
                    ownerId: CASTER_ID,
                    zone: "hand",
                }),
                castById: CASTER_ID,
                targets: plan.scenario.targets,
                ...(kicked ? { kickerPayments: { kicker: 1 } } : {}),
            });
            resolveTopOfStack(plan.scenario.state);
            return plan.assertions.every(
                (a) => a.check(plan.scenario.state).ok
            );
        };
        expect(resolveAs(false)).toBe(true);
        // The same board, kicked: the draw happens, and the quiet run sees it.
        expect(resolveAs(true)).toBe(false);
    });

    it("reports an empty taken branch whose untaken branch cannot be planned, never as covered", () => {
        const { plans } = planSmokeBranches([
            {
                op: "if",
                predicate: { left: { kickerCount: true }, op: "ge", right: 1 },
                then: [
                    {
                        op: "gainLife",
                        player: "controller",
                        amount: { ref: "$unbound" },
                    },
                ],
            },
        ]);
        expect(plans).toHaveLength(1);
        const [plan] = plans;
        if (plan?.kind !== "skip") throw new Error("expected a skip plan");
        expect(plan.skips.map((k) => k.code)).toContain(
            "no-assertable-outcome"
        );
    });

    it("keeps the legacy skip for a predicate it cannot read", () => {
        const { plans, skipped } = planSmokeBranches([
            {
                op: "if",
                predicate: { binding: "paid" },
                then: [{ op: "draw", player: "controller", count: 1 }],
            },
        ]);
        expect(skipped).toEqual([]);
        expect(plans).toHaveLength(1);
        expect(plans[0]!.kind).toBe("skip");
        if (plans[0]!.kind === "skip")
            expect(plans[0]!.skips.map((k) => k.code)).toContain(
                "runtime-branch"
            );
    });
});

describe("a zone-count if predicate (CR 608.2h)", () => {
    /** Resolves every run plan of `effects` as a spell and returns, per plan,
     *  its branch label and the life the opponent lost. */
    function resolveEachBranch(
        effects: EffectOp[],
        prefix: string
    ): { branch: string | undefined; lost: number }[] {
        const { plans, skipped } = planSmokeBranches(effects);
        expect(skipped).toEqual([]);
        return plans.map((plan, i) => {
            if (plan.kind !== "run") throw new Error("expected a run plan");
            const id = `${prefix}-${i}`;
            registerTokenDefinition({
                id,
                name: id,
                rarity: "common",
                manaCost: { R: 1 },
                types: ["Instant"],
                effects,
            });
            const state = plan.scenario.state;
            const opponent = () =>
                state.players.find((p) => p.id === OPPONENT_ID)!;
            const before = opponent().life;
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
            return { branch: plan.branch, lost: before - opponent().life };
        });
    }

    it("runs both branches of a battlefield count: seeded set takes then, empty set takes else", () => {
        const metalcraftBurn: EffectOp[] = [
            {
                op: "if",
                predicate: {
                    left: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                            filter: { type: "Artifact" },
                        },
                    },
                    op: "ge",
                    right: 3,
                },
                then: [
                    { op: "dealDamage", to: { player: "opponent" }, amount: 4 },
                ],
                else: [
                    { op: "dealDamage", to: { player: "opponent" }, amount: 2 },
                ],
            },
        ];
        expect(resolveEachBranch(metalcraftBurn, "count-bf")).toEqual([
            { branch: "[0:true] count set seeded", lost: 4 },
            { branch: "[0:false] count set empty", lost: 2 },
        ]);
    });

    it("runs both branches of a subtype-filtered graveyard count", () => {
        const lessonBurn: EffectOp[] = [
            {
                op: "if",
                predicate: {
                    left: {
                        count: {
                            zone: "graveyard",
                            controller: "controller",
                            filter: { subtype: "Lesson" },
                        },
                    },
                    op: "ge",
                    right: 3,
                },
                then: [
                    { op: "dealDamage", to: { player: "opponent" }, amount: 3 },
                ],
                else: [
                    { op: "dealDamage", to: { player: "opponent" }, amount: 1 },
                ],
            },
        ];
        expect(resolveEachBranch(lessonBurn, "count-gy")).toEqual([
            { branch: "[0:true] count set seeded", lost: 3 },
            { branch: "[0:false] count set empty", lost: 1 },
        ]);
    });

    it("a branch that skips in each world keeps the skip's Op, so the sweep finds its guard", () => {
        const lookThree = (take: number): EffectOp => ({
            op: "lookDistribute",
            keepTo: "hand",
            player: "controller",
            look: 3,
            take,
        });
        const { plans } = planSmokeBranches([
            {
                op: "if",
                predicate: {
                    left: {
                        count: {
                            zone: "graveyard",
                            controller: "controller",
                            filter: { subtype: "Lesson" },
                        },
                    },
                    op: "ge",
                    right: 3,
                },
                then: [lookThree(3)],
                else: [lookThree(1)],
            },
        ]);
        expect(plans).toHaveLength(1);
        const plan = plans[0]!;
        if (plan.kind !== "skip") throw new Error("expected a skip plan");
        expect(
            plan.skips.map((k) => [k.code, k.op?.op, k.reason.slice(0, 14)])
        ).toEqual([
            ["suspends-for-input", "lookDistribute", "branch [0:true"],
            ["suspends-for-input", "lookDistribute", "branch [0:fals"],
        ]);
    });

    it("names the branch no world can produce: a threshold above the seeded set", () => {
        const { plans, skipped } = planSmokeBranches([
            {
                op: "if",
                predicate: {
                    left: {
                        count: { zone: "graveyard", controller: "controller" },
                    },
                    op: "ge",
                    right: 7,
                },
                then: [{ op: "gainLife", player: "controller", amount: 3 }],
                else: [{ op: "gainLife", player: "controller", amount: 1 }],
            },
        ]);
        expect(plans.map((p) => p.kind === "run" && p.branch)).toEqual([
            "[0:false] count set seeded",
        ]);
        expect(skipped.map((k) => k.code)).toEqual(["runtime-branch"]);
    });
});

describe("a speed amount (CR 702.179f)", () => {
    const effects: EffectOp[] = [
        {
            op: "draw",
            player: "controller",
            count: { speed: { of: "controller" } },
        },
        {
            op: "loseLife",
            player: "controller",
            amount: { speed: { of: "controller" } },
        },
    ];

    function resolveAsSpell(plan: Extract<Plan, { kind: "run" }>): void {
        const id = "test-9600-speed-spell";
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
            targets: [],
        });
        resolveTopOfStack(plan.scenario.state);
    }

    it("seeds the caster's speed and predicts the amount from it", () => {
        const plan = planSmokeTest(effects);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        const caster = plan.scenario.state.players.find(
            (p) => p.id === CASTER_ID
        )!;
        expect(caster.speed).toBe(2);
        resolveAsSpell(plan);
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("fails its assertions when the speed read is not the one seeded", () => {
        const plan = planSmokeTest(effects);
        if (plan.kind !== "run") throw new Error("expected a run plan");
        plan.scenario.state.players.find((p) => p.id === CASTER_ID)!.speed = 3;
        resolveAsSpell(plan);
        expect(failedAssertions(plan)).toHaveLength(2);
    });

    it("skips another player's speed with a reason", () => {
        const plan = planSmokeTest([
            {
                op: "gainLife",
                player: "controller",
                amount: { speed: { of: "opponent" } },
            },
        ]);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.reason).toMatch(/speed of a player other than/);
    });
});

// CR 207.2c (Domain, an ability word) / CR 305.6 — the amount reads how many basic land
// types are among the lands a player controls; the canned run seeds the
// caster's lands to size it.
describe("a Domain amount (issue #11052)", () => {
    const effects: EffectOp[] = [
        {
            op: "dealDamage",
            amount: { domain: { of: "controller" } },
            to: { player: "opponent" },
        },
        {
            op: "gainLife",
            player: "controller",
            amount: { domain: { of: "controller", times: 2 } },
        },
    ];

    function resolveAsSpell(plan: Extract<Plan, { kind: "run" }>): void {
        const id = "test-11052-domain-spell";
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
            targets: [],
        });
        resolveTopOfStack(plan.scenario.state);
    }

    function casterLands(plan: Extract<Plan, { kind: "run" }>) {
        return plan.scenario.state.players
            .find((p) => p.id === CASTER_ID)!
            .battlefield.filter((card) => card.types.includes("Land"));
    }

    it("seeds the caster's basic lands and predicts the amount from their types", () => {
        const plan = planSmokeTest(effects);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        // Five basic land types on six lands: a read of the land COUNT, not
        // of the distinct types, mispredicts.
        const lands = casterLands(plan);
        expect(lands).toHaveLength(6);
        expect(new Set(lands.flatMap((land) => land.subtypes)).size).toBe(5);
        resolveAsSpell(plan);
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("fails its assertions when the Domain read is not the one seeded", () => {
        const plan = planSmokeTest(effects);
        if (plan.kind !== "run") throw new Error("expected a run plan");
        const caster = plan.scenario.state.players.find(
            (p) => p.id === CASTER_ID
        )!;
        const dropped = casterLands(plan).find((land) =>
            land.subtypes.includes("Island")
        )!;
        caster.battlefield = caster.battlefield.filter(
            (card) => card.id !== dropped.id
        );
        resolveAsSpell(plan);
        expect(failedAssertions(plan)).toHaveLength(2);
    });

    it("skips another player's Domain with a reason", () => {
        const plan = planSmokeTest([
            {
                op: "gainLife",
                player: "controller",
                amount: { domain: { of: "opponent" } },
            },
        ]);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.reason).toMatch(/Domain of a player other than/);
    });

    it("skips a Domain read beside a battlefield count the seeded lands would join", () => {
        const plan = planSmokeTest([
            {
                op: "gainLife",
                player: "controller",
                amount: { domain: { of: "controller" } },
            },
            {
                op: "draw",
                player: "controller",
                count: {
                    count: { zone: "battlefield", controller: "controller" },
                },
            },
        ]);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.reason).toMatch(/seeded basic lands/);
    });
});

// CR 608.2h — "twice the number of …": the count is read once at resolution
// and scaled by the count set's fixed `times` multiplier.
describe("a count set's times multiplier (CR 608.2h)", () => {
    const effects: EffectOp[] = [
        {
            op: "gainLife",
            player: "controller",
            amount: {
                count: {
                    zone: "graveyard",
                    controller: "controller",
                    times: 2,
                },
            },
        },
    ];

    function resolveAsSpell(plan: Extract<Plan, { kind: "run" }>): void {
        const id = "test-4204-times-spell";
        registerTokenDefinition({
            id,
            name: id,
            rarity: "common",
            manaCost: { W: 1 },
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
            targets: [],
        });
        resolveTopOfStack(plan.scenario.state);
    }

    it("predicts the seeded set size times the multiplier", () => {
        const plan = planSmokeTest(effects);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        // Seeded 3 cards in the caster's graveyard, ×2 → 6 life predicted.
        expect(plan.assertions[0].label).toContain("gainLife 6");
        resolveAsSpell(plan);
        expect(failedAssertions(plan)).toEqual([]);
    });
});

describe("a forced random pick moved to hand (CR 608.2c, CR 400.7)", () => {
    // Ghoulraiser's shape: "return a Zombie card at random from your graveyard
    // to your hand" — the pick, then the move.
    const pickThenMove = (
        pick: Partial<Extract<EffectOp, { op: "selectAtRandom" }>>,
        move: Partial<Extract<EffectOp, { op: "moveZone" }>> = {}
    ): EffectOp[] =>
        [
            {
                op: "selectAtRandom",
                zone: "graveyard",
                count: 1,
                bind: "$picked1",
                ...pick,
            },
            {
                op: "moveZone",
                cards: { ref: "$picked1" },
                player: "controller",
                from: "graveyard",
                to: "hand",
                ...move,
            },
        ] as EffectOp[];

    function resolveSpell(
        plan: Extract<Plan, { kind: "run" }>,
        effects: EffectOp[],
        id: string
    ): void {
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
            targets: [],
        });
        resolveTopOfStack(plan.scenario.state);
    }

    const graveyardOf = (plan: Extract<Plan, { kind: "run" }>) =>
        plan.scenario.state.players.find((p) => p.id === CASTER_ID)!.graveyard;

    it.each<[string, Partial<Extract<EffectOp, { op: "selectAtRandom" }>>]>([
        ["a subtype filter", { filter: { subtype: "Zombie" } }],
        ["a type OR-filter", { filter: { type: ["Instant", "Sorcery"] } }],
        ["no filter, two cards", { count: 2 }],
    ])(
        "with %s executes through resolution and its declared outcome holds",
        (name, pick) => {
            const effects = pickThenMove(pick);
            const plan = planSmokeTest(effects);
            if (plan.kind !== "run") throw new Error(plan.reason);
            expect(plan.assertions.map((a) => a.label)).toEqual([
                expect.stringMatching(/^moveZone returns/),
            ]);
            expect(failedAssertions(plan)).not.toEqual([]);
            resolveSpell(plan, effects, `gen-pick-${name.replace(/\W/g, "")}`);
            expect(failedAssertions(plan)).toEqual([]);
        }
    );

    it("seeds count + 1 matching cards, and a card the filter passes over", () => {
        const plan = planSmokeTest(
            pickThenMove({ count: 2, filter: { type: "Creature" } })
        );
        if (plan.kind !== "run") throw new Error(plan.reason);
        const pool = plan.scenario.randomPools?.["$picked1"];
        expect(pool?.ids).toHaveLength(3);
        expect(pool?.decoyId).toBeDefined();
        expect(graveyardOf(plan).map((c) => c.id)).toEqual([
            ...pool!.ids,
            pool!.decoyId,
        ]);
        const unfiltered = planSmokeTest(pickThenMove({}));
        if (unfiltered.kind !== "run") throw new Error(unfiltered.reason);
        expect(unfiltered.scenario.randomPools?.["$picked1"]?.decoyId).toBe(
            undefined
        );
    });

    it("a mover that sends the picks elsewhere fails the assertion", () => {
        const plan = planSmokeTest(pickThenMove({}));
        if (plan.kind !== "run") throw new Error(plan.reason);
        resolveSpell(
            plan,
            pickThenMove({}, { to: "exile" }),
            "gen-pick-wrong-zone"
        );
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    const PICK_SKIP = ["selectAtRandom", "randomness"];
    const MOVE_SKIP = ["moveZone", "unmodelled-object-or-zone"];
    it.each<[string, EffectOp[], string[][]]>([
        [
            "a pick from the hand",
            pickThenMove({ zone: "hand" }),
            [PICK_SKIP, MOVE_SKIP],
        ],
        [
            "a pick from an opponent's graveyard",
            pickThenMove({ zoneOwnerId: "opponent" }),
            [PICK_SKIP, MOVE_SKIP],
        ],
        [
            "a computed count",
            pickThenMove({ count: { X: true } }),
            [PICK_SKIP, ["selectAtRandom", "runtime-amount"], MOVE_SKIP],
        ],
        [
            "a filter on a characteristic the seeded card lacks",
            pickThenMove({ filter: { color: "B" } }),
            [PICK_SKIP, MOVE_SKIP],
        ],
        [
            "a move onto the battlefield",
            pickThenMove({}, { to: "battlefield", tapped: true }),
            [PICK_SKIP, MOVE_SKIP],
        ],
        [
            "a pick nothing moves",
            [
                pickThenMove({})[0]!,
                { op: "draw", player: "controller", count: 1 },
            ],
            [PICK_SKIP],
        ],
        [
            "a move of a binding no pick made",
            [pickThenMove({})[1]!],
            [MOVE_SKIP],
        ],
        [
            "a graveyard the same script discards into",
            [
                ...pickThenMove({}),
                { op: "discardAtRandom", player: "controller", count: 1 },
            ],
            [PICK_SKIP, MOVE_SKIP],
        ],
    ])("%s keeps the Ops' skips", (_name, effects, skips) => {
        const plan = planSmokeTest(effects);
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.skips.map((s) => [s.op?.op, s.code])).toEqual(skips);
    });

    it("a second pick in one script keeps the Op's skip", () => {
        const plan = planSmokeTest([
            ...pickThenMove({}),
            ...pickThenMove({}).map((op) =>
                JSON.parse(JSON.stringify(op).replace(/\$picked1/g, "$picked2"))
            ),
        ] as EffectOp[]);
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.skips.map((s) => [s.op?.op, s.code])).toEqual([
            PICK_SKIP,
            MOVE_SKIP,
        ]);
    });
});

describe("a discard pick answered by the canned run (CR 701.9a/b, CR 608.2d)", () => {
    // Mind Rot's shape: "Target player discards two cards." The affected player
    // chooses (CR 701.9b), and the discard moves what they chose.
    const pickThenDiscard = (
        player: unknown,
        count: number,
        choice: Record<string, unknown> = {},
        discard: Record<string, unknown> = {}
    ): EffectOp[] =>
        [
            {
                op: "choice",
                kind: "discard-hand",
                player,
                zone: "hand",
                count,
                prompt: "Discard a card.",
                bind: "$discard1",
                ...choice,
            },
            {
                op: "discard",
                player,
                cards: { ref: "$discard1" },
                ...discard,
            },
        ] as EffectOp[];

    function pushSpell(
        plan: Extract<Plan, { kind: "run" }>,
        effects: EffectOp[],
        id: string
    ): void {
        registerTokenDefinition({
            id,
            name: id,
            rarity: "common",
            manaCost: { B: 1 },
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
        });
    }

    const handOf = (plan: Extract<Plan, { kind: "run" }>, id: string) =>
        plan.scenario.state.players.find((p) => p.id === id)!.hand;

    it.each<[string, unknown, number, string]>([
        ["a targeted player, two cards", { target: 0 }, 2, OPPONENT_ID],
        ["the opponent, one card", "opponent", 1, OPPONENT_ID],
        ["the controller, one card", "controller", 1, CASTER_ID],
    ])(
        "with %s, seeds count + 1 cards and its chosen discard holds",
        (name, player, count, chooser) => {
            const effects = pickThenDiscard(player, count);
            const plan = planSmokeTest(effects);
            if (plan.kind !== "run") throw new Error(plan.reason);
            const answer = plan.scenario.choiceAnswers?.["$discard1"];
            expect(answer?.playerId).toBe(chooser);
            expect(answer?.candidateIds).toHaveLength(count + 1);
            expect(answer?.picks).toEqual(answer?.candidateIds.slice(1));
            expect(handOf(plan, chooser).map((c) => c.id)).toEqual(
                answer?.candidateIds
            );
            expect(plan.assertions.map((a) => a.label)).toEqual([
                expect.stringContaining(`hand ${count + 1}→1`),
            ]);
            pushSpell(plan, effects, `gen-discard-${name.replace(/\W/g, "")}`);
            resolveAnsweringChoices(plan.scenario.state, plan.scenario);
            expect(plan.scenario.state.pendingChoices).toBeUndefined();
            expect(failedAssertions(plan)).toEqual([]);
        }
    );

    // CR 121.1 then CR 701.9a — "draw a card, then discard a card" (a loot): the
    // answer names seeded fillers, so the drawn card is only ever kept, and the
    // two assertors each account for the other's delta.
    it.each<[string, string, (draw: EffectOp, rest: EffectOp[]) => EffectOp[]]>(
        [
            ["draw first", "discard-hand", (draw, rest) => [draw, ...rest]],
            ["draw last", "discard-hand", (draw, rest) => [...rest, draw]],
            [
                "draw first, the compiled choose-hand-card form",
                "choose-hand-card",
                (draw, rest) => [draw, ...rest],
            ],
        ]
    )("a loot runs and holds (%s)", (_name, kind, order) => {
        const draw: EffectOp = { op: "draw", player: "controller", count: 1 };
        const effects = order(draw, pickThenDiscard("controller", 1, { kind }));
        const plan = planSmokeTest(effects);
        if (plan.kind !== "run") throw new Error(plan.reason);
        pushSpell(plan, effects, `gen-loot-${_name.replace(/\W/g, "")}`);
        resolveAnsweringChoices(plan.scenario.state, plan.scenario);
        expect(plan.scenario.state.pendingChoices).toBeUndefined();
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("a loot whose draw never lands fails the draw assertion", () => {
        const draw: EffectOp = { op: "draw", player: "controller", count: 1 };
        const effects = [draw, ...pickThenDiscard("controller", 1)];
        const plan = planSmokeTest(effects);
        if (plan.kind !== "run") throw new Error(plan.reason);
        pushSpell(plan, effects.slice(1), "gen-loot-no-draw");
        resolveAnsweringChoices(plan.scenario.state, plan.scenario);
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    it("an unanswered pick leaves the resolution suspended and fails the assertion", () => {
        const effects = pickThenDiscard("opponent", 1);
        const plan = planSmokeTest(effects);
        if (plan.kind !== "run") throw new Error(plan.reason);
        pushSpell(plan, effects, "gen-discard-unanswered");
        resolveTopOfStack(plan.scenario.state);
        expect(plan.scenario.state.pendingChoices).toHaveLength(1);
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    it("a discard of the card left over, not the chosen one, fails the assertion", () => {
        const effects = pickThenDiscard("opponent", 1);
        const plan = planSmokeTest(effects);
        if (plan.kind !== "run") throw new Error(plan.reason);
        const answer = plan.scenario.choiceAnswers!["$discard1"]!;
        pushSpell(plan, effects, "gen-discard-other-card");
        resolveTopOfStack(plan.scenario.state);
        const head = plan.scenario.state.pendingChoices![0]!;
        applyPendingChoiceSubmit(plan.scenario.state, {
            playerId: head.playerId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: answer.candidateIds.filter(
                (id) => !answer.picks.includes(id)
            ),
        });
        expect(handOf(plan, OPPONENT_ID)).toHaveLength(1);
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    it.each<[string, EffectOp]>([
        [
            "the whole hand discarded",
            { op: "discard", player: "opponent" } as EffectOp,
        ],
        [
            "the chosen card exiled instead",
            {
                op: "moveZone",
                cards: { ref: "$discard1" },
                player: "opponent",
                from: "hand",
                to: "exile",
            } as EffectOp,
        ],
    ])("%s fails the assertion", (name, mover) => {
        const effects = pickThenDiscard("opponent", 1);
        const plan = planSmokeTest(effects);
        if (plan.kind !== "run") throw new Error(plan.reason);
        pushSpell(
            plan,
            [effects[0]!, mover],
            `gen-discard-${name.replace(/\W/g, "")}`
        );
        resolveAnsweringChoices(plan.scenario.state, plan.scenario);
        expect(plan.scenario.state.pendingChoices).toBeUndefined();
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    it("a runtime-ref chooser names the ref as what holds the discard, never the binding", () => {
        // Oppression's shape: "Whenever a player casts a spell, that player
        // discards a card."
        const plan = planSmokeTest(
            pickThenDiscard({ ref: "$event.caster" }, 1)
        );
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.skips.map((s) => [s.op?.op, s.code])).toEqual([
            ["choice", "suspends-for-input"],
            ["choice", "runtime-amount"],
            ["discard", "runtime-amount"],
        ]);
        expect(
            plan.skips.filter((s) => /consumes a choice binding/.test(s.reason))
        ).toEqual([]);
    });

    const CHOICE_SKIP = ["choice", "suspends-for-input"];
    const DISCARD_SKIP = ["discard", "choice-binding"];
    it.each<[string, EffectOp[], string[][]]>([
        [
            "a pick from another zone owner",
            pickThenDiscard("opponent", 1, { zoneOwnerId: "controller" }),
            [CHOICE_SKIP, DISCARD_SKIP],
        ],
        [
            "a ranged count",
            pickThenDiscard("opponent", 1, { count: { min: 0, max: 1 } }),
            [CHOICE_SKIP, DISCARD_SKIP],
        ],
        [
            "a filtered pick",
            pickThenDiscard("opponent", 1, { filter: { type: "Creature" } }),
            [CHOICE_SKIP, DISCARD_SKIP],
        ],
        [
            "a discard by another player",
            [
                pickThenDiscard("opponent", 1)[0]!,
                {
                    op: "discard",
                    player: "controller",
                    cards: { ref: "$discard1" },
                },
            ],
            [CHOICE_SKIP, DISCARD_SKIP],
        ],
        [
            "a pick nothing discards",
            [
                pickThenDiscard("opponent", 1)[0]!,
                { op: "draw", player: "controller", count: 1 },
            ],
            [CHOICE_SKIP],
        ],
        [
            "a whole-hand discard",
            [{ op: "discard", player: "opponent" }],
            [DISCARD_SKIP],
        ],
        [
            "a hand the same script also discards at random",
            [
                ...pickThenDiscard("opponent", 1),
                { op: "discardAtRandom", player: "opponent", count: 1 },
            ],
            [CHOICE_SKIP, DISCARD_SKIP],
        ],
        [
            "a second pick in one script",
            [
                ...pickThenDiscard("opponent", 1),
                ...pickThenDiscard("controller", 1).map((op) =>
                    JSON.parse(
                        JSON.stringify(op).replace(/\$discard1/g, "$discard2")
                    )
                ),
            ],
            [CHOICE_SKIP, DISCARD_SKIP],
        ],
    ])("%s keeps the Ops' skips", (_name, effects, skips) => {
        const plan = planSmokeTest(effects);
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.skips.map((s) => [s.op?.op, s.code])).toEqual(skips);
    });
});

describe("a permanent pick answered by the canned run (CR 608.2d)", () => {
    // Strategic Betrayal's shape: "Target opponent exiles a creature they
    // control." The affected player chooses while the effect applies
    // (CR 608.2d), and the forEach over the binding acts on what they chose.
    const pickThenAct = (
        player: unknown,
        count: number,
        body: Record<string, unknown> = {
            op: "exile",
            target: { ref: "$each" },
        },
        choice: Record<string, unknown> = {}
    ): EffectOp[] =>
        [
            {
                op: "choice",
                kind: "choose-permanents",
                player,
                zone: "battlefield",
                filter: { type: "Creature" },
                count,
                prompt: "Choose a creature you control.",
                bind: "$picked",
                ...choice,
            },
            {
                op: "forEach",
                select: { set: "bound", ref: "$picked" },
                effects: [body],
            },
        ] as EffectOp[];

    function pushSpell(
        plan: Extract<Plan, { kind: "run" }>,
        effects: EffectOp[],
        id: string
    ): void {
        registerTokenDefinition({
            id,
            name: id,
            rarity: "common",
            manaCost: { B: 1 },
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
        });
    }

    const boardOf = (plan: Extract<Plan, { kind: "run" }>, id: string) =>
        plan.scenario.state.players.find((p) => p.id === id)!.battlefield;

    const EXILE = { op: "exile", target: { ref: "$each" } };
    const DESTROY = { op: "destroy", target: { ref: "$each" } };
    const BOUNCE = { op: "moveZone", target: { ref: "$each" }, to: "hand" };

    // A permanent pick is not a hand discard: the controller's draw after it
    // still lands in full (the draw assertor subtracts only hand discards).
    it("a draw after a permanent pick by the same player still expects the full draw", () => {
        const effects = [
            ...pickThenAct("controller", 1, EXILE),
            { op: "draw", player: "controller", count: 1 },
        ] as EffectOp[];
        const plan = planSmokeTest(effects);
        if (plan.kind !== "run") throw new Error(plan.reason);
        pushSpell(plan, effects, "gen-pick-then-draw");
        resolveAnsweringChoices(plan.scenario.state, plan.scenario);
        expect(plan.scenario.state.pendingChoices).toBeUndefined();
        expect(failedAssertions(plan)).toEqual([]);
    });

    it.each<[string, unknown, number, Record<string, unknown>, string]>([
        ["a targeted player exiling one", { target: 0 }, 1, EXILE, OPPONENT_ID],
        ["the opponent destroying two", "opponent", 2, DESTROY, OPPONENT_ID],
        ["the controller bouncing one", "controller", 1, BOUNCE, CASTER_ID],
    ])(
        "with %s, seeds count + 1 permanents and the chosen ones move",
        (name, player, count, body, chooser) => {
            const effects = pickThenAct(player, count, body);
            const plan = planSmokeTest(effects);
            if (plan.kind !== "run") throw new Error(plan.reason);
            const answer = plan.scenario.choiceAnswers?.["$picked"];
            expect(answer?.playerId).toBe(chooser);
            expect(answer?.candidateIds).toHaveLength(count + 1);
            expect(answer?.picks).toEqual(answer?.candidateIds.slice(1));
            expect(boardOf(plan, chooser).map((c) => c.id)).toEqual(
                answer?.candidateIds
            );
            expect(plan.assertions).toHaveLength(1);
            pushSpell(plan, effects, `gen-pick-${name.replace(/\W/g, "")}`);
            resolveAnsweringChoices(plan.scenario.state, plan.scenario);
            expect(plan.scenario.state.pendingChoices).toBeUndefined();
            expect(failedAssertions(plan)).toEqual([]);
        }
    );

    it("acting on the permanent left over, not the chosen one, fails the assertion", () => {
        const effects = pickThenAct("opponent", 1);
        const plan = planSmokeTest(effects);
        if (plan.kind !== "run") throw new Error(plan.reason);
        const answer = plan.scenario.choiceAnswers!["$picked"]!;
        pushSpell(plan, effects, "gen-pick-other-permanent");
        resolveTopOfStack(plan.scenario.state);
        const head = plan.scenario.state.pendingChoices![0]!;
        applyPendingChoiceSubmit(plan.scenario.state, {
            playerId: head.playerId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: answer.candidateIds.filter(
                (id) => !answer.picks.includes(id)
            ),
        });
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    it("a body sending the picks to another zone fails the assertion", () => {
        const effects = pickThenAct("opponent", 1, EXILE);
        const plan = planSmokeTest(effects);
        if (plan.kind !== "run") throw new Error(plan.reason);
        pushSpell(
            plan,
            pickThenAct("opponent", 1, DESTROY),
            "gen-pick-wrong-zone"
        );
        resolveAnsweringChoices(plan.scenario.state, plan.scenario);
        expect(plan.scenario.state.pendingChoices).toBeUndefined();
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    // "Sacrifice any number of lands": a ranged pick of one permanent type,
    // whose picks a `sacrifice` of the binding puts into the graveyard
    // (CR 701.21a).
    const pickThenSacrifice: EffectOp[] = [
        {
            op: "choice",
            kind: "choose-permanents",
            player: "controller",
            zone: "battlefield",
            filter: { type: "Land" },
            count: { min: 0, max: Number.MAX_SAFE_INTEGER },
            prompt: "Sacrifice any number of lands.",
            bind: "$picked",
        } as EffectOp,
        { op: "sacrifice", permanents: { ref: "$picked" } } as EffectOp,
    ];

    it("a ranged land pick then a sacrifice of it seeds lands, and the chosen ones go to the graveyard", () => {
        const plan = planSmokeTest(pickThenSacrifice);
        if (plan.kind !== "run") throw new Error(plan.reason);
        const answer = plan.scenario.choiceAnswers!["$picked"]!;
        expect(answer.candidateIds).toHaveLength(answer.picks.length + 1);
        expect(
            boardOf(plan, CASTER_ID)
                .filter((c) => answer.candidateIds.includes(c.id))
                .every((c) => c.types.includes("Land"))
        ).toBe(true);
        pushSpell(plan, pickThenSacrifice, "gen-pick-sacrifice-lands");
        resolveAnsweringChoices(plan.scenario.state, plan.scenario);
        expect(plan.scenario.state.pendingChoices).toBeUndefined();
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("a sacrifice that spares the chosen lands fails the assertion", () => {
        const plan = planSmokeTest(pickThenSacrifice);
        if (plan.kind !== "run") throw new Error(plan.reason);
        pushSpell(plan, [pickThenSacrifice[0]!], "gen-pick-sacrifice-nothing");
        resolveAnsweringChoices(plan.scenario.state, plan.scenario);
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    // "Sacrifice a land. If you sacrifice an Island this way, …": the pick a
    // `sacrifice` binds, then an `if` on what it was as it left (CR 608.2h).
    const sacrificeThenAsk = (filter: unknown): EffectOp[] => [
        {
            op: "choice",
            kind: "sacrifice-permanents",
            player: "controller",
            zone: "battlefield",
            filter: { type: "Land" },
            count: 1,
            prompt: "Sacrifice a land.",
            bind: "$land",
        } as EffectOp,
        {
            op: "sacrifice",
            permanents: { ref: "$land" },
            bind: "$sacrificed",
        } as EffectOp,
        {
            op: "if",
            predicate: {
                boundMatchesFilter: { ref: "$sacrificed" },
                filter,
            },
            then: [
                { op: "dealDamage", amount: 3, to: { player: "controller" } },
            ],
        } as EffectOp,
    ];

    it("an `if` on the sacrificed pick's subtype runs in both worlds: a land of that subtype, and another", () => {
        const script = sacrificeThenAsk({ subtype: "Island" });
        const { plans, skipped } = planSmokeBranches(script);
        expect(skipped).toEqual([]);
        const lives = plans.map((plan, i) => {
            if (plan.kind !== "run") throw new Error(plan.reason);
            pushSpell(plan, script, `gen-sacrifice-ask-${i}`);
            resolveAnsweringChoices(plan.scenario.state, plan.scenario);
            expect(failedAssertions(plan)).toEqual([]);
            return plan.scenario.state.players[0].life;
        });
        expect(lives.sort()).toEqual([17, 20]);
    });

    it("an amount read off the sacrificed permanent keeps the script skipped", () => {
        const plan = planSmokeTest([
            ...sacrificeThenAsk({}).slice(0, 2),
            {
                op: "gainLife",
                player: "controller",
                amount: { ref: "$sacrificed.power" },
            } as EffectOp,
        ]);
        expect(plan.kind).toBe("skip");
    });

    it.each([
        ["no subtype named", { manaValueAtMost: 2 }],
        ["a subtype and more", { subtype: "Island", manaValueAtMost: 2 }],
    ])("a filter the run cannot decide keeps the `if` skipped: %s", (_, f) => {
        const { plans } = planSmokeBranches(sacrificeThenAsk(f));
        expect(plans.map((plan) => plan.kind)).toEqual(["skip"]);
    });

    // "You may sacrifice an artifact or creature. If you do, <body>": the
    // pick's filter names several types, any one of which admits a candidate,
    // and the `if` asks only whether the sacrifice took anything (CR 608.2c).
    const sacrificeIfYouDo = (type: unknown, more: object = {}): EffectOp[] => {
        const [choice, sacrifice, ask] = sacrificeThenAsk({});
        return [
            { ...choice, filter: { type, ...more } } as EffectOp,
            sacrifice!,
            ask!,
        ];
    };

    it.each<[string, unknown, object]>([
        ["one type", "Land", {}],
        ["a list of types", ["Artifact", "Creature"], {}],
        [
            "another of a list",
            ["Creature", "Artifact"],
            { excludeSource: true },
        ],
    ])(
        "an `if` asking only whether the pick was sacrificed runs its body: %s",
        (name, type, more) => {
            const script = sacrificeIfYouDo(type, more);
            const { plans, skipped } = planSmokeBranches(script);
            // The pick is always there to sacrifice, so only the untaken
            // `else` is reported — an op-covered skip, never card-dependent.
            expect(skipped.map((s) => s.reason)).toEqual([
                expect.stringMatching(/^else branch of if .*\$sacrificed/),
            ]);
            expect(plans).toHaveLength(1);
            const [plan] = plans;
            if (plan!.kind !== "run") throw new Error(plan!.reason);
            pushSpell(
                plan!,
                script,
                `gen-sacrifice-if-you-do-${name.replace(/\W/g, "")}`
            );
            resolveAnsweringChoices(plan!.scenario.state, plan!.scenario);
            expect(failedAssertions(plan!)).toEqual([]);
            expect(plan!.scenario.state.players[0].life).toBe(17);
        }
    );

    it("the same gate behind a costless `you may` plans the accepted run (CR 608.2d)", () => {
        const script = [
            {
                op: "mayPay",
                player: "controller",
                prompt: "Sacrifice an artifact or creature?",
                bind: "$may",
            },
            {
                op: "if",
                predicate: { binding: "$may" },
                then: sacrificeIfYouDo(["Artifact", "Creature"]),
            },
        ] as EffectOp[];
        const { plans, skipped } = planSmokeBranches(script);
        expect(skipped.map((s) => s.code)).toEqual([
            "runtime-branch",
            "runtime-branch",
        ]);
        expect(plans.map((plan) => plan.kind)).toEqual(["run"]);
        const [plan] = plans;
        if (plan!.kind !== "run") return;
        expect(plan!.scenario.mayPayAnswers).toEqual({ $may: true });
        pushSpell(plan!, script, "gen-sacrifice-if-you-do-may");
        resolveAnsweringChoices(plan!.scenario.state, plan!.scenario);
        expect(failedAssertions(plan!)).toEqual([]);
        expect(plan!.scenario.state.players[0].life).toBe(17);
    });

    it("where one plan cannot model the pick, the gate adds no runtime binding of its own", () => {
        // The single-scenario plan never takes the sacrifice's `bind`: the
        // sacrifice raises its own skip, and that skip decides the gate.
        const readsRef = (script: EffectOp[]) => {
            const plan = planSmokeTest(script);
            if (plan.kind !== "skip") throw new Error("expected a skip");
            return plan.skips
                .map((s) => s.reason)
                .filter((r) => r.includes('reads ref "$sacrificed"'));
        };
        expect(readsRef(sacrificeIfYouDo("Land"))).toEqual([]);
        // A filter, or an `else`, asks more than whether it happened.
        expect(readsRef(sacrificeThenAsk({ subtype: "Island" }))).toHaveLength(
            1
        );
        const [choice, sacrifice, ask] = sacrificeIfYouDo("Land");
        expect(
            readsRef([
                choice!,
                sacrifice!,
                {
                    ...ask!,
                    else: [{ op: "draw", player: "controller", count: 1 }],
                },
            ] as EffectOp[])
        ).toHaveLength(1);
    });

    it("a sacrificed pick that never left the battlefield fails the assertions", () => {
        const script = sacrificeIfYouDo("Land");
        const [plan] = planSmokeBranches(script).plans;
        if (plan!.kind !== "run") throw new Error(plan!.reason);
        pushSpell(plan!, [script[0]!], "gen-sacrifice-if-you-do-nothing");
        resolveAnsweringChoices(plan!.scenario.state, plan!.scenario);
        expect(failedAssertions(plan!).length).toBeGreaterThan(0);
    });

    const CHOICE_SKIP = ["choice", "suspends-for-input"];
    const FOR_EACH_SKIP = ["forEach", "source-or-each-subject"];
    it.each<[string, EffectOp[], string[][]]>([
        [
            "a pick over every controller's permanents",
            pickThenAct("opponent", 1, EXILE, { allControllers: true }),
            [CHOICE_SKIP, FOR_EACH_SKIP],
        ],
        [
            "a pick filtered by subtype",
            pickThenAct("opponent", 1, EXILE, {
                filter: { type: "Land", subtype: "Forest" },
            }),
            [CHOICE_SKIP, FOR_EACH_SKIP],
        ],
        [
            "a range whose minimum exceeds what the run answers",
            pickThenAct("opponent", 1, EXILE, { count: { min: 3, max: 5 } }),
            [CHOICE_SKIP, FOR_EACH_SKIP],
        ],
        [
            "a pick nothing acts on",
            [pickThenAct("opponent", 1)[0]!],
            [CHOICE_SKIP],
        ],
        [
            "a pick beside a permanent target slot",
            [
                ...pickThenAct("opponent", 1),
                { op: "destroy", target: { target: 0 } } as EffectOp,
            ],
            [CHOICE_SKIP, FOR_EACH_SKIP],
        ],
    ])("%s keeps the Op's skip", (_name, effects, expected) => {
        const plan = planSmokeTest(effects);
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(
            plan.skips
                .filter((s) => s.op?.op === "choice" || s.op?.op === "forEach")
                .map((s) => [s.op?.op, s.code])
        ).toEqual(expected);
    });
});

describe("a whole graveyard exiled (CR 406.2)", () => {
    const exileGraveyard = (player: unknown): EffectOp =>
        ({
            op: "moveZone",
            player,
            from: "graveyard",
            to: "exile",
        }) as EffectOp;

    function pushSpell(
        plan: Extract<Plan, { kind: "run" }>,
        effects: EffectOp[],
        id: string
    ): void {
        registerTokenDefinition({
            id,
            name: id,
            rarity: "common",
            manaCost: { B: 1 },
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
        });
    }

    it.each<[string, unknown, string]>([
        ["a targeted player", { target: 0 }, OPPONENT_ID],
        ["the opponent", "opponent", OPPONENT_ID],
        ["the controller", "controller", CASTER_ID],
    ])(
        "of %s, seeds the graveyard and every card reaches exile",
        (name, player, owner) => {
            const effects = [exileGraveyard(player)];
            const plan = planSmokeTest(effects);
            if (plan.kind !== "run") throw new Error(plan.reason);
            const seeded = plan.scenario.exiledGraveyards?.[owner];
            expect(seeded).toHaveLength(2);
            expect(
                plan.scenario.state.players
                    .find((p) => p.id === owner)!
                    .graveyard.map((c) => c.id)
            ).toEqual(seeded);
            pushSpell(plan, effects, `gen-gy-exile-${name.replace(/\W/g, "")}`);
            resolveTopOfStack(plan.scenario.state);
            expect(failedAssertions(plan)).toEqual([]);
        }
    );

    it("a graveyard returned to hand instead fails the assertion", () => {
        const plan = planSmokeTest([exileGraveyard("opponent")]);
        if (plan.kind !== "run") throw new Error(plan.reason);
        pushSpell(
            plan,
            [
                {
                    op: "moveZone",
                    player: "opponent",
                    from: "graveyard",
                    to: "hand",
                } as EffectOp,
            ],
            "gen-gy-exile-to-hand"
        );
        resolveTopOfStack(plan.scenario.state);
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    it("beside a destroyed pick of the same player, keeps the Op's skip", () => {
        const plan = planSmokeTest([
            {
                op: "choice",
                kind: "choose-permanents",
                player: "opponent",
                zone: "battlefield",
                filter: { type: "Creature" },
                count: 1,
                prompt: "Destroy a creature you control.",
                bind: "$doomed",
            },
            {
                op: "forEach",
                select: { set: "bound", ref: "$doomed" },
                effects: [{ op: "destroy", target: { ref: "$each" } }],
            },
            exileGraveyard("opponent"),
        ] as EffectOp[]);
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.skips.map((s) => s.code)).toContain(
            "unmodelled-object-or-zone"
        );
    });

    it("beside a random discard into the same graveyard, keeps the Op's skip", () => {
        const plan = planSmokeTest([
            { op: "discardAtRandom", player: "opponent", count: 1 } as EffectOp,
            exileGraveyard("opponent"),
        ]);
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.skips.map((s) => s.code)).toContain(
            "unmodelled-object-or-zone"
        );
    });

    it("the pick and the graveyard exile run together (Strategic Betrayal)", () => {
        const effects = [
            {
                op: "choice",
                kind: "choose-permanents",
                player: { target: 0 },
                zone: "battlefield",
                filter: { type: "Creature" },
                count: 1,
                prompt: "Exile a creature you control.",
                bind: "$betrayed",
            },
            {
                op: "forEach",
                select: { set: "bound", ref: "$betrayed" },
                effects: [{ op: "exile", target: { ref: "$each" } }],
            },
            exileGraveyard({ target: 0 }),
        ] as EffectOp[];
        const plan = planSmokeTest(effects);
        if (plan.kind !== "run") throw new Error(plan.reason);
        expect(plan.assertions).toHaveLength(2);
        pushSpell(plan, effects, "gen-pick-and-gy-exile");
        resolveAnsweringChoices(plan.scenario.state, plan.scenario);
        expect(plan.scenario.state.pendingChoices).toBeUndefined();
        expect(failedAssertions(plan)).toEqual([]);
    });
});

/** Resolves `effects` as a TRIGGERED ability carrying the plan's firing event —
 *  the shape the catalogue sweep pushes for a plan with a `triggerEvent`: the
 *  interpreter reads `$event` refs off the stack item's `triggerEvent`. */
function resolveAsTrigger(
    plan: Extract<Plan, { kind: "run" }>,
    effects: EffectOp[],
    hostId: string
): void {
    const event = plan.scenario.triggerEvent!;
    registerTokenDefinition({
        id: hostId,
        name: hostId,
        rarity: "common",
        manaCost: { W: 1 },
        types: ["Enchantment"],
        triggeredAbilities: [
            {
                id: `${hostId}-tr`,
                oracleText: "smoke",
                event: event.type,
                matches: () => true,
                effects,
            },
        ],
    });
    const source = makeInstance(hostId, {
        id: `${hostId}-src`,
        controllerId: CASTER_ID,
        ownerId: CASTER_ID,
        zone: "battlefield",
    });
    plan.scenario.state.players
        .find((p) => p.id === CASTER_ID)!
        .battlefield.push(source);
    plan.scenario.state.stack.push({
        ...source,
        zone: "stack",
        castById: CASTER_ID,
        triggeredAbilityId: `${hostId}-tr`,
        triggerSourceId: source.id,
        triggerEvent: event,
        targets: plan.scenario.targets,
    });
    resolveAnsweringChoices(plan.scenario.state, plan.scenario);
}

describe("$event object subjects — the object a trigger's firing event names (ADR 0049)", () => {
    const counterOnCombatant: EffectOp[] = [
        {
            op: "counters",
            action: "add",
            counter: "+1/+1",
            target: { ref: "$event.combatant" },
            count: 1,
        },
    ];
    const triggeredOn = (event: GameEventType | GameEventType[]) =>
        abilityHost({ types: ["Enchantment"] }, true, false, event);

    // CR 508.3a — "whenever a creature you control attacks, put a +1/+1
    // counter on it"; CR 509.3a — the blocker twin of the same field.
    it.each<[string, GameEventType | GameEventType[]]>([
        ["an attack trigger", "ATTACKERS_DECLARED"],
        ["a block trigger", "BLOCKER_DECLARED"],
        [
            "an attacks-or-blocks trigger",
            ["ATTACKERS_DECLARED", "BLOCKER_DECLARED"],
        ],
    ])(
        "%s's counter on the event's creature executes and its outcome holds",
        (name, event) => {
            const plan = planSmokeTest(counterOnCombatant, triggeredOn(event));
            expect(plan.kind).toBe("run");
            if (plan.kind !== "run") return;
            expect(plan.scenario.eventSubject?.permanentId).toBe(
                EVENT_SUBJECT_PERMANENT_ID
            );
            const subject = plan.scenario.state.players
                .find((p) => p.id === CASTER_ID)!
                .battlefield.find((c) => c.id === EVENT_SUBJECT_PERMANENT_ID);
            expect(subject).toBeDefined();
            // Unresolved, the counter is missing — a green below is the Op's.
            expect(failedAssertions(plan)).not.toEqual([]);
            resolveAsTrigger(
                plan,
                counterOnCombatant,
                `gen-test-event-${name.replace(/\W+/g, "-")}`
            );
            expect(failedAssertions(plan)).toEqual([]);
        }
    );

    // CR 509.1h + CR 208.1 + CR 120.1 — "whenever a creature you control
    // attacks and isn't blocked, … have it deal damage equal to its power":
    // the event's creature is the dealer and its live power the amount
    // (`ATTACKER_UNBLOCKED.combatantPower`), one firing event for both reads.
    it("an unblocked trigger's damage from the event's creature, equal to its power, executes and holds", () => {
        const bite: EffectOp[] = [
            {
                op: "dealDamage",
                amount: { ref: "$event.combatantPower" },
                to: { target: 0 },
                source: { ref: "$event.combatant" },
            },
        ];
        const plan = planSmokeTest(bite, triggeredOn("ATTACKER_UNBLOCKED"));
        expect(plan.kind === "skip" ? plan.skips : []).toEqual([]);
        if (plan.kind !== "run") return;
        expect(plan.scenario.eventSubject?.permanentId).toBe(
            EVENT_SUBJECT_PERMANENT_ID
        );
        expect(plan.scenario.eventAmount).toEqual({
            ref: "$event.combatantPower",
            amount: FILLER_CARD_DEFINITION.power,
        });
        expect(failedAssertions(plan)).not.toEqual([]);
        resolveAsTrigger(plan, bite, "gen-test-event-unblocked-bite");
        expect(failedAssertions(plan)).toEqual([]);
    });

    // CR 603.2 + CR 120.3 — "when another creature enters, sacrifice this
    // creature. If you do, this creature deals 4 damage to that creature":
    // the entering permanent the firing event names is the damage's recipient.
    it("an enters trigger's damage to the entering creature executes and holds", () => {
        const scout: EffectOp[] = [
            {
                op: "sacrifice",
                target: { ref: "$source" },
                bind: "$sacrificed1",
            },
            {
                op: "if",
                predicate: {
                    boundMatchesFilter: { ref: "$sacrificed1" },
                    filter: {},
                },
                then: [
                    {
                        op: "dealDamage",
                        amount: 4,
                        to: { ref: "$event.instanceId" },
                    },
                ],
            },
        ] as EffectOp[];
        const plan = planSmokeTest(
            scout,
            abilityHost(
                { types: ["Creature"], power: 2, toughness: 4 },
                true,
                false,
                "PERMANENT_ENTERED"
            )
        );
        expect(plan.kind === "skip" ? plan.skips : []).toEqual([]);
        if (plan.kind !== "run") return;
        expect(plan.scenario.eventSubject?.permanentId).toBe(
            EVENT_SUBJECT_PERMANENT_ID
        );
        expect(failedAssertions(plan)).not.toEqual([]);
        // The trigger goes on the stack under the seeded source's id, which
        // is what `$source` binds to and the sacrifice moves (CR 113.7).
        const hostId = "gen-test-event-enters-damage";
        registerTokenDefinition({
            id: hostId,
            name: hostId,
            rarity: "common",
            manaCost: { R: 1 },
            types: ["Creature"],
            power: 2,
            toughness: 4,
            triggeredAbilities: [
                {
                    id: `${hostId}-tr`,
                    oracleText: "smoke",
                    event: "PERMANENT_ENTERED",
                    matches: () => true,
                    effects: scout,
                },
            ],
        });
        const sourceId = plan.scenario.sourcePermanentId!;
        plan.scenario.state.stack.push({
            ...makeInstance(hostId, {
                id: sourceId,
                controllerId: CASTER_ID,
                ownerId: CASTER_ID,
                zone: "stack",
            }),
            castById: CASTER_ID,
            triggeredAbilityId: `${hostId}-tr`,
            triggerSourceId: sourceId,
            triggerEvent: plan.scenario.triggerEvent!,
            targets: plan.scenario.targets,
        });
        resolveAnsweringChoices(plan.scenario.state, plan.scenario);
        expect(failedAssertions(plan)).toEqual([]);
        const subject = plan.scenario.state.players
            .find((p) => p.id === CASTER_ID)!
            .battlefield.find((c) => c.id === EVENT_SUBJECT_PERMANENT_ID);
        expect(subject?.damageMarked).toBe(4);
    });

    // CR 509.3d + CR 613.1f — "whenever this creature blocks or becomes
    // blocked by a creature, that creature loses first strike until end of
    // turn": the firing pair names the seeded source and the event subject,
    // and "that creature" is whichever of the two is not the source.
    it("a block-pair trigger's keyword loss on the other combatant executes and holds", () => {
        const champion: EffectOp[] = [
            {
                op: "loseAbility",
                target: { ref: "$event.otherCombatant" },
                ability: "first strike",
                duration: { phase: "end-of-turn" },
            },
        ];
        const plan = planSmokeTest(
            champion,
            abilityHost(
                {
                    types: ["Creature"],
                    power: 3,
                    toughness: 3,
                    staticAbilities: ["first strike"],
                },
                true,
                false,
                "BLOCKERS_CONFIRMED"
            )
        );
        expect(plan.kind === "skip" ? plan.skips : []).toEqual([]);
        if (plan.kind !== "run") return;
        expect(plan.scenario.eventSubject?.permanentId).toBe(
            EVENT_SUBJECT_PERMANENT_ID
        );
        const sourceId = plan.scenario.sourcePermanentId!;
        expect(plan.scenario.triggerEvent).toMatchObject({
            type: "BLOCKERS_CONFIRMED",
            attackerId: sourceId,
            blockerId: EVENT_SUBJECT_PERMANENT_ID,
        });
        // The subject carries the keyword, so its loss is observable.
        expect(failedAssertions(plan)).not.toEqual([]);
        const hostId = "gen-test-event-block-pair-lose";
        registerTokenDefinition({
            id: hostId,
            name: hostId,
            rarity: "common",
            manaCost: { R: 1 },
            types: ["Creature"],
            power: 3,
            toughness: 3,
            triggeredAbilities: [
                {
                    id: `${hostId}-tr`,
                    oracleText: "smoke",
                    event: "BLOCKERS_CONFIRMED",
                    matches: () => true,
                    effects: champion,
                },
            ],
        });
        // The trigger goes on the stack under the seeded source's id, the
        // id the pair complement is read against.
        plan.scenario.state.stack.push({
            ...makeInstance(hostId, {
                id: sourceId,
                controllerId: CASTER_ID,
                ownerId: CASTER_ID,
                zone: "stack",
            }),
            castById: CASTER_ID,
            triggeredAbilityId: `${hostId}-tr`,
            triggerSourceId: sourceId,
            triggerEvent: plan.scenario.triggerEvent!,
            targets: plan.scenario.targets,
        });
        resolveAnsweringChoices(plan.scenario.state, plan.scenario);
        expect(failedAssertions(plan)).toEqual([]);
    });

    // CR 509.3d + CR 701.8a — "whenever this creature becomes blocked by a
    // creature, destroy that creature": the pair's other member is the
    // seeded subject, moved to its owner's graveyard.
    it("a block-pair trigger's destroy of the other combatant executes and holds", () => {
        const basilisk: EffectOp[] = [
            { op: "destroy", target: { ref: "$event.otherCombatant" } },
        ];
        const plan = planSmokeTest(
            basilisk,
            abilityHost(
                { types: ["Creature"], power: 2, toughness: 4 },
                true,
                false,
                "BLOCKERS_CONFIRMED"
            )
        );
        expect(plan.kind === "skip" ? plan.skips : []).toEqual([]);
        if (plan.kind !== "run") return;
        expect(plan.scenario.eventSubject?.permanentId).toBe(
            EVENT_SUBJECT_PERMANENT_ID
        );
        const sourceId = plan.scenario.sourcePermanentId!;
        expect(plan.scenario.triggerEvent).toMatchObject({
            type: "BLOCKERS_CONFIRMED",
            attackerId: sourceId,
            blockerId: EVENT_SUBJECT_PERMANENT_ID,
        });
        // Before resolution the subject is still on the battlefield.
        expect(failedAssertions(plan)).not.toEqual([]);
        const hostId = "gen-test-event-block-pair-destroy";
        registerTokenDefinition({
            id: hostId,
            name: hostId,
            rarity: "common",
            manaCost: { G: 1 },
            types: ["Creature"],
            power: 2,
            toughness: 4,
            triggeredAbilities: [
                {
                    id: `${hostId}-tr`,
                    oracleText: "smoke",
                    event: "BLOCKERS_CONFIRMED",
                    matches: () => true,
                    effects: basilisk,
                },
            ],
        });
        plan.scenario.state.stack.push({
            ...makeInstance(hostId, {
                id: sourceId,
                controllerId: CASTER_ID,
                ownerId: CASTER_ID,
                zone: "stack",
            }),
            castById: CASTER_ID,
            triggeredAbilityId: `${hostId}-tr`,
            triggerSourceId: sourceId,
            triggerEvent: plan.scenario.triggerEvent!,
            targets: plan.scenario.targets,
        });
        resolveAnsweringChoices(plan.scenario.state, plan.scenario);
        expect(failedAssertions(plan)).toEqual([]);
        // The seeded source is the pair's other member, not the destroyed one.
        expect(
            plan.scenario.state.players
                .flatMap((p) => p.battlefield)
                .some((c) => c.id === sourceId)
        ).toBe(true);
    });

    it.each<[string, ReturnType<typeof abilityHost>]>([
        // An activated ability's item carries no firing event to read.
        [
            "an activated host",
            abilityHost({ types: ["Enchantment"] }, true, true),
        ],
        // No builder names an object for this event's `combatant`.
        [
            "a trigger with no builder for the field",
            triggeredOn("CREATURE_DIED"),
        ],
    ])("%s keeps the $event subject a card-dependent skip", (_name, host) => {
        const plan = planSmokeTest(counterOnCombatant, host);
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.skips.map((s) => s.code)).toEqual([
            "source-or-each-subject",
        ]);
        expect(SMOKE_SKIP_CLASS["source-or-each-subject"]).toBe(
            "card-dependent"
        );
    });

    it("a count set beside the event subject is a skip, not a guess", () => {
        const plan = planSmokeTest(
            [
                ...counterOnCombatant,
                {
                    op: "gainLife",
                    player: "controller",
                    amount: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                            filter: { type: "Creature" },
                        },
                    },
                },
            ] as EffectOp[],
            triggeredOn("ATTACKERS_DECLARED")
        );
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.skips.map((s) => s.code)).toEqual(["runtime-amount"]);
        expect(plan.reason).toMatch(/seeded \$event\.combatant permanent/);
    });
});

describe("$event number amounts — the magnitude a trigger's firing event carries (CR 120.3, ADR 0049)", () => {
    const loseThatMuch: EffectOp[] = [
        {
            op: "loseLife",
            player: "controller",
            amount: { ref: "$event.amount" },
        },
    ];
    const dealThatMuch: EffectOp[] = [
        {
            op: "dealDamage",
            amount: { ref: "$event.amount" },
            to: { target: 0 },
        },
    ];
    const damageTakenHost = (onBattlefield = true) =>
        abilityHost(
            { types: ["Creature"], subtypes: ["Dog"], power: 2, toughness: 2 },
            onBattlefield,
            false,
            "DAMAGE_DEALT"
        );

    // CR 120.3 — "whenever this creature is dealt damage, you lose that much
    // life" / "it deals that much damage to any target".
    it.each<[string, EffectOp[]]>([
        ["lose that much life", loseThatMuch],
        ["deal that much damage", dealThatMuch],
    ])(
        "%s reads the seeded event's amount and its outcome holds",
        (name, effects) => {
            const plan = planSmokeTest(effects, damageTakenHost());
            expect(plan.kind).toBe("run");
            if (plan.kind !== "run") return;
            const event = plan.scenario.triggerEvent;
            expect(event?.type).toBe("DAMAGE_DEALT");
            const amount = event?.type === "DAMAGE_DEALT" ? event.amount : 0;
            expect(plan.scenario.eventAmount).toEqual({
                ref: "$event.amount",
                amount,
            });
            expect(plan.assertions.map((a) => a.label).join(" ")).toContain(
                String(amount)
            );
            // Unresolved, no life moved — a green below is the Op's.
            expect(failedAssertions(plan)).not.toEqual([]);
            resolveAsTrigger(
                plan,
                effects,
                `gen-test-event-amount-${name.replace(/\W+/g, "-")}`
            );
            expect(failedAssertions(plan)).toEqual([]);
        }
    );

    it.each<[string, ReturnType<typeof abilityHost>]>([
        // An activated ability's item carries no firing event to read.
        ["an activated host", abilityHost({ types: ["Creature"] }, true, true)],
        // No builder carries a number in this event's `amount`.
        [
            "a trigger with no builder for the field",
            abilityHost({ types: ["Creature"] }, true, false, "CREATURE_DIED"),
        ],
    ])("%s keeps the $event amount a card-dependent skip", (_name, host) => {
        const plan = planSmokeTest(loseThatMuch, host);
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.reason).toBe(
            'numeric ref "$event.amount" — amount depends on a runtime snapshot'
        );
    });

    // CR 122.6 — "whenever you put one or more +1/+1 counters on a creature
    // you control, ~ deals that much damage to target opponent": the number
    // the counter event carries.
    it("deal damage equal to the counters a seeded counter event added", () => {
        const effects: EffectOp[] = [
            {
                op: "dealDamage",
                amount: { ref: "$event.added" },
                to: { player: { target: 0 } },
            },
        ];
        const host = abilityHost(
            {
                types: ["Creature"],
                subtypes: ["Human"],
                power: 4,
                toughness: 2,
            },
            true,
            false,
            "COUNTER_ADDED"
        );
        const plan = planSmokeTest(effects, host);
        if (plan.kind !== "run")
            throw new Error(`expected a run: ${plan.reason}`);
        const event = plan.scenario.triggerEvent;
        expect(event?.type).toBe("COUNTER_ADDED");
        const added = event?.type === "COUNTER_ADDED" ? event.added : 0;
        expect(plan.scenario.eventAmount).toEqual({
            ref: "$event.added",
            amount: added,
        });
        expect(failedAssertions(plan)).not.toEqual([]);
        resolveAsTrigger(plan, effects, "gen-test-event-amount-counters-added");
        expect(failedAssertions(plan)).toEqual([]);
    });

    // The magnitude is fixed when the damage is dealt: a creature the damage
    // killed still has its trigger read "that much" off the event.
    it("a host gone by resolution still reads the event's amount", () => {
        const plan = planSmokeTest(loseThatMuch, damageTakenHost(false));
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(plan.scenario.sourcePermanentId).toBeUndefined();
        resolveAsTrigger(plan, loseThatMuch, "gen-test-event-amount-departed");
        expect(failedAssertions(plan)).toEqual([]);
    });
});

describe("$event player fields — the player a trigger's firing event names (ADR 0049)", () => {
    const caster = { ref: "$event.caster" } as const;
    const damaged = { ref: "$event.damagedPlayer" } as const;
    const castHost = abilityHost(
        { types: ["Enchantment"] },
        true,
        false,
        "SPELL_CAST"
    );
    const damageHost = abilityHost(
        { types: ["Creature"], subtypes: ["Snake"], power: 1, toughness: 2 },
        true,
        false,
        "DAMAGE_DEALT"
    );

    // CR 601.2i — "whenever an opponent casts a spell, that player …";
    // CR 120.3 — "whenever ~ deals damage to a player, that player …";
    // CR 102.2 — "each of that player's opponents" is the other seat.
    it.each<[string, EffectOp[], ReturnType<typeof abilityHost>, string]>([
        [
            "the caster draws",
            [{ op: "draw", player: caster, count: 7 }],
            castHost,
            OPPONENT_ID,
        ],
        [
            "the caster loses life",
            [{ op: "loseLife", player: caster, amount: 1 }],
            castHost,
            OPPONENT_ID,
        ],
        // CR 701.17a — "that player mills two cards".
        [
            "the caster mills",
            [{ op: "mill", player: caster, count: 2 }],
            castHost,
            OPPONENT_ID,
        ],
        [
            "the caster's opponent draws",
            [{ op: "draw", player: { opponentOf: caster }, count: 3 }],
            castHost,
            CASTER_ID,
        ],
        [
            "the caster discards a card of their choice",
            [
                {
                    op: "choice",
                    kind: "discard-hand",
                    player: caster,
                    zone: "hand",
                    count: 1,
                    prompt: "Discard a card.",
                    bind: "$discard1",
                },
                { op: "discard", player: caster, cards: { ref: "$discard1" } },
            ] as EffectOp[],
            castHost,
            OPPONENT_ID,
        ],
        // CR 111.2 — "that player creates a token": the token enters under
        // the caster's control, not the trigger controller's.
        [
            "the caster creates a token",
            [
                {
                    op: "createToken",
                    controller: caster,
                    token: {
                        name: "Reflection",
                        types: ["Creature"],
                        subtypes: ["Reflection"],
                        power: 1,
                        toughness: 1,
                    },
                },
            ],
            castHost,
            OPPONENT_ID,
        ],
        // CR 202.3 — one seeded cast event names the caster AND carries the
        // spell's mana value, so a body reading both runs on it.
        [
            "the caster creates tokens counted by the spell's mana value",
            [
                {
                    op: "createToken",
                    controller: caster,
                    count: { ref: "$event.spellManaValue" },
                    token: {
                        name: "Reflection",
                        types: ["Creature"],
                        subtypes: ["Reflection"],
                        power: 1,
                        toughness: 1,
                    },
                },
            ],
            castHost,
            OPPONENT_ID,
        ],
        [
            "the damaged player gets poison counters",
            [
                {
                    op: "addPlayerCounter",
                    player: damaged,
                    counter: "poison",
                    amount: 2,
                },
            ],
            damageHost,
            OPPONENT_ID,
        ],
        [
            "the damaged player loses life",
            [{ op: "loseLife", player: damaged, amount: 2 }],
            damageHost,
            OPPONENT_ID,
        ],
    ])(
        "%s: the seeded event names the player and the outcome holds",
        (name, effects, host, recipient) => {
            const plan = planSmokeTest(effects, host);
            if (plan.kind !== "run")
                throw new Error(`expected a run, got skip: ${plan.reason}`);
            expect(plan.scenario.eventPlayer?.playerId).toBe(OPPONENT_ID);
            expect(plan.assertions.map((a) => a.label).join(" ")).toContain(
                recipient
            );
            // Unresolved, nothing moved — a green below is the Op's.
            expect(failedAssertions(plan)).not.toEqual([]);
            resolveAsTrigger(
                plan,
                effects,
                `gen-test-event-player-${name.replace(/\W+/g, "-")}`
            );
            expect(failedAssertions(plan)).toEqual([]);
        }
    );

    const drawForCaster: EffectOp[] = [
        { op: "draw", player: caster, count: 1 },
    ];
    const SNAPSHOT_REASON =
        "player parameter is a ref — recipient depends on a runtime snapshot";

    it.each<[string, ReturnType<typeof abilityHost>]>([
        // An activated ability's item carries no firing event to read.
        [
            "an activated host",
            abilityHost({ types: ["Enchantment"] }, true, true),
        ],
        // No builder names a caster for this event type.
        [
            "a trigger with no builder for the field",
            abilityHost(
                { types: ["Enchantment"] },
                true,
                false,
                "CREATURE_DIED"
            ),
        ],
    ])("%s keeps the $event player a card-dependent skip", (_name, host) => {
        const plan = planSmokeTest(drawForCaster, host);
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.reason).toBe(SNAPSHOT_REASON);
        expect(SMOKE_SKIP_CLASS["runtime-amount"]).toBe("card-dependent");
    });

    // "Look at that player's hand": an op-covered Op's player
    // argument the seeded firing event names is a seat of the canned
    // scenario, not a card-dependent runtime binding. With no builder for the
    // field, it stays one.
    const lookAtDamaged: EffectOp[] = [{ op: "lookHand", player: damaged }];
    it("an op-covered Op's $event player the seeded event names is op-covered only", () => {
        const plan = planSmokeTest(lookAtDamaged, damageHost);
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.skips.map((s) => s.code)).toEqual(["visibility-only"]);
    });

    it("an op-covered Op's $event player with no builder stays card-dependent", () => {
        const plan = planSmokeTest(
            lookAtDamaged,
            abilityHost({ types: ["Creature"] }, true, true)
        );
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.skips.map((s) => s.code)).toContain("runtime-amount");
    });

    // "Whenever a creature you control enters, that creature explores": an
    // op-covered Op's object argument the seeded firing event names is a
    // seat of the canned scenario too. With no builder for the field, it
    // stays a card-dependent runtime binding.
    const exploreEntered: EffectOp[] = [
        { op: "explore", target: { ref: "$event.instanceId" } },
    ];
    it("an op-covered Op's $event object the seeded event names is op-covered only", () => {
        const plan = planSmokeTest(
            exploreEntered,
            abilityHost(
                { types: ["Creature"] },
                true,
                false,
                "PERMANENT_ENTERED"
            )
        );
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.skips.map((s) => s.code)).toEqual(["suspends-for-input"]);
    });

    it("an op-covered Op's $event object with no builder stays card-dependent", () => {
        const plan = planSmokeTest(
            exploreEntered,
            abilityHost({ types: ["Creature"] }, true, false, "CREATURE_DIED")
        );
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.skips.map((s) => s.code)).toContain("runtime-amount");
    });

    it("two different $event player fields are a skip, not a guess", () => {
        const plan = planSmokeTest(
            [
                ...drawForCaster,
                { op: "loseLife", player: damaged, amount: 1 },
            ] as EffectOp[],
            abilityHost({ types: ["Enchantment"] }, true, false, [
                "SPELL_CAST",
                "DAMAGE_DEALT",
            ])
        );
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.reason).toMatch(
            /players read two different \$event fields/
        );
    });

    it("an $event player beside an $event amount is a skip — one firing event carries one", () => {
        const plan = planSmokeTest(
            [
                { op: "loseLife", player: damaged, amount: 1 },
                {
                    op: "gainLife",
                    player: "controller",
                    amount: { ref: "$event.amount" },
                },
            ] as EffectOp[],
            damageHost
        );
        if (plan.kind !== "skip") throw new Error("expected a skip");
        expect(plan.reason).toMatch(
            /reads both \$event\.damagedPlayer and \$event\.amount/
        );
    });
});

/** Resolves a spell-site plan whose announced slot may be a graveyard card:
 *  the synthetic host announces a requirement of the slot's kind. */
function resolveSlotPlan(
    plan: Extract<Plan, { kind: "run" }>,
    effects: EffectOp[],
    id: string
): void {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { R: 1 },
        types: ["Sorcery"],
        effects,
        targetRequirement:
            plan.scenario.targetKind === "graveyard-card"
                ? { type: "card", count: 1, zone: "graveyard" }
                : { type: "any", count: 1 },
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
    resolveTopOfStack(plan.scenario.state);
}

describe("announced-slot moveZone (CR 400.7, issue #11077)", () => {
    const move = (fields: Record<string, unknown>): EffectOp[] => [
        { op: "moveZone", target: { target: 0 }, ...fields } as EffectOp,
    ];

    it("reads the slot's zone off the host's requirement — battlefield unless it names a graveyard", () => {
        expect(announcedSlotZone(undefined)).toBeUndefined();
        expect(announcedSlotZone({ type: "Creature" })).toBe("battlefield");
        expect(announcedSlotZone({ type: "spell-or-permanent" })).toBe(
            "battlefield"
        );
        expect(announcedSlotZone({ type: "card", zone: "graveyard" })).toBe(
            "graveyard"
        );
    });

    it("names no zone for a requirement that can hold no permanent, or a first group in a graveyard", () => {
        expect(announcedSlotZone({ type: "player" })).toBeUndefined();
        expect(announcedSlotZone({ type: "spell" })).toBeUndefined();
        expect(
            announcedSlotZone({ type: "card", zone: "graveyard" }, [
                { type: "Creature", count: 1 },
            ])
        ).toBeUndefined();
    });

    // CR 601.2c — a host with a later target group places its FIRST group's
    // object only: slot 0 is modelled, a later slot stays a skip.
    it("places only slot 0 of a host announcing a later target group", () => {
        const zone = announcedSlotZone({ type: "spell-or-permanent" }, [
            { type: "any", count: 1 },
        ]);
        expect(zone).toBe("battlefield-first-group");
        const at = (slot: number): EffectOp[] => [
            {
                op: "moveZone",
                target: { target: slot },
                to: "hand",
            } as EffectOp,
        ];
        expect(planSmokeTest(at(0), SPELL_HOST, zone).kind).toBe("run");
        const later = planSmokeTest(at(1), SPELL_HOST, zone);
        expect(later.kind).toBe("skip");
    });

    it("stays a skip when the caller names no requirement (fail-closed)", () => {
        const plan = planSmokeTest(move({ to: "hand" }));
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips[0]!.code).toBe("unmodelled-object-or-zone");
    });

    const cases: {
        name: string;
        zone: "battlefield" | "graveyard";
        fields: Record<string, unknown>;
        lands: (
            state: Extract<Plan, { kind: "run" }>["scenario"]["state"],
            id: string
        ) => boolean;
    }[] = [
        {
            name: "a battlefield permanent to its owner's hand",
            zone: "battlefield",
            fields: { to: "hand" },
            lands: (state, id) =>
                state.players
                    .find((p) => p.id === OPPONENT_ID)!
                    .hand.some((c) => c.id === id),
        },
        {
            name: "a battlefield permanent into its owner's library",
            zone: "battlefield",
            fields: { to: "library", position: 3 },
            lands: (state, id) =>
                state.players
                    .find((p) => p.id === OPPONENT_ID)!
                    .library.some((c) => c.id === id),
        },
        {
            name: "a graveyard card to exile",
            zone: "graveyard",
            fields: { to: "exile" },
            lands: (state, id) =>
                state.players
                    .find((p) => p.id === OPPONENT_ID)!
                    .exile.some((c) => c.id === id),
        },
        {
            name: "a graveyard card to its owner's hand",
            zone: "graveyard",
            fields: { to: "hand" },
            lands: (state, id) =>
                state.players
                    .find((p) => p.id === OPPONENT_ID)!
                    .hand.some((c) => c.id === id),
        },
        {
            name: "a graveyard card onto the battlefield under the caster's control, tapped",
            zone: "graveyard",
            fields: {
                to: "battlefield",
                controller: "controller",
                tapped: true,
            },
            lands: (state, id) =>
                state.players
                    .find((p) => p.id === CASTER_ID)!
                    .battlefield.some((c) => c.id === id && c.isTapped),
        },
    ];

    cases.forEach(({ name, zone, fields, lands }, i) => {
        it(`runs ${name} and asserts the destination`, () => {
            const effects = move(fields);
            const plan = planSmokeTest(effects, SPELL_HOST, zone);
            expect(plan.kind).toBe("run");
            if (plan.kind !== "run") return;
            const id =
                zone === "graveyard"
                    ? plan.scenario.targetGraveyardCardIds![0]!
                    : plan.scenario.targetPermanentIds[0]!;
            expect(plan.scenario.targets[0]).toEqual(
                zone === "graveyard"
                    ? { type: "graveyard-card", id, playerId: OPPONENT_ID }
                    : { type: "permanent", id }
            );
            expect(plan.assertions.map((a) => a.label)).toEqual([
                expect.stringMatching(/^moveZone moves target/),
            ]);
            // Unresolved, the object still sits where it was seeded: the
            // assertion reads the destination, not merely the run.
            expect(failedAssertions(plan)).toHaveLength(1);
            resolveSlotPlan(plan, effects, `gen-slot-move-${i}`);
            expect(failedAssertions(plan)).toEqual([]);
            expect(lands(plan.scenario.state, id)).toBe(true);
        });
    });

    it("a destination the executor refuses for a battlefield permanent is a failing run, never a skip (CR 701.13a)", () => {
        // Exiling a permanent is the `exile` Op: the announced-slot executor
        // refuses the shape, so the canned run fails instead of skipping.
        const effects = move({ to: "exile" });
        const plan = planSmokeTest(effects, SPELL_HOST, "battlefield");
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(() =>
            resolveSlotPlan(plan, effects, "gen-slot-move-refused")
        ).toThrow(UnsupportedEffectShapeError);
    });

    it("keeps the skip when another Op reads the moved slot (a new object, CR 400.7)", () => {
        const plan = planSmokeTest(
            [...move({ to: "hand" }), { op: "destroy", target: { target: 0 } }],
            SPELL_HOST,
            "battlefield"
        );
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.code)).toEqual([
            "unmodelled-object-or-zone",
        ]);
    });

    it("keeps the skip for a field the canned run does not model", () => {
        const plan = planSmokeTest(
            move({ to: "battlefield", entersWithCounters: { "-1/-1": 1 } }),
            SPELL_HOST,
            "graveyard"
        );
        expect(plan.kind).toBe("skip");
    });
});

describe("a skipped Op no longer hides its siblings (issue #11077)", () => {
    const unmodelled: EffectOp = {
        op: "moveZone",
        target: { target: 0 },
        to: "hand",
    } as EffectOp;
    const gain: EffectOp = { op: "gainLife", player: "controller", amount: 2 };

    it("plans the script without its skipped top-level Op and asserts the rest", () => {
        const effects = [unmodelled, gain];
        expect(planSmokeTest(effects).kind).toBe("skip");
        const partial = planSmokePartial(effects);
        expect(partial).not.toBeNull();
        if (partial === null) return;
        expect(partial.dropped).toEqual([unmodelled]);
        expect(partial.effects).toEqual([gain]);
        resolveSlotPlan(partial.plan, partial.effects, "gen-partial-gain");
        expect(failedAssertions(partial.plan)).toEqual([]);
        expect(partial.plan.assertions.map((a) => a.label)).toEqual([
            expect.stringMatching(/^gainLife 2/),
        ]);
    });

    it("is not attempted when a dropped Op binds what a later Op could read", () => {
        expect(
            planSmokePartial([
                { ...unmodelled, bind: "$moved" } as EffectOp,
                gain,
            ])
        ).toBeNull();
    });

    it("is not attempted when nothing, or everything, is dropped", () => {
        expect(planSmokePartial([gain])).toBeNull();
        expect(planSmokePartial([unmodelled])).toBeNull();
    });
});

describe("count-set filters the filler cannot satisfy (issue #11077)", () => {
    const lifePer = (filter: EffectCardFilter): EffectOp[] => [
        {
            op: "gainLife",
            player: "controller",
            amount: {
                count: {
                    zone: "battlefield",
                    controller: "controller",
                    filter: { type: "Creature", ...filter },
                },
            },
        },
    ];

    it("skips a count over a clause the filler does not model", () => {
        const plan = planSmokeTest(lifePer({ supertype: "Legendary" }));
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.reason).toMatch(/filters by supertype/);
    });

    // Each state clause (tapped, token, attacking, keyword) is
    // seeded on the bank beside one decoy that fails it alone (issue #14499).
    it.each<[string, EffectCardFilter]>([
        ["attacking", { isAttacking: true }],
        ["tapped", { tapped: true }],
        ["untapped", { tapped: false }],
        ["token", { isToken: true }],
        ["keyword", { hasAbility: "defender" }],
        ["two clauses at once", { tapped: true, hasAbility: "defender" }],
    ])(
        "sizes a %s count, and reds a run that ignores the clause",
        (label, filter) => {
            const outcomes = [filter, {}].map((read, i) => {
                const plan = planSmokeTest(lifePer(filter));
                if (plan.kind !== "run") throw new Error(plan.reason);
                const id = `gen-state-clause-${label}-${i}`;
                registerTokenDefinition({
                    id,
                    name: id,
                    rarity: "common",
                    manaCost: { W: 1 },
                    types: ["Sorcery"],
                    effects: lifePer(read),
                });
                plan.scenario.state.stack.push({
                    ...makeInstance(id, {
                        controllerId: CASTER_ID,
                        ownerId: CASTER_ID,
                        zone: "hand",
                    }),
                    castById: CASTER_ID,
                    targets: [],
                });
                resolveTopOfStack(plan.scenario.state);
                return failedAssertions(plan).length;
            });
            expect(outcomes).toEqual([0, 1]);
        }
    );

    it("still sizes a nontoken creature count — the filler is a nontoken card", () => {
        const plan = planSmokeTest([
            {
                op: "gainLife",
                player: "controller",
                amount: {
                    count: {
                        zone: "battlefield",
                        controller: "controller",
                        filter: { type: "Creature", isToken: false },
                    },
                },
            },
        ]);
        expect(plan.kind).toBe("run");
    });
});

describe("each skip class names its guard (issue #11077)", () => {
    it("a skip from the Op's own mechanism leans on the Op's test; one from the card's clause is unguarded", () => {
        expect(smokeSkipGuard("suspends-for-input")).toBe("op-test");
        expect(smokeSkipGuard("runtime-branch")).toBe("op-test");
        expect(smokeSkipGuard("unmodelled-object-or-zone")).toBe("unguarded");
        expect(smokeSkipGuard("runtime-amount")).toBe("unguarded");
        expect(smokeSkipGuard("choice-binding")).toBe("unguarded");
    });
});

describe("a filter-only graveyard moveZone sweep (CR 400.7, CR 105.2)", () => {
    const sweep = (fields: Record<string, unknown>): EffectOp[] => [
        {
            op: "moveZone",
            player: "opponent",
            fromZones: ["graveyard"],
            filter: { color: ["B", "R"] },
            to: "exile",
            ...fields,
        } as EffectOp,
    ];

    /** Resolves `effects` as an untargeted sorcery the caster cast. */
    function resolveSweep(
        plan: Extract<Plan, { kind: "run" }>,
        effects: EffectOp[],
        id: string
    ): void {
        registerTokenDefinition({
            id,
            name: id,
            rarity: "common",
            manaCost: { W: 1 },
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
            targets: [],
        });
        resolveTopOfStack(plan.scenario.state);
    }

    it("seeds one member per listed colour and a bystander of another colour, and exiles exactly the members", () => {
        const effects = sweep({});
        const plan = planSmokeTest(effects);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        const seeded = plan.scenario.sweeps![0]!;
        const graveyard = (id: string) =>
            plan.scenario.state.players.find((p) => p.id === id)!.graveyard;
        // Black and red members in the swept graveyard; a white bystander
        // beside them, and the same two colours in the caster's graveyard,
        // which only the player clause spares.
        expect(seeded.memberIds).toHaveLength(2);
        expect(
            seeded.memberIds.every((id) =>
                graveyard(OPPONENT_ID).some((c) => c.id === id)
            )
        ).toBe(true);
        expect(seeded.bystanderIds).toHaveLength(3);
        expect(graveyard(CASTER_ID)).toHaveLength(2);
        expect(plan.assertions.map((a) => a.label)).toEqual([
            "moveZone exile hits 2 member(s), spares 3",
        ]);
        expect(failedAssertions(plan)).toHaveLength(1);
        resolveSweep(plan, effects, "gen-graveyard-sweep");
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("reds a run that ignores the filter or sweeps the wrong graveyard", () => {
        const wrong: Record<string, unknown>[] = [
            { filter: {} },
            { filter: { color: "B" } },
            { player: "controller" },
        ];
        wrong.forEach((fields, i) => {
            const plan = planSmokeTest(sweep({}));
            if (plan.kind !== "run") throw new Error("expected a run");
            resolveSweep(plan, sweep(fields), `gen-graveyard-sweep-wrong-${i}`);
            expect(failedAssertions(plan)).toHaveLength(1);
        });
    });

    it("a power floor seats every member at it and a bystander just below (CR 208.1)", () => {
        const destroyBig = (powerAtLeast: number): EffectOp[] => [
            {
                op: "forEach",
                select: {
                    set: "permanents",
                    zone: "battlefield",
                    filter: { type: ["Creature"], powerAtLeast },
                },
                effects: [{ op: "destroy", target: { ref: "$each" } }],
            },
        ];
        // The right floor passes; one lower or one higher is caught.
        [
            [4, 0],
            [3, 1],
            [5, 1],
        ].forEach(([floor, failed]) => {
            const plan = planSmokeTest(destroyBig(4));
            if (plan.kind !== "run") throw new Error("expected a run");
            resolveSweep(plan, destroyBig(floor!), `gen-power-sweep-${floor}`);
            expect(failedAssertions(plan)).toHaveLength(failed!);
        });
    });

    it("a pair sweeping both graveyards reads one board twice: skipped as proven alone, an op-covered skip", () => {
        const plan = planSmokeTest([
            ...sweep({ player: "controller" }),
            ...sweep({}),
        ]);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.length).toBeGreaterThan(0);
        expect(
            plan.skips.every((s) => smokeSkipGuard(s.code) === "op-test")
        ).toBe(true);
    });

    it("keeps the moveZone skip for a shape it does not seed", () => {
        const shapes: Record<string, unknown>[] = [
            { fromZones: ["graveyard", "hand"] },
            { to: "hand" },
            { player: { target: 0 } },
        ];
        shapes.forEach((fields) => {
            const plan = planSmokeTest(sweep(fields));
            expect(plan.kind).toBe("skip");
            if (plan.kind !== "skip") return;
            expect(plan.skips.map((s) => s.code)).toContain(
                "unmodelled-object-or-zone"
            );
        });
    });
});

describe('"all but the bottom N" of each library (CR 701.13a, CR 406.3)', () => {
    const exile = (fields: Record<string, unknown> = {}): EffectOp[] => [
        {
            op: "forEach",
            select: { set: "players" },
            effects: [
                {
                    op: "exileTopOfLibrary",
                    player: { ref: "$each" },
                    count: {
                        difference: {
                            from: {
                                count: {
                                    zone: "library",
                                    controller: { ref: "$each" },
                                },
                            },
                            minus: 6,
                        },
                    },
                    faceDown: true,
                    knownTo: "nobody",
                    ...fields,
                } as EffectOp,
            ],
        },
    ];

    function failuresOf(ran: EffectOp[], id: string): string[] {
        const plan = planSmokeTest(exile());
        if (plan.kind !== "run") throw new Error("expected a run");
        registerTokenDefinition({
            id,
            name: id,
            rarity: "common",
            manaCost: { B: 1 },
            types: ["Sorcery"],
            effects: ran,
        });
        plan.scenario.state.stack.push({
            ...makeInstance(id, {
                controllerId: CASTER_ID,
                ownerId: CASTER_ID,
                zone: "hand",
            }),
            castById: CASTER_ID,
            targets: [],
        });
        resolveTopOfStack(plan.scenario.state);
        return failedAssertions(plan);
    }

    it("runs, and holds only for the printed exile", () => {
        expect(failuresOf(exile(), "gen-all-but-bottom")).toEqual([]);
        const wrong: Record<string, unknown>[] = [
            { count: 1 },
            { faceDown: undefined, knownTo: undefined },
            { player: "controller" },
        ];
        wrong.forEach((fields, i) =>
            expect(
                failuresOf(exile(fields), `gen-all-but-bottom-wrong-${i}`)
            ).toHaveLength(1)
        );
    });

    it("keeps the skip for a count it does not read", () => {
        expect(planSmokeTest(exile({ count: { X: true } })).kind).toBe("skip");
        expect(planSmokeTest([...exile(), ...exile()]).kind).toBe("skip");
    });
});

describe("instance-watch delayedTrigger — the queued instance is asserted (CR 603.7a, issue #10568)", () => {
    // "{self} deals 2 damage to target creature. When that creature dies this
    // turn, {self} deals 3 damage to the creature's controller." — CR 608.2h:
    // the controller is the bound creature's, snapshotted before the damage.
    const diesWatch = (
        capture: Record<string, unknown>,
        body: EffectOp[]
    ): EffectOp[] => [
        {
            op: "dealDamage",
            amount: 2,
            to: { target: 0 },
            bind: "$creature",
        } as EffectOp,
        {
            op: "delayedTrigger",
            timing: "dies",
            oracleText: "When that creature dies this turn, deal 3 damage.",
            watch: { target: 0 },
            capture,
            effects: body,
        } as EffectOp,
    ];
    const toVictim: EffectOp[] = [
        {
            op: "dealDamage",
            amount: 3,
            to: { player: { ref: "$victim" } },
        } as EffectOp,
    ];

    it("runs a dies watch capturing the bound creature's controller, and pins the payload", () => {
        const script = diesWatch(
            { $victim: { ref: "$creature.controller" } },
            toVictim
        );
        const plan = planSmokeTest(script);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(
            plan.assertions.some((a) => a.label.startsWith("delayedTrigger"))
        ).toBe(true);
        resolveSlotPlan(plan, script, "gen-delayed-dies-controller");
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("still raises a body clause that reads something other than a capture", () => {
        const plan = planSmokeTest(
            diesWatch({ $victim: { ref: "$creature.controller" } }, [
                {
                    op: "dealDamage",
                    amount: 3,
                    to: { player: { ref: "$elsewhere" } },
                } as EffectOp,
            ])
        );
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.code)).toContain("runtime-amount");
    });

    it("keeps the later-outcome skip for a capture no earlier Op bound", () => {
        const plan = planSmokeTest(
            diesWatch({ $victim: { ref: "$unbound.controller" } }, toVictim)
        );
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.code)).toContain("later-outcome");
    });
});

describe("next-end-step delayedTrigger on a returned slot — the queued instance is asserted (CR 603.7a)", () => {
    // "Return target creature card from your graveyard to the battlefield.
    // Sacrifice that creature at the beginning of the next end step." The
    // delayed trigger is created as the spell resolves (CR 603.7a); its
    // capture freezes the object the move just put onto the battlefield.
    const returnThenLater = (
        body: EffectOp[],
        capture: Record<string, unknown> = { $captured: { ref: "$back" } }
    ): EffectOp[] => [
        {
            op: "moveZone",
            target: { target: 0 },
            to: "battlefield",
            bind: "$back",
        } as EffectOp,
        {
            op: "delayedTrigger",
            timing: "next-end-step",
            oracleText:
                "Sacrifice that creature at the beginning of the next end step.",
            capture,
            effects: body,
        } as EffectOp,
    ];
    const sacrificeIt: EffectOp[] = [
        { op: "sacrifice", target: { ref: "$captured" } } as EffectOp,
    ];
    const zone = announcedSlotZone({ type: "card", zone: "graveyard" });

    it("runs the script and pins the payload to the returned card", () => {
        const script = returnThenLater(sacrificeIt);
        const plan = planSmokeTest(script, SPELL_HOST, zone);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(
            plan.assertions.some((a) =>
                a.label.startsWith('delayedTrigger "next-end-step"')
            )
        ).toBe(true);
        resolveSlotPlan(plan, script, "gen-delayed-returned-slot");
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("reds a run whose delayed trigger captures nothing", () => {
        const plan = planSmokeTest(
            returnThenLater(sacrificeIt),
            SPELL_HOST,
            zone
        );
        if (plan.kind !== "run") throw new Error("expected a run");
        resolveSlotPlan(
            plan,
            returnThenLater(sacrificeIt, { $captured: { ref: "$elsewhere" } }),
            "gen-delayed-returned-slot-wrong"
        );
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    it("reds a run whose delayed trigger captures something else", () => {
        const plan = planSmokeTest(
            returnThenLater(sacrificeIt),
            SPELL_HOST,
            zone
        );
        if (plan.kind !== "run") throw new Error("expected a run");
        resolveSlotPlan(
            plan,
            returnThenLater(sacrificeIt, {
                $captured: { ref: "$back.controller" },
            }),
            "gen-delayed-returned-slot-other"
        );
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    it("keeps a skip for a body that does more than act on the capture", () => {
        const plan = planSmokeTest(
            returnThenLater([
                {
                    op: "sacrifice",
                    target: { ref: "$captured" },
                    bind: "$gone",
                } as EffectOp,
            ]),
            SPELL_HOST,
            zone
        );
        expect(plan.kind).toBe("skip");
    });

    // The compile gate plans with no announced zone: the move stays its own
    // skip, and the delayed body is the container's later outcome, not a
    // clause of its own.
    it("raises no skip of the delayed body when the move is not modelled", () => {
        const plan = planSmokeTest(returnThenLater(sacrificeIt));
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.code)).toContain("later-outcome");
        expect(plan.skips.filter((s) => s.op?.op === "sacrifice")).toEqual([]);
    });

    it("keeps the later-outcome skip for a capture the move did not bind", () => {
        const plan = planSmokeTest(
            returnThenLater(sacrificeIt, { $captured: { ref: "$unbound" } }),
            SPELL_HOST,
            zone
        );
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.code)).toContain("later-outcome");
    });
});

describe("player ref to a bound permanent's controller — the snapshot names the opponent (CR 608.2h)", () => {
    // "Destroy target artifact. {self} deals 3 damage to that artifact's
    // controller." — the `$b.controller` recipient is read from the snapshot
    // the destroy took, and the canned setup puts every permanent target
    // under the opponent.
    const destroyThenDamage = (recipient: string): EffectOp[] => [
        { op: "destroy", target: { target: 0 }, bind: "$smashed" } as EffectOp,
        {
            op: "dealDamage",
            amount: 3,
            to: { player: { ref: recipient } },
        } as EffectOp,
    ];

    it("runs the script and asserts the damage on the bound permanent's controller", () => {
        const script = destroyThenDamage("$smashed.controller");
        const plan = planSmokeTest(script);
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        resolveSlotPlan(plan, script, "gen-bound-controller-damage");
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("reds a run whose damage lands on the caster instead", () => {
        const plan = planSmokeTest(destroyThenDamage("$smashed.controller"));
        if (plan.kind !== "run") throw new Error("expected a run");
        resolveSlotPlan(
            plan,
            [
                { op: "destroy", target: { target: 0 } } as EffectOp,
                {
                    op: "dealDamage",
                    amount: 3,
                    to: { player: "controller" },
                } as EffectOp,
            ],
            "gen-bound-controller-damage-wrong"
        );
        expect(failedAssertions(plan)).toHaveLength(1);
    });

    it("a nested clause reads the top-level binding too: only the container's skip remains", () => {
        const plan = planSmokeTest([
            { op: "destroy", target: { target: 0 }, bind: "$smashed" },
            {
                op: "if",
                predicate: {
                    left: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                            filter: { type: ["Artifact"] },
                        },
                    },
                    op: "ge",
                    right: 1,
                },
                then: [
                    {
                        op: "dealDamage",
                        amount: 3,
                        to: { player: { ref: "$smashed.controller" } },
                    },
                ],
            },
        ] as EffectOp[]);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(
            plan.skips.filter((s) => s.reason.startsWith("player parameter"))
        ).toEqual([]);
    });

    it("keeps the runtime-amount skip for a ref no earlier Op bound", () => {
        const plan = planSmokeTest(destroyThenDamage("$unbound.controller"));
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.code)).toContain("runtime-amount");
    });
});

describe("destroyed-this-way sweeps — announced targets, the payoff, the bound return (CR 601.2c, CR 608.2c)", () => {
    const TYPES = ["Artifact", "Creature"];
    const targets = (body: EffectOp[]): EffectOp =>
        ({
            op: "forEach",
            select: { set: "targets" },
            effects: body,
        }) as EffectOp;
    const tap: EffectOp = {
        op: "tapUntap",
        action: "tap",
        target: { ref: "$each" },
    } as EffectOp;
    const reveal = (fields: Record<string, unknown> = {}): EffectOp =>
        ({
            op: "revealUntilMatch",
            player: { ref: "$each.controller" },
            filter: { type: TYPES },
            match: "exile",
            rest: "shuffleIntoLibrary",
            bind: "$hit",
            ...fields,
        }) as EffectOp;
    const destroyedThisWay = (payoff: EffectOp): EffectOp[] => [
        { op: "destroy", target: { ref: "$each" } } as EffectOp,
        {
            op: "if",
            predicate: {
                objectMatchesFilter: { ref: "$each" },
                filter: { type: TYPES },
            },
            then: [],
            else: [payoff],
        } as EffectOp,
    ];
    const returnHits = (fields: Record<string, unknown> = {}): EffectOp =>
        ({
            op: "forEach",
            select: { set: "bound", ref: "$hit" },
            simultaneous: true,
            effects: [
                {
                    op: "moveZone",
                    target: { ref: "$each" },
                    from: "exile",
                    to: "battlefield",
                    ...fields,
                },
            ],
        }) as EffectOp;
    const creativity = (): EffectOp[] => [
        targets(destroyedThisWay(reveal())),
        returnHits(),
    ];

    /** Resolves `effects` as a sorcery the caster cast at the plan's announced
     *  targets. */
    function resolveAt(
        plan: Extract<Plan, { kind: "run" }>,
        effects: EffectOp[],
        id: string
    ): void {
        registerTokenDefinition({
            id,
            name: id,
            rarity: "common",
            manaCost: { R: 1 },
            types: ["Sorcery"],
            effects,
            targetRequirement: { type: "any", count: 1 },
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

    function runOf(effects: EffectOp[]): Extract<Plan, { kind: "run" }> {
        const plan = planSmokeTest(effects, SPELL_HOST, undefined, TYPES);
        if (plan.kind !== "run")
            throw new Error(`expected a run: ${plan.reason}`);
        return plan;
    }

    it("a sweep over the announced targets announces one member per seat beside an unannounced bystander, and taps exactly the members", () => {
        const effects = [targets([tap])];
        const plan = runOf(effects);
        const seeded = plan.scenario.sweeps![0]!;
        expect(seeded.memberIds).toHaveLength(2);
        expect(seeded.bystanderIds).toHaveLength(2);
        expect(plan.scenario.targets.map((t) => t.id)).toEqual(
            seeded.memberIds
        );
        expect(plan.scenario.targetKind).toBe("permanent");
        expect(plan.assertions.map((a) => a.label)).toEqual([
            "forEach tap hits 2 member(s), spares 2",
        ]);
        resolveAt(plan, effects, "gen-target-sweep");
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("reds a run that taps every permanent or only the caster's", () => {
        const wrong: EffectOp[] = [
            {
                op: "forEach",
                select: { set: "permanents", zone: "battlefield" },
                effects: [tap],
            } as EffectOp,
            {
                op: "forEach",
                select: {
                    set: "permanents",
                    zone: "battlefield",
                    controller: "controller",
                },
                effects: [tap],
            } as EffectOp,
        ];
        wrong.forEach((op, i) => {
            const plan = runOf([targets([tap])]);
            resolveAt(plan, [op], `gen-target-sweep-wrong-${i}`);
            expect(failedAssertions(plan)).toHaveLength(1);
        });
    });

    it("a destroyed member's controller reveals from their own library; the indestructible survivor pays nothing; the bound cards return to their owners", () => {
        const effects = creativity();
        const plan = runOf(effects);
        const [destroy, back] = plan.scenario.sweeps!;
        expect(destroy!.survivorIds).toHaveLength(1);
        expect(
            destroy!.reveal!.libraries.map((l) => [l.playerId, l.walks])
        ).toEqual([
            [CASTER_ID, 1],
            [OPPONENT_ID, 1],
        ]);
        expect(destroy!.reveal!.returned).toBe(true);
        expect(back!.returns).toBe(destroy!.reveal);
        expect(plan.scenario.targets).toHaveLength(3);
        expect(plan.assertions.map((a) => a.label)).toEqual([
            "forEach destroy hits 2 member(s), spares 3, reveals 2 card(s) off the destroyed members' controllers' libraries",
            "forEach returns 2 bound card(s) from exile to their owners' battlefields",
        ]);
        expect(failedAssertions(plan)).toHaveLength(2);
        resolveAt(plan, effects, "gen-destroyed-this-way");
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("reds a run that reveals for the survivor, from the caster's library, past its decoys, returns nothing, or returns under the caster's control", () => {
        const wrong: EffectOp[][] = [
            [targets([destroyedThisWay(reveal())[0]!, reveal()]), returnHits()],
            [targets(destroyedThisWay(reveal({ player: "controller" })))],
            [
                targets(destroyedThisWay(reveal({ rest: "graveyard" }))),
                returnHits(),
            ],
            [targets(destroyedThisWay(reveal()))],
            [
                targets(destroyedThisWay(reveal())),
                returnHits({ controller: "controller" }),
            ],
        ];
        wrong.forEach((effects, i) => {
            const plan = runOf(creativity());
            resolveAt(plan, effects, `gen-destroyed-this-way-wrong-${i}`);
            expect(failedAssertions(plan), `variant ${i}`).not.toEqual([]);
        });
    });

    it("without a return, the revealed cards are asserted in exile", () => {
        const effects = [targets(destroyedThisWay(reveal()))];
        const plan = runOf(effects);
        expect(plan.scenario.sweeps![0]!.reveal!.returned).toBe(false);
        resolveAt(plan, effects, "gen-destroyed-this-way-exiled");
        expect(failedAssertions(plan)).toEqual([]);
        const returned = runOf(effects);
        resolveAt(returned, creativity(), "gen-destroyed-this-way-returned");
        expect(failedAssertions(returned)).toHaveLength(1);
    });

    it("a mass destroy's token payoff goes to each destroyed creature's controller, none for the survivor", () => {
        const token = {
            op: "createToken",
            token: {
                name: "Spirit",
                types: ["Creature"],
                subtypes: ["Spirit"],
                power: 1,
                toughness: 1,
                colors: ["W"],
                abilities: ["flying"],
            },
            controller: { ref: "$each.controller" },
        } as unknown as EffectOp;
        const sweep = (payoff: EffectOp): EffectOp[] => [
            {
                op: "forEach",
                select: {
                    set: "permanents",
                    zone: "battlefield",
                    filter: { type: "Creature" },
                },
                effects: [
                    {
                        op: "destroy",
                        target: { ref: "$each" },
                        cantBeRegenerated: true,
                    },
                    {
                        op: "if",
                        predicate: {
                            objectMatchesFilter: { ref: "$each" },
                            filter: { type: "Creature" },
                        },
                        then: [],
                        else: [payoff],
                    },
                ],
            } as EffectOp,
        ];
        const plan = runOf(sweep(token));
        const seeded = plan.scenario.sweeps![0]!;
        expect(seeded.survivorIds).toHaveLength(1);
        expect(seeded.tokens!.perPlayer).toEqual([
            { playerId: CASTER_ID, destroyed: 1 },
            { playerId: OPPONENT_ID, destroyed: 1 },
        ]);
        resolveAt(plan, sweep(token), "gen-destroyed-token");
        expect(failedAssertions(plan)).toEqual([]);
        const wrong = runOf(sweep(token));
        resolveAt(
            wrong,
            sweep({ ...token, controller: "controller" } as EffectOp),
            "gen-destroyed-token-wrong"
        );
        expect(failedAssertions(wrong)).toHaveLength(1);
    });

    it("a destroyed-this-way target sweep plans only when its gate reads back exactly the announced types", () => {
        const effects = creativity();
        expect(planSmokeTest(effects).kind).toBe("skip");
        expect(
            planSmokeTest(effects, SPELL_HOST, undefined, ["Creature"]).kind
        ).toBe("skip");
        const narrowGate = [
            targets([
                destroyedThisWay(reveal())[0]!,
                {
                    ...(destroyedThisWay(reveal())[1] as Extract<
                        EffectOp,
                        { op: "if" }
                    >),
                    predicate: {
                        objectMatchesFilter: { ref: "$each" },
                        filter: { type: "Creature" },
                    },
                } as EffectOp,
            ]),
            returnHits(),
        ];
        expect(
            planSmokeTest(narrowGate, SPELL_HOST, undefined, TYPES).kind
        ).toBe("skip");
        expect(planSmokeTest(effects, SPELL_HOST, undefined, TYPES).kind).toBe(
            "run"
        );
        expect(
            announcedTargetTypes({ type: TYPES, count: "X" } as never, [])
        ).toEqual(TYPES);
        expect(
            announcedTargetTypes({ type: "any", count: 1 } as never, [])
        ).toBeUndefined();
    });

    it("keeps the skip for a bound set no modelled reveal binds, and for a target sweep beside a fixed slot", () => {
        const unbound = planSmokeTest([returnHits()]);
        expect(unbound.kind).toBe("skip");
        const beside = planSmokeTest([
            targets([tap]),
            {
                op: "tapUntap",
                action: "tap",
                target: { target: 0 },
            } as EffectOp,
        ]);
        expect(beside.kind).toBe("skip");
    });
});

describe('a costless "you may" — answered yes (CR 608.2d)', () => {
    // Ponder's "You may shuffle" shape, with an observable body.
    const mayDraw: EffectOp[] = [
        {
            op: "mayPay",
            player: "controller",
            prompt: "Draw a card?",
            bind: "$may",
        },
        {
            op: "if",
            predicate: { binding: "$may" },
            then: [{ op: "draw", player: "controller", count: 1 }],
        },
    ];

    it("plans the `then` branch, and the real submit path takes it", () => {
        const { plans } = planSmokeBranches(mayDraw);
        expect(plans).toHaveLength(1);
        const [plan] = plans;
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return;
        expect(plan.scenario.mayPayAnswers).toEqual({ $may: true });
        const id = "gen-may-draw-spell";
        registerTokenDefinition({
            id,
            name: id,
            rarity: "common",
            manaCost: { U: 1 },
            types: ["Sorcery"],
            effects: mayDraw,
        });
        const state = plan.scenario.state;
        state.stack.push({
            ...makeInstance(id, {
                controllerId: CASTER_ID,
                ownerId: CASTER_ID,
                zone: "hand",
            }),
            castById: CASTER_ID,
            targets: [],
        });
        resolveAnsweringChoices(state, plan.scenario);
        expect(state.pendingChoices ?? []).toEqual([]);
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("a `mayPay` with a cost to pay stays the suspension skip", () => {
        const costed = [
            { ...mayDraw[0], cost: { U: 1 } } as EffectOp,
            mayDraw[1],
        ];
        const { plans } = planSmokeBranches(costed);
        expect(plans.map((plan) => plan.kind)).toEqual(["skip"]);
    });
});

describe("a self leaves-the-battlefield host — the departed source's counters (CR 603.10a, CR 608.2h)", () => {
    const artifactCreature = {
        types: ["Artifact", "Creature"] as ("Artifact" | "Creature")[],
        power: 0,
        toughness: 0,
    };

    it("reads a self departure off a hand-authored head's `matches`, and nothing else", () => {
        expect(
            triggeredAbilitySourceDeparture(MODULAR_TRIGGER, artifactCreature)
        ).toBe("graveyard");
        const watchesOthers = leftTrigger({
            id: "gen-left-any-other",
            oracleText: "smoke",
            scope: "any-other",
            effects: [{ op: "draw", player: "controller", count: 1 }],
        });
        expect(
            triggeredAbilitySourceDeparture(watchesOthers, artifactCreature)
        ).toBeUndefined();
        const exiled = leftTrigger({
            id: "gen-left-self-exile",
            oracleText: "smoke",
            scope: "self",
            toZone: "exile",
            effects: [{ op: "draw", player: "controller", count: 1 }],
        });
        expect(triggeredAbilitySourceDeparture(exiled, artifactCreature)).toBe(
            "exile"
        );
    });

    it("seeds the departure event's `countersBeforeLeave`, and the trigger moves that many", () => {
        const host = abilityHost(
            artifactCreature,
            triggeredAbilitySourceOnBattlefield(MODULAR_TRIGGER),
            false,
            MODULAR_TRIGGER.event,
            triggeredAbilitySourceDeparture(MODULAR_TRIGGER, artifactCreature)
        );
        const requirement = MODULAR_TRIGGER.targetRequirement;
        const { plans } = planSmokeBranches(
            MODULAR_TRIGGER.effects!,
            host,
            announcedSlotZone(requirement),
            announcedTargetTypes(requirement, undefined)
        );
        expect(plans.map((plan) => plan.kind)).toEqual(["run"]);
        const [plan] = plans;
        if (plan.kind !== "run") return;
        expect(plan.scenario.triggerEvent).toEqual(
            expect.objectContaining({
                type: "PERMANENT_LEFT",
                instanceId: SOURCE_PERMANENT_ID,
                countersBeforeLeave: { "+1/+1": 6 },
            })
        );
        const hostId = "gen-modular-host";
        registerTokenDefinition({
            id: hostId,
            name: hostId,
            rarity: "common",
            manaCost: { generic: 2 },
            types: ["Artifact", "Creature"],
            triggeredAbilities: [
                {
                    ...MODULAR_TRIGGER,
                    id: `${hostId}-tr`,
                    targetRequirement: { type: "any", count: 1 },
                },
            ],
        });
        const state = plan.scenario.state;
        state.stack.push({
            ...makeInstance(hostId, {
                id: SOURCE_PERMANENT_ID,
                controllerId: CASTER_ID,
                ownerId: CASTER_ID,
                zone: "stack",
            }),
            castById: CASTER_ID,
            triggeredAbilityId: `${hostId}-tr`,
            triggerSourceId: SOURCE_PERMANENT_ID,
            triggerEvent: plan.scenario.triggerEvent,
            targets: plan.scenario.targets,
        });
        resolveAnsweringChoices(state, plan.scenario);
        expect(failedAssertions(plan)).toEqual([]);
        const target = state.players
            .flatMap((p) => p.battlefield)
            .find((c) => c.id === plan.scenario.targetPermanentIds[0]);
        expect(target?.counters?.["+1/+1"]).toBe(6);
    });
});

describe("Equip's attach is modelled on the caster's own creature (issue #11530)", () => {
    // CR 702.6a — "Equip [cost]" means "[Cost]: Attach this permanent to
    // target creature you control." CR 701.3a — attaching puts the Equipment
    // onto that object. `equipAbility()`'s literal script and requirement.
    const equip: EffectOp[] = [{ op: "attach", target: { target: 0 } }];
    const EQUIPMENT_HOST = abilityHost(
        { types: ["Artifact"], subtypes: ["Equipment"] },
        true
    );
    const planEquip = (
        effects: EffectOp[],
        host: ReturnType<typeof abilityHost>,
        controller: "you" | "opponent" | undefined
    ): Plan =>
        planSmokeTest(
            effects,
            host,
            "battlefield",
            ["Creature"],
            undefined,
            controller
        );

    it("reads the controller off the host's one requirement only", () => {
        const yours = {
            type: "Creature",
            count: 1,
            controller: "you",
        } as const;
        expect(announcedSlotController(yours)).toBe("you");
        expect(announcedSlotController(yours, [yours])).toBeUndefined();
        expect(
            announcedSlotController({ type: "Creature", count: 1 })
        ).toBeUndefined();
        expect(announcedSlotController(undefined)).toBeUndefined();
    });

    it("seeds the target on the caster's battlefield and asserts the source ends attached to it", () => {
        const plan = planEquip(equip, EQUIPMENT_HOST, "you");
        if (plan.kind !== "run") throw new Error(plan.reason);
        const hostId = plan.scenario.targetPermanentIds[0]!;
        const caster = plan.scenario.state.players.find(
            (p) => p.id === CASTER_ID
        )!;
        const opponent = plan.scenario.state.players.find(
            (p) => p.id === OPPONENT_ID
        )!;
        expect(caster.battlefield.map((c) => c.id)).toContain(hostId);
        expect(opponent.battlefield.map((c) => c.id)).not.toContain(hostId);
        expect(plan.scenario.sourcePermanentId).toBe(SOURCE_PERMANENT_ID);
        // Not vacuous: before the ability resolves, nothing is attached.
        expect(failedAssertions(plan)).toHaveLength(1);
        resolveOnSeededSource(plan, equip, "gen-test-equip-host");
        expect(failedAssertions(plan)).toEqual([]);
        expect(
            caster.battlefield.find((c) => c.id === SOURCE_PERMANENT_ID)
                ?.attachedTo
        ).toBe(hostId);
    });

    it.each<
        [
            string,
            EffectOp[],
            ReturnType<typeof abilityHost>,
            "you" | "opponent" | undefined,
        ]
    >([
        [
            "an Equipment that is also a creature (CR 301.5c)",
            equip,
            abilityHost(
                {
                    types: ["Artifact", "Creature"],
                    subtypes: ["Equipment"],
                    power: 2,
                    toughness: 2,
                },
                true
            ),
            "you",
        ],
        [
            "a host that is no Equipment (CR 701.3b)",
            equip,
            abilityHost({ types: ["Artifact"] }, true),
            "you",
        ],
        [
            "a requirement naming no controller",
            equip,
            EQUIPMENT_HOST,
            undefined,
        ],
        ["an opponent's creature", equip, EQUIPMENT_HOST, "opponent"],
        [
            "a just-created object named by ref",
            [{ op: "attach", target: { ref: "$token" } }],
            EQUIPMENT_HOST,
            "you",
        ],
        [
            "an explicit attachment other than $source",
            [
                {
                    op: "attach",
                    target: { ref: "$source" },
                    attachment: { target: 0 },
                },
            ],
            EQUIPMENT_HOST,
            "you",
        ],
    ])(
        "%s stays an unmodelled-object-or-zone skip",
        (_, effects, host, controller) => {
            const plan = planEquip(effects, host, controller);
            expect(plan.kind).toBe("skip");
            if (plan.kind !== "skip") return;
            expect(plan.skips.map((s) => s.code)).toContain(
                "unmodelled-object-or-zone"
            );
        }
    );

    it("a caster-side slot another Op also reads is a target-slot-shape skip", () => {
        const plan = planEquip(
            [
                ...equip,
                { op: "tapUntap", action: "tap", target: { target: 0 } },
            ],
            EQUIPMENT_HOST,
            "you"
        );
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.skips.map((s) => s.code)).toEqual(["target-slot-shape"]);
    });
});

describe("an announced-targets attach onto the event's creature (CR 701.3a, issue #11760)", () => {
    // "Whenever enchanted creature attacks or blocks, attach any number of
    // target Equipment you control to it": the host's requirement names
    // artifacts you control, the body attaches each one to `$event.combatant`.
    const attachEach = (
        fields: Record<string, unknown> = {},
        target: unknown = { ref: "$event.combatant" }
    ): EffectOp[] => [
        {
            op: "forEach",
            select: { set: "targets" },
            effects: [
                {
                    op: "attach",
                    target,
                    attachment: { ref: "$each" },
                    ...fields,
                },
            ],
        } as EffectOp,
    ];
    const ATTACK_OR_BLOCK = abilityHost(
        { types: ["Enchantment"], subtypes: ["Aura"] },
        true,
        false,
        ["ATTACKERS_DECLARED", "BLOCKER_DECLARED"]
    );
    const planAttach = (effects: EffectOp[]): Plan =>
        planSmokeTest(
            effects,
            ATTACK_OR_BLOCK,
            "battlefield",
            ["Artifact"],
            undefined,
            "you"
        );

    it("seeds the announced Equipment beside an unannounced one and asserts each target ends on the event's creature", () => {
        const effects = attachEach();
        const plan = planAttach(effects);
        if (plan.kind !== "run") throw new Error(plan.reason);
        const seeded = plan.scenario.sweeps![0]!;
        expect(seeded.memberIds).toHaveLength(2);
        expect(seeded.bystanderIds).toHaveLength(1);
        expect(plan.scenario.targets.map((t) => t.id)).toEqual(
            seeded.memberIds
        );
        expect(plan.scenario.eventSubject?.permanentId).toBe(
            EVENT_SUBJECT_PERMANENT_ID
        );
        const caster = plan.scenario.state.players.find(
            (p) => p.id === CASTER_ID
        )!;
        const casterIds = caster.battlefield.map((c) => c.id);
        expect(casterIds).toEqual(
            expect.arrayContaining([
                EVENT_SUBJECT_PERMANENT_ID,
                ...seeded.memberIds,
                ...seeded.bystanderIds,
            ])
        );
        expect(plan.assertions.map((a) => a.label)).toEqual([
            "forEach attachToEventSubject hits 2 member(s), spares 1",
        ]);
        // Not vacuous: before the trigger resolves, nothing is attached.
        expect(failedAssertions(plan)).toHaveLength(1);
        resolveAsTrigger(plan, effects, "gen-test-attach-each");
        expect(failedAssertions(plan)).toEqual([]);
    });

    it("reds a run that attaches only the first target or every Equipment", () => {
        const effects = attachEach();
        const first = planAttach(effects);
        if (first.kind !== "run") throw new Error(first.reason);
        const firstTarget = first.scenario.targets[0]!.id;
        resolveAsTrigger(
            first,
            [
                {
                    op: "attach",
                    target: { ref: "$event.combatant" },
                    attachment: { target: 0 },
                },
            ] as EffectOp[],
            "gen-test-attach-first"
        );
        expect(failedAssertions(first)).toHaveLength(1);
        expect(
            first.scenario.state.players
                .find((p) => p.id === CASTER_ID)!
                .battlefield.find((c) => c.id === firstTarget)?.attachedTo
        ).toBe(EVENT_SUBJECT_PERMANENT_ID);

        const every = planAttach(effects);
        if (every.kind !== "run") throw new Error(every.reason);
        resolveAsTrigger(
            every,
            [
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        filter: { subtype: "Equipment" },
                    },
                    effects: [
                        {
                            op: "attach",
                            target: { ref: "$event.combatant" },
                            attachment: { ref: "$each" },
                        },
                    ],
                },
            ] as EffectOp[],
            "gen-test-attach-every"
        );
        expect(failedAssertions(every)).toHaveLength(1);
    });

    it.each<
        [
            string,
            EffectOp[],
            ReturnType<typeof abilityHost>,
            readonly string[] | undefined,
            "you" | "opponent" | undefined,
        ]
    >([
        [
            "a host whose firing event names no object for the field",
            attachEach(),
            abilityHost(
                { types: ["Enchantment"] },
                true,
                false,
                "CREATURE_DIED"
            ),
            ["Artifact"],
            "you",
        ],
        [
            "an attach onto an announced slot",
            attachEach({}, { target: 0 }),
            ATTACK_OR_BLOCK,
            ["Artifact"],
            "you",
        ],
        [
            "a requirement naming no controller",
            attachEach(),
            ATTACK_OR_BLOCK,
            ["Artifact"],
            undefined,
        ],
        [
            "a requirement naming creatures, not artifacts",
            attachEach(),
            ATTACK_OR_BLOCK,
            ["Creature"],
            "you",
        ],
    ])(
        "%s keeps a card-dependent skip",
        (_, effects, host, types, controller) => {
            const plan = planSmokeTest(
                effects,
                host,
                "battlefield",
                types,
                undefined,
                controller
            );
            if (plan.kind !== "skip") throw new Error("expected a skip");
            expect(
                plan.skips.some(
                    (s) => SMOKE_SKIP_CLASS[s.code] === "card-dependent"
                )
            ).toBe(true);
        }
    );
});

describe("characteristic sets — setColor / setSubtype / setBasePT read back through the layers (CR 105.3, CR 205.1a, CR 613.4b)", () => {
    /** A red 1/1 Kithkin, the host's own kind seeded as `$source`. */
    const KITHKIN_HOST = abilityHost(
        {
            types: ["Creature"],
            subtypes: ["Kithkin"],
            power: 1,
            toughness: 1,
            manaCost: { R: 1 },
        },
        true
    );

    /** Resolves `effects` as a sorcery announcing the plan's permanent slot. */
    function resolveAsTargetedSpell(
        plan: Extract<Plan, { kind: "run" }>,
        effects: EffectOp[],
        id: string
    ): void {
        registerTokenDefinition({
            id,
            name: id,
            rarity: "common",
            manaCost: { U: 1 },
            types: ["Sorcery"],
            effects,
            targetRequirement: { type: "any", count: 1 },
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
        resolveTopOfStack(plan.scenario.state);
    }

    const ops: [string, EffectOp, EffectOp][] = [
        [
            "setColor",
            {
                op: "setColor",
                target: { ref: "$source" },
                colors: [],
                duration: { phase: "end-of-turn" },
            },
            {
                op: "setColor",
                target: { target: 0 },
                colors: ["U"],
                duration: { phase: "end-of-turn" },
            },
        ],
        [
            "setSubtype",
            {
                op: "setSubtype",
                target: { ref: "$source" },
                subtypes: ["Kithkin", "Spirit"],
            },
            {
                op: "setSubtype",
                target: { target: 0 },
                subtypes: ["Elk"],
                duration: { phase: "end-of-turn" },
            },
        ],
        [
            "setBasePT",
            {
                op: "setBasePT",
                target: { ref: "$source" },
                power: 2,
                toughness: 2,
            },
            {
                op: "setBasePT",
                target: { target: 0 },
                power: 0,
                toughness: 2,
                duration: { phase: "end-of-turn" },
            },
        ],
    ];

    it.each(ops)(
        "a $source %s executes through resolution and the layer-applied characteristic holds",
        (name, sourceOp) => {
            const plan = planSmokeTest([sourceOp], KITHKIN_HOST);
            if (plan.kind !== "run") throw new Error(JSON.stringify(plan));
            expect(plan.assertions).toHaveLength(1);
            // Unresolved, the seeded source still has its own colour, subtype
            // line and P/T — so the green below is the Op's outcome.
            expect(failedAssertions(plan)).not.toEqual([]);
            resolveOnSeededSource(plan, [sourceOp], `gen-11706-src-${name}`);
            expect(failedAssertions(plan)).toEqual([]);
        }
    );

    it.each(ops)(
        "an announced-slot %s executes through resolution and the layer-applied characteristic holds",
        (name, _sourceOp, slotOp) => {
            const plan = planSmokeTest([slotOp]);
            if (plan.kind !== "run") throw new Error(JSON.stringify(plan));
            expect(plan.assertions).toHaveLength(1);
            expect(failedAssertions(plan)).not.toEqual([]);
            resolveAsTargetedSpell(plan, [slotOp], `gen-11706-slot-${name}`);
            expect(failedAssertions(plan)).toEqual([]);
        }
    );

    it("seeds the $source with the host's printed colours (CR 105.2)", () => {
        const plan = planSmokeTest([ops[0][1]], KITHKIN_HOST);
        if (plan.kind !== "run") throw new Error(JSON.stringify(plan));
        expect(plan.assertions[0].label).toContain("(were [R])");
    });

    it.each<[string, EffectOp, ReturnType<typeof abilityHost> | undefined]>([
        // The filler is a green 2/8 Bear: none of these changes it.
        [
            "a slot becoming green",
            { op: "setColor", target: { target: 0 }, colors: ["G"] },
            undefined,
        ],
        [
            "a slot becoming a Bear",
            {
                op: "setSubtype",
                target: { target: 0 },
                subtypes: ["Bear"],
                duration: { phase: "end-of-turn" },
            },
            undefined,
        ],
        [
            "a slot getting base power 2",
            { op: "setBasePT", target: { target: 0 }, power: 2 },
            undefined,
        ],
        [
            "a $source becoming red",
            { op: "setColor", target: { ref: "$source" }, colors: ["R"] },
            KITHKIN_HOST,
        ],
        // CR 608.2h — the list is read from a choice when the effect applies.
        [
            "a subtype list read from a choice",
            {
                op: "setSubtype",
                target: { target: 0 },
                subtypes: { ref: "$chosen" },
                family: "creature",
                duration: { phase: "end-of-turn" },
            },
            undefined,
        ],
        // CR 208.1 — only a creature's P/T is read.
        [
            "a base P/T set on a non-creature $source",
            {
                op: "setBasePT",
                target: { ref: "$source" },
                power: 4,
                toughness: 4,
            },
            abilityHost({ types: ["Artifact"] }, true),
        ],
    ])(
        "%s keeps its op-own-tests skip — a canned run would prove nothing",
        (_name, op, host) => {
            const plan = planSmokeTest([op], host);
            expect(plan.kind).toBe("skip");
            if (plan.kind !== "skip") return;
            expect(plan.skips.map((s) => s.code)).toContain("op-own-tests");
        }
    );
});

describe("count sets bounded by power (CR 208.1)", () => {
    const gainPer = (filter: EffectCardFilter): EffectOp => ({
        op: "gainLife",
        player: "controller",
        amount: {
            count: { zone: "battlefield", controller: "controller", filter },
        },
    });
    const powers = (plan: Plan): number[] => {
        expect(plan.kind).toBe("run");
        if (plan.kind !== "run") return [];
        return plan.scenario.state.players[0].battlefield.map((c) => c.power!);
    };

    it.each([
        [{ type: "Creature", powerAtLeast: 4 }, 4, 3],
        [{ type: "Creature", powerAtMost: 2 }, 1, 3],
    ] as const)(
        "%o seeds matching creatures and one decoy outside the bound",
        (filter, inside, outside) => {
            const seeded = powers(planSmokeTest([gainPer(filter)]));
            expect(seeded.filter((power) => power === outside)).toHaveLength(1);
            expect(
                seeded.filter((power) => power === inside).length
            ).toBeGreaterThan(0);
            expect(new Set(seeded)).toEqual(new Set([inside, outside]));
        }
    );

    it("skips beside an Op that may carry a creature across the bound", () => {
        const plan = planSmokeTest([
            {
                op: "createToken",
                controller: "controller",
                token: {
                    name: "Beast",
                    types: ["Creature"],
                    subtypes: ["Beast"],
                    power: 4,
                    toughness: 4,
                    colors: ["G"],
                },
            },
            gainPer({ type: "Creature", powerAtLeast: 4 }),
        ]);
        expect(plan.kind).toBe("skip");
    });

    it("names that reason beside any other skip, so neither hides the other", () => {
        const plan = planSmokeTest([
            { op: "exileTopOfLibrary", player: "controller", count: 1 },
            {
                op: "pump",
                target: { target: 0 },
                power: 3,
                toughness: 0,
                duration: { phase: "end-of-turn" },
            } as EffectOp,
            gainPer({ type: "Creature", powerAtLeast: 4 }),
        ]);
        expect(plan.kind === "skip" && plan.skips.map((s) => s.code)).toContain(
            "runtime-amount"
        );
    });
});

describe("count sets filtered by colour (CR 105.2)", () => {
    const gainPer = (filter: EffectCardFilter): EffectOp => ({
        op: "gainLife",
        player: "controller",
        amount: {
            count: { zone: "battlefield", controller: "controller", filter },
        },
    });
    const seededColours = (plan: Extract<Plan, { kind: "run" }>): string[][] =>
        plan.scenario.state.players[0].battlefield.map((c) =>
            getEffectiveColors(c).slice()
        );

    it.each([
        [{ type: "Creature", color: "U" }, "U", "W"],
        [{ type: ["Creature"], color: ["B", "R"] }, "B", "W"],
    ] as const)(
        "%o seeds creatures of a listed colour and one decoy of another",
        (filter, inside, outside) => {
            const plan = planSmokeTest([gainPer(filter as EffectCardFilter)]);
            if (plan.kind !== "run") throw new Error(plan.reason);
            const colours = seededColours(plan);
            expect(colours.filter((c) => c.join() === outside)).toHaveLength(1);
            expect(
                colours.filter((c) => c.join() === inside).length
            ).toBeGreaterThan(0);
            expect(new Set(colours.map((c) => c.join()))).toEqual(
                new Set([inside, outside])
            );
        }
    );

    it("a colourless decoy stands outside a filter listing all five colours (CR 105.2c)", () => {
        const plan = planSmokeTest([
            gainPer({ type: "Creature", color: ["W", "U", "B", "R", "G"] }),
        ]);
        if (plan.kind !== "run") throw new Error(plan.reason);
        expect(seededColours(plan).filter((c) => c.length === 0)).toHaveLength(
            1
        );
    });

    // Three blue creatures and one decoy of another colour are banked: at
    // "four or more" a count that read the decoy would take the wrong branch.
    it.each<[number, string[], EffectCardFilter]>([
        [1, ["run", "run"], { type: ["Creature"], color: ["U"] }],
        [4, ["run"], { type: ["Creature"], color: ["U"] }],
        [1, ["run", "run"], { color: ["U"] }],
    ])(
        "an `if` on a coloured count (at least %i) runs and holds: %j",
        (atLeast, kinds, filter) => {
            const effects: EffectOp[] = [
                {
                    op: "if",
                    predicate: {
                        left: {
                            count: {
                                zone: "battlefield",
                                controller: "controller",
                                filter,
                            },
                        },
                        op: "ge",
                        right: atLeast,
                    },
                    then: [{ op: "draw", player: "controller", count: 1 }],
                },
                { op: "gainLife", player: "controller", amount: 1 },
            ];
            const { plans } = planSmokeBranches(effects);
            expect(plans.map((plan) => plan.kind)).toEqual(kinds);
            plans.forEach((plan, i) => {
                if (plan.kind !== "run") return;
                const id = `gen-colour-branch-${atLeast}-${Object.keys(filter).join("")}-${i}`;
                registerTokenDefinition({
                    id,
                    name: id,
                    rarity: "common",
                    manaCost: { U: 1 },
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
                resolveTopOfStack(plan.scenario.state);
                expect(failedAssertions(plan)).toEqual([]);
            });
        }
    );

    it("skips a colour read on resolution — no printed colour to seed", () => {
        const plan = planSmokeTest([
            gainPer({
                type: "Creature",
                color: { manaSpent: { read: "colors" } },
            }),
        ]);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.reason).toMatch(/colour read on resolution/);
    });

    it("resolves and holds: the count reads the coloured bank, not the decoy", () => {
        const effects = [gainPer({ type: "Creature", color: "U" })];
        const plan = planSmokeTest(effects);
        if (plan.kind !== "run") throw new Error(plan.reason);
        const id = "gen-colour-count-spell";
        registerTokenDefinition({
            id,
            name: id,
            rarity: "common",
            manaCost: { U: 1 },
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
        resolveTopOfStack(plan.scenario.state);
        expect(failedAssertions(plan)).toEqual([]);
    });
});

describe("a play grant over the cards the script exiled off a library (CR 601.2)", () => {
    const exileTwo: EffectOp = {
        op: "exileTopOfLibrary",
        player: "controller",
        count: 2,
        bindAll: "$exiled",
    };
    const grant = (ref: string): EffectOp => ({
        op: "grantCastFromExile",
        card: { ref },
        player: "controller",
        window: "this-turn",
    });
    const codes = (effects: EffectOp[]): string[] => {
        const plan = planSmokeTest(effects);
        return plan.kind === "skip" ? plan.skips.map((s) => s.code) : [];
    };

    it("is covered by the Ops' own tests; a picked card stays card-dependent", () => {
        expect(new Set(codes([exileTwo, grant("$exiled")]))).toEqual(
            new Set(["op-own-tests"])
        );
        expect(
            codes([
                exileTwo,
                {
                    op: "choice",
                    kind: "choose-exile-card",
                    player: "controller",
                    zone: "exile",
                    candidates: [{ ref: "$exiled" }],
                    count: 1,
                    prompt: "Choose one.",
                    bind: "$chosen",
                },
                grant("$chosen"),
            ])
        ).toContain("choice-binding");
    });
});

describe("a look-distribute over the top X cards, X a count the text defines (CR 107.3c)", () => {
    const lookAt = (look: EffectValue): EffectOp =>
        ({
            op: "lookDistribute",
            keepTo: "hand",
            player: "controller",
            look,
            take: 1,
            randomBottom: true,
        }) as EffectOp;
    const reasons = (effects: EffectOp[]): string[] => {
        const plan = planSmokeTest(effects);
        return plan.kind === "skip" ? plan.skips.map((s) => s.reason) : [];
    };
    const lands = {
        count: {
            zone: "battlefield",
            controller: "controller",
            filter: { type: ["Land"] },
            times: 2,
        },
    } as EffectValue;

    it("raises only the Op's own suspension skip: the bank sizes the count", () => {
        const got = reasons([lookAt(lands)]);
        expect(
            got.some((r) => r.includes("suspends for a look-distribute"))
        ).toBe(true);
        expect(got.filter((r) => r.includes('runtime "look" amount'))).toEqual(
            []
        );
    });

    it("a counter count it cannot seed keeps its own runtime-amount reason", () => {
        const got = reasons([
            lookAt({
                counters: { of: { ref: "$source" }, type: "charge" },
            } as EffectValue),
        ]);
        expect(got.some((r) => r.includes('"charge" counter count'))).toBe(
            true
        );
    });
});
