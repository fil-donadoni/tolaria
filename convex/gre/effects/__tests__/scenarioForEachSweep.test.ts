// CR 608.2 — the canned scenario for a `forEach` mass effect: a seeded board of
// members and bystanders, resolved through the real `resolveTopOfStack`. A plan
// that holds on the script it was built from must break on a script whose
// selector reads wider, or it proves nothing about the selector.

import { beforeAll, describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../../cards";
import type { EffectCardFilter, EffectOp } from "../../../cards/types";
import { makeInstance } from "../../../cards/__tests__/setup.helper";
import { oracleCard } from "../../../oracle/__tests__/oracle.fixture";
import { compileCard } from "../../../oracle/compile";
import { resolveTopOfStack } from "../../state";
import {
    abilityHost,
    CASTER_ID,
    FILLER_CARD_DEFINITION,
    planSmokeTest,
    SMOKE_SKIP_CLASS,
    type Plan,
    type SmokeHost,
} from "../scenarioGenerator";

type RunPlan = Extract<Plan, { kind: "run" }>;

const UNMODELLED = `construct "forEach" iterates a runtime-selected set — covered by the card's own tests`;

const DESTROY = { op: "destroy", target: { ref: "$each" } };
const TAP = { op: "tapUntap", action: "tap", target: { ref: "$each" } };
const UNTAP = { op: "tapUntap", action: "untap", target: { ref: "$each" } };
const BOUNCE = { op: "moveZone", target: { ref: "$each" }, to: "hand" };
const PUMP = {
    op: "pump",
    target: { ref: "$each" },
    power: 1,
    toughness: 1,
    duration: { phase: "end-of-turn" },
};
const GRANT = {
    op: "grantAbility",
    target: { ref: "$each" },
    ability: "flying",
    duration: { phase: "end-of-turn" },
};
const DAMAGE_X = {
    op: "dealDamage",
    amount: { X: true },
    to: { ref: "$each" },
};

function sweep(
    body: object,
    filter: EffectCardFilter | undefined,
    extra: object = {}
): EffectOp {
    return {
        op: "forEach",
        select: {
            set: "permanents",
            zone: "battlefield",
            ...(filter === undefined ? {} : { filter }),
            ...extra,
        },
        effects: [body],
    } as unknown as EffectOp;
}

function runPlan(effects: readonly EffectOp[], host?: SmokeHost): RunPlan {
    const plan = planSmokeTest(effects, host);
    if (plan.kind !== "run")
        throw new Error(`expected a run plan, got skip: ${plan.reason}`);
    return plan;
}

let spellCounter = 0;

/** Resolves `effects` as a spell on the plan's board. */
function resolveSpell(plan: RunPlan, effects: readonly EffectOp[]): void {
    const id = `sweep-spell-${spellCounter++}`;
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { R: 1 },
        types: ["Sorcery"],
        effects: [...effects],
    });
    plan.scenario.state.stack.push({
        ...makeInstance(id, {
            controllerId: CASTER_ID,
            ownerId: CASTER_ID,
            zone: "hand",
        }),
        castById: CASTER_ID,
        targets: plan.scenario.targets,
        ...(plan.scenario.chosenX === undefined
            ? {}
            : { chosenX: plan.scenario.chosenX }),
    });
    resolveTopOfStack(plan.scenario.state);
}

/** Resolves `effects` as an activated ability of the plan's seeded source. */
function resolveAbility(plan: RunPlan, effects: readonly EffectOp[]): void {
    const id = `sweep-ability-${spellCounter++}`;
    const abilityId = `${id}-ab`;
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { R: 1 },
        types: ["Creature"],
        power: 3,
        toughness: 3,
        activatedAbilities: [
            {
                id: abilityId,
                oracleText: "smoke",
                cost: { tap: true },
                useStack: true,
                effects: [...effects],
            },
        ],
    });
    const source = makeInstance(id, {
        id: plan.scenario.sourcePermanentId!,
        controllerId: CASTER_ID,
        ownerId: CASTER_ID,
        zone: "stack",
    });
    plan.scenario.state.stack.push({
        ...source,
        castById: CASTER_ID,
        abilityId,
        targets: plan.scenario.targets,
    });
    resolveTopOfStack(plan.scenario.state);
}

function failures(plan: RunPlan): string[] {
    return plan.assertions
        .map((a) => ({ label: a.label, result: a.check(plan.scenario.state) }))
        .filter(({ result }) => !result.ok)
        .map(({ label, result }) => `${label}: ${result.detail ?? ""}`);
}

function skipReasons(effects: readonly EffectOp[]): string[] {
    const plan = planSmokeTest(effects);
    return plan.kind === "skip" ? plan.skips.map((s) => s.reason) : [];
}

beforeAll(() => {
    registerTokenDefinition(FILLER_CARD_DEFINITION);
});

describe("a mass effect's declared outcome holds on the seeded board (CR 608.2)", () => {
    const SHAPES: [string, EffectOp[]][] = [
        ["destroy, by type", [sweep(DESTROY, { type: "Artifact" })]],
        [
            "destroy, by an OR of types",
            [sweep(DESTROY, { type: ["Creature", "Land"] })],
        ],
        ["destroy, by a land subtype", [sweep(DESTROY, { subtype: "Island" })]],
        [
            "destroy, by colour",
            [sweep(DESTROY, { type: "Creature", color: "B" })],
        ],
        [
            "destroy, regeneration barred",
            [
                sweep(
                    { ...DESTROY, cantBeRegenerated: true },
                    { type: "Artifact" }
                ),
            ],
        ],
        [
            "destroy, excluding a type",
            [sweep(DESTROY, { excludeType: "Artifact" })],
        ],
        [
            "destroy, type minus subtype",
            [sweep(DESTROY, { type: "Creature", excludeSubtype: "Giant" })],
        ],
        [
            "destroy, excluding a colour",
            [sweep(DESTROY, { type: "Creature", excludeColor: "W" })],
        ],
        [
            "tap, excluding two colours",
            [sweep(TAP, { type: "Creature", excludeColor: ["W", "U"] })],
        ],
        [
            "bounce, excluding every colour (a colourless member)",
            [
                sweep(BOUNCE, {
                    type: "Artifact",
                    excludeColor: ["W", "U", "B", "R", "G"],
                }),
            ],
        ],
        ["tap", [sweep(TAP, { type: "Artifact" })]],
        [
            "untap, your side only",
            [
                sweep(
                    UNTAP,
                    { excludeType: "Land" },
                    { controller: "controller" }
                ),
            ],
        ],
        ["bounce", [sweep(BOUNCE, { type: "Artifact" })]],
        [
            "bounce, excluding two types",
            [sweep(BOUNCE, { excludeType: ["Creature", "Land"] })],
        ],
        [
            "pump, your side only",
            [sweep(PUMP, { subtype: "Vampire" }, { controller: "controller" })],
        ],
        [
            "grant a keyword, your side only",
            [sweep(GRANT, { type: "Creature" }, { controller: "controller" })],
        ],
        [
            "grant a keyword, by colour",
            [
                sweep(
                    { ...GRANT, ability: "forestwalk" },
                    { type: "Creature", color: "G" },
                    { controller: "controller" }
                ),
            ],
        ],
        [
            "grant a keyword to noncreatures, indefinitely",
            [sweep({ ...GRANT, duration: undefined }, { type: "Land" })],
        ],
        [
            "grant a keyword beside a pump on a wider set",
            [
                sweep(PUMP, { type: "Creature" }, { controller: "controller" }),
                sweep(
                    GRANT,
                    { type: "Creature", subtype: "Soldier" },
                    { controller: "controller" }
                ),
            ],
        ],
        [
            "damage, without a keyword",
            [sweep(DAMAGE_X, { type: "Creature", excludeAbility: "flying" })],
        ],
        [
            "damage to each player beside a creature sweep",
            [
                sweep(DAMAGE_X, { type: "Creature" }),
                {
                    op: "forEach",
                    select: { set: "players" },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: { X: true },
                            to: { player: { ref: "$each" } },
                        },
                    ],
                } as unknown as EffectOp,
            ],
        ],
        [
            "a targeted player's side, beside a drain",
            [
                sweep(TAP, { type: "Land" }, { controller: { target: 0 } }),
                {
                    op: "drainManaPool",
                    player: { target: 0 },
                } as unknown as EffectOp,
            ],
        ],
        [
            "destroy, under a printed mana value ceiling",
            [sweep(DESTROY, { type: "Creature", manaValueAtMost: 3 })],
        ],
        [
            "destroy, type minus type under a ceiling",
            [
                sweep(DESTROY, {
                    type: "Artifact",
                    excludeType: "Land",
                    manaValueAtMost: 4,
                }),
            ],
        ],
        [
            "the mana value guard of 'X or less'",
            [
                sweep(
                    {
                        op: "if",
                        predicate: {
                            left: { manaValue: { of: { ref: "$each" } } },
                            op: "le",
                            right: { X: true },
                        },
                        then: [DESTROY],
                    },
                    { type: "Artifact" }
                ),
            ],
        ],
    ];

    it.each(SHAPES)("%s", (_label, effects) => {
        const plan = runPlan(effects);
        resolveSpell(plan, effects);
        expect(plan.assertions.length).toBeGreaterThan(0);
        expect(failures(plan)).toEqual([]);
    });
});

describe("each player's own life total and hand move by the body (CR 119.3, CR 121.1)", () => {
    const eachPlayer = (body: object): EffectOp =>
        ({
            op: "forEach",
            select: { set: "players" },
            effects: [body],
        }) as unknown as EffectOp;
    const SHAPES: [string, EffectOp[]][] = [
        [
            "each player gains life",
            [
                eachPlayer({
                    op: "gainLife",
                    player: { ref: "$each" },
                    amount: 4,
                }),
            ],
        ],
        [
            "each player loses life",
            [
                eachPlayer({
                    op: "loseLife",
                    player: { ref: "$each" },
                    amount: 1,
                }),
            ],
        ],
        [
            "each player draws a card",
            [eachPlayer({ op: "draw", player: { ref: "$each" }, count: 1 })],
        ],
        [
            "each player draws X cards",
            [
                eachPlayer({
                    op: "draw",
                    player: { ref: "$each" },
                    count: { X: true },
                }),
            ],
        ],
        [
            "players can't gain life this turn",
            [
                eachPlayer({
                    op: "restrictLifeGain",
                    player: { ref: "$each" },
                    duration: "turn",
                }),
            ],
        ],
        [
            "players can't gain life for the rest of the game",
            [
                eachPlayer({
                    op: "restrictLifeGain",
                    player: { ref: "$each" },
                }),
            ],
        ],
    ];

    it.each(SHAPES)("%s", (_label, effects) => {
        const plan = runPlan(effects);
        // Unresolved, no seat moved — a green below is the body's.
        expect(failures(plan)).not.toEqual([]);
        resolveSpell(plan, effects);
        expect(failures(plan)).toEqual([]);
    });

    it("a body reading more than its player and amount keeps the skip", () => {
        const plan = planSmokeTest([
            eachPlayer({
                op: "draw",
                player: { ref: "$each" },
                count: 1,
                optional: true,
            }),
        ]);
        expect(plan.kind).toBe("skip");
    });

    it("a draw past the seeded library keeps the skip", () => {
        const plan = planSmokeTest([
            eachPlayer({ op: "draw", player: { ref: "$each" }, count: 9 }),
        ]);
        expect(plan.kind).toBe("skip");
    });

    // The nested walk of a body the planner did not seed: `$each` is the
    // iteration's player, not a runtime snapshot. A hand count is sized by
    // the hand filler, so the sweep does not seed it.
    it("an unseeded body names its $each player as a forEach iteration", () => {
        expect(
            skipReasons([
                eachPlayer({
                    op: "dealDamage",
                    amount: {
                        count: { zone: "hand", controller: { ref: "$each" } },
                    },
                    to: { player: { ref: "$each" } },
                }),
            ])
        ).toContain(
            'player ref "$each" — recipient depends on a forEach iteration'
        );
    });
});

describe("each player's amount counts that player's own zone (CR 608.2h)", () => {
    const eachPlayerCount = (
        controller: object | string,
        zone: "battlefield" | "graveyard" = "battlefield",
        filter: EffectCardFilter = { type: "Land" }
    ): EffectOp[] => [
        {
            op: "forEach",
            select: { set: "players" },
            effects: [
                {
                    op: "dealDamage",
                    amount: { count: { zone, controller, filter, times: 2 } },
                    to: { player: { ref: "$each" } },
                },
            ],
        } as unknown as EffectOp,
    ];
    const EACH = { ref: "$each" };

    it.each([
        ["lands on the battlefield", "battlefield"],
        ["cards in the graveyard", "graveyard"],
    ] as const)("damage equal to twice the %s that player has", (_l, zone) => {
        const effects = eachPlayerCount(EACH, zone);
        const plan = runPlan(effects);
        expect(failures(plan)).not.toEqual([]);
        resolveSpell(plan, effects);
        expect(failures(plan)).toEqual([]);
    });

    // The two seats are seeded at different sizes, so a count read off one
    // fixed player's zone for every seat mispredicts the other seat.
    it.each([
        ["the controller's", "controller"],
        ["the opponent's", "opponent"],
    ])("a body counting %s zone for every player breaks the plan", (_l, c) => {
        const plan = runPlan(eachPlayerCount(EACH));
        resolveSpell(plan, eachPlayerCount(c));
        expect(failures(plan)).not.toEqual([]);
    });

    // CR 205.4c — "nonbasic land": the filler carries no supertype and is
    // counted; a Basic decoy beside it on each seat must not be.
    const NONBASIC: EffectCardFilter = {
        type: "Land",
        excludeSupertype: "Basic",
    };

    it("damage equal to twice the nonbasic lands that player controls", () => {
        const effects = eachPlayerCount(EACH, "battlefield", NONBASIC);
        const plan = runPlan(effects);
        resolveSpell(plan, effects);
        expect(failures(plan)).toEqual([]);
    });

    // The decoy is what makes the exclusion observable: a body that counts
    // every land reads the Basic decoy too and mispredicts.
    it("a body counting basic lands too breaks the nonbasic plan", () => {
        const plan = runPlan(eachPlayerCount(EACH, "battlefield", NONBASIC));
        resolveSpell(plan, eachPlayerCount(EACH));
        expect(failures(plan)).not.toEqual([]);
    });

    // A filter clause the filler cannot seed names only its own reason: the
    // sweep planned, so its body's `$each` reads are no reasons of their own.
    it("an unseedable filter clause is the only reason the sweep keeps", () => {
        expect(
            skipReasons(
                eachPlayerCount(EACH, "battlefield", {
                    type: "Creature",
                    name: "Bear",
                })
            )
        ).toEqual([
            'count set filters by card name "Bear" — filler doesn\'t synthesize an exact name',
        ]);
    });
});

describe("a life-gain lock sweep runs beside what it does not observe (CR 119.7)", () => {
    const LOCK_THIS_TURN = {
        op: "forEach",
        select: { set: "players" },
        effects: [
            {
                op: "restrictLifeGain",
                player: { ref: "$each" },
                duration: "turn",
            },
        ],
    } as unknown as EffectOp;
    const lockBeside = (...ops: object[]): EffectOp[] => [
        LOCK_THIS_TURN,
        ...(ops as EffectOp[]),
    ];

    it("beside an unpreventable burn to a target player", () => {
        const effects = lockBeside(
            { op: "suppressDamagePrevention" },
            { op: "dealDamage", amount: 3, to: { target: 0 } }
        );
        const plan = runPlan(effects);
        expect(plan.assertions.map((a) => a.label)).toContain(
            "forEach player can't gain life this turn"
        );
        resolveSpell(plan, effects);
        expect(failures(plan)).toEqual([]);
    });

    it("a game-long lock asserted as this turn's breaks the plan", () => {
        const effects = lockBeside({
            op: "dealDamage",
            amount: 3,
            to: { target: 0 },
        });
        const plan = runPlan(effects);
        const gameLong = [
            {
                ...LOCK_THIS_TURN,
                effects: [{ op: "restrictLifeGain", player: { ref: "$each" } }],
            } as unknown as EffectOp,
            effects[1]!,
        ];
        resolveSpell(plan, gameLong);
        expect(failures(plan)).toEqual([
            expect.stringContaining("life-gain lock wrong for"),
        ]);
    });

    it("beside a life gain the lock would refuse, it does not run", () => {
        const plan = planSmokeTest(
            lockBeside({ op: "gainLife", player: "controller", amount: 2 })
        );
        expect(plan.kind).toBe("skip");
    });
});

describe("a sweep that reads wider than its selector breaks the plan (CR 608.2)", () => {
    const CLAUSES: [string, EffectOp, EffectOp][] = [
        [
            "type",
            sweep(DESTROY, { type: "Artifact" }),
            sweep(DESTROY, undefined),
        ],
        [
            "subtype",
            sweep(DESTROY, { type: "Creature", subtype: "Elf" }),
            sweep(DESTROY, { type: "Creature" }),
        ],
        [
            "colour",
            sweep(DESTROY, { type: "Creature", color: "B" }),
            sweep(DESTROY, { type: "Creature" }),
        ],
        [
            "excluded type",
            sweep(DESTROY, { type: "Creature", excludeType: "Artifact" }),
            sweep(DESTROY, { type: "Creature" }),
        ],
        [
            "excluded subtype",
            sweep(DESTROY, { type: "Creature", excludeSubtype: "Giant" }),
            sweep(DESTROY, { type: "Creature" }),
        ],
        [
            "excluded colour",
            sweep(DESTROY, { type: "Creature", excludeColor: "W" }),
            sweep(DESTROY, { type: "Creature" }),
        ],
        [
            "excluded colour, one of two dropped",
            sweep(TAP, { type: "Creature", excludeColor: ["W", "U"] }),
            sweep(TAP, { type: "Creature", excludeColor: "W" }),
        ],
        [
            "excluded keyword",
            sweep(TAP, { type: "Creature", excludeAbility: "flying" }),
            sweep(TAP, { type: "Creature" }),
        ],
        [
            "mana value ceiling",
            sweep(DESTROY, { type: "Creature", manaValueAtMost: 3 }),
            sweep(DESTROY, { type: "Creature" }),
        ],
        [
            "mana value ceiling, read as 'less than'",
            sweep(DESTROY, { type: "Creature", manaValueAtMost: 3 }),
            sweep(DESTROY, { type: "Creature", manaValueAtMost: 2 }),
        ],
        [
            "controller",
            sweep(UNTAP, { type: "Creature" }, { controller: "controller" }),
            sweep(UNTAP, { type: "Creature" }),
        ],
        [
            "controller, under a grant",
            sweep(GRANT, { type: "Creature" }, { controller: "controller" }),
            sweep(GRANT, { type: "Creature" }),
        ],
        [
            "colour, under a grant",
            sweep(GRANT, { type: "Creature", color: "G" }),
            sweep(GRANT, { type: "Creature" }),
        ],
    ];

    it.each(CLAUSES)("the %s clause", (_label, narrow, wide) => {
        const plan = runPlan([narrow]);
        resolveSpell(plan, [wide]);
        expect(failures(plan)).not.toEqual([]);
    });

    it("an OR of types with one alternative dropped", () => {
        const plan = runPlan([sweep(DESTROY, { type: ["Creature", "Land"] })]);
        resolveSpell(plan, [sweep(DESTROY, { type: "Creature" })]);
        expect(failures(plan)).not.toEqual([]);
    });

    it("the mana value guard removed", () => {
        const guarded = sweep(
            {
                op: "if",
                predicate: {
                    left: { manaValue: { of: { ref: "$each" } } },
                    op: "le",
                    right: { X: true },
                },
                then: [DESTROY],
            },
            { type: "Artifact" }
        );
        const plan = runPlan([guarded]);
        resolveSpell(plan, [sweep(DESTROY, { type: "Artifact" })]);
        expect(failures(plan)).not.toEqual([]);
    });

    it("a grant of a different keyword", () => {
        const plan = runPlan([sweep(GRANT, { type: "Creature" })]);
        resolveSpell(plan, [
            sweep({ ...GRANT, ability: "trample" }, { type: "Creature" }),
        ]);
        expect(failures(plan)).not.toEqual([]);
    });

    it("a body that does nothing", () => {
        const plan = runPlan([sweep(DESTROY, { type: "Artifact" })]);
        resolveSpell(plan, [sweep(DESTROY, { subtype: "Nothing Has This" })]);
        expect(failures(plan)).not.toEqual([]);
    });
});

describe("'other' names the source only where it is a permanent (CR 113.7)", () => {
    const KNIGHT = abilityHost(
        { types: ["Creature"], subtypes: ["Knight"], power: 2, toughness: 2 },
        true
    );
    const OTHER_KNIGHTS = sweep(
        PUMP,
        { subtype: "Knight" },
        { excludeSource: true }
    );

    it("an ability's sweep spares its seeded source", () => {
        const plan = runPlan([OTHER_KNIGHTS], KNIGHT);
        expect(plan.scenario.sourcePermanentId).toBeDefined();
        resolveAbility(plan, [OTHER_KNIGHTS]);
        expect(failures(plan)).toEqual([]);
    });

    it("the same sweep without the exclusion breaks the plan", () => {
        const plan = runPlan([OTHER_KNIGHTS], KNIGHT);
        resolveAbility(plan, [sweep(PUMP, { subtype: "Knight" })]);
        expect(failures(plan)).not.toEqual([]);
    });

    it("a spell's sweep excludes nothing, so it does not run", () => {
        expect(skipReasons([OTHER_KNIGHTS])).toEqual([
            `construct "forEach" excludes its source at a site with no source permanent — the sweep would exclude nothing`,
            expect.stringContaining(`Op "pump" targets $source/$each`),
        ]);
    });

    it("a source gone by resolution does not run either (CR 608.2h)", () => {
        const gone = abilityHost({ types: ["Creature"] }, false);
        const plan = planSmokeTest([OTHER_KNIGHTS], gone);
        expect(plan.kind).toBe("skip");
    });

    it("a sweep sparing the announced target speaks through its own test", () => {
        // CR 115.1 — the seeded board does not know which slot it spares.
        const sparing = sweep(
            PUMP,
            { type: "Creature" },
            { excludeTargets: true }
        );
        expect(skipReasons([sparing])).toContainEqual(
            expect.stringContaining("spares the announced target")
        );
    });
});

describe("a mana value guard sized off the source's own counters (CR 608.2h)", () => {
    const ARTIFACT = abilityHost({ types: ["Artifact"] }, true, true);

    function guard(
        op: "eq" | "le" | "lt",
        right: unknown,
        filter: EffectCardFilter = { excludeType: "Land" },
        extra: object = {}
    ): EffectOp {
        return sweep(
            {
                op: "if",
                predicate: {
                    left: { manaValue: { of: { ref: "$each" } } },
                    op,
                    right,
                },
                then: [DESTROY],
            },
            filter,
            extra
        );
    }
    const CHARGE = { counters: { of: { ref: "$source" }, type: "charge" } };
    const EQUAL_TO_CHARGE = guard("eq", CHARGE);

    it("destroys the members at the count and spares the rest", () => {
        const plan = runPlan([EQUAL_TO_CHARGE], ARTIFACT);
        resolveAbility(plan, [EQUAL_TO_CHARGE]);
        expect(plan.scenario.sweeps?.[0]?.memberIds).toHaveLength(2);
        expect(failures(plan)).toEqual([]);
    });

    it.each<[string, EffectOp]>([
        ["the guard removed", sweep(DESTROY, { excludeType: "Land" })],
        ["'equal to' read as 'at most'", guard("le", CHARGE)],
        [
            "the count read off another counter type",
            guard("eq", {
                counters: { of: { ref: "$source" }, type: "age" },
            }),
        ],
        ["the selector's clause dropped", guard("eq", CHARGE, {})],
    ])("%s breaks the plan", (_label, wide) => {
        const plan = runPlan([EQUAL_TO_CHARGE], ARTIFACT);
        resolveAbility(plan, [wide]);
        expect(failures(plan)).not.toEqual([]);
    });

    it("a scoped-out seat's card passes the guard, so only the controller clause spares it", () => {
        const yours = guard(
            "eq",
            CHARGE,
            {},
            {
                controller: "controller",
            }
        );
        const plan = runPlan([yours], ARTIFACT);
        resolveAbility(plan, [guard("eq", CHARGE, {})]);
        expect(failures(plan)).not.toEqual([]);
    });

    it("a member's own counters are not seeded, so it does not run", () => {
        const plan = planSmokeTest(
            [
                guard("eq", {
                    counters: { of: { ref: "$each" }, type: "charge" },
                }),
            ],
            ARTIFACT
        );
        expect(plan.kind).toBe("skip");
    });

    it("a site with no source permanent has no count to read", () => {
        expect(planSmokeTest([EQUAL_TO_CHARGE]).kind).toBe("skip");
    });

    it("a guard no seeded card can pass does not run", () => {
        const plan = planSmokeTest([guard("lt", 1)], ARTIFACT);
        expect(plan.kind).toBe("skip");
    });
});

describe("what the seeded board cannot predict keeps the fail-closed skip", () => {
    const CASES: [string, EffectOp[]][] = [
        [
            "a bound set",
            [
                {
                    op: "forEach",
                    select: { set: "bound", ref: "$picked" },
                    effects: [UNTAP],
                } as unknown as EffectOp,
            ],
        ],
        [
            "a filter clause the reader does not name",
            [sweep(DESTROY, { type: "Creature", tapped: true })],
        ],
        [
            "a dynamic subtype",
            [sweep(DESTROY, { subtype: { ref: "$chosen" } })],
        ],
        [
            "a colour beside an excluded colour",
            [
                sweep(DESTROY, {
                    type: "Creature",
                    color: "B",
                    excludeColor: "W",
                }),
            ],
        ],
        [
            "a dynamic mana value ceiling",
            [
                sweep(DESTROY, {
                    type: "Creature",
                    manaValueAtMost: { X: true },
                }),
            ],
        ],
    ];

    it.each(CASES)("%s", (_label, effects) => {
        expect(skipReasons(effects)).toContain(UNMODELLED);
    });

    it("a mana value ceiling beside a mana value guard: two bounds, no plan", () => {
        const plan = planSmokeTest([
            sweep(
                {
                    op: "if",
                    predicate: {
                        left: { manaValue: { of: { ref: "$each" } } },
                        op: "le",
                        right: { X: true },
                    },
                    then: [DESTROY],
                },
                { type: "Artifact", manaValueAtMost: 3 }
            ),
        ]);
        expect(plan.kind).toBe("skip");
    });

    it("a body that is itself a planned sweep, which the nested walk leaves out", () => {
        expect(
            skipReasons([
                sweep(sweep(DESTROY, { type: "Artifact" }), {
                    type: "Creature",
                }),
            ])
        ).toContain(UNMODELLED);
    });

    it("a body nothing else speaks for", () => {
        // `gainLife` runs clean on its own, so without this skip the sweep would
        // reach the gate with no reason and no assertion.
        expect(
            skipReasons([
                sweep(
                    { op: "gainLife", player: "controller", amount: 1 },
                    { type: "Creature" }
                ),
            ])
        ).toContain(UNMODELLED);
    });
});

describe("a modelled selector the script cannot run withholds nothing itself", () => {
    const cardDependent = (effects: readonly EffectOp[]): string[] => {
        const plan = planSmokeTest(effects);
        return plan.kind === "skip"
            ? plan.skips
                  .filter((s) => SMOKE_SKIP_CLASS[s.code] === "card-dependent")
                  .map((s) => s.reason)
            : [];
    };

    it.each<[string, EffectOp[]]>([
        [
            "beside an Op that reads the same boards",
            [
                sweep(BOUNCE, { type: "Artifact" }),
                {
                    op: "draw",
                    player: "controller",
                    count: 1,
                } as unknown as EffectOp,
            ],
        ],
        [
            "beside a sweep observing the same outcome",
            [
                sweep(DESTROY, { type: "Artifact" }),
                sweep(DESTROY, { type: "Creature" }),
            ],
        ],
        [
            "inside a container that never runs",
            [
                {
                    op: "mayPay",
                    player: "controller",
                    prompt: "Pay?",
                    bind: "$paid",
                },
                {
                    op: "if",
                    predicate: { binding: "$paid" },
                    then: [sweep(DESTROY, { type: "Artifact" })],
                },
            ] as unknown as EffectOp[],
        ],
    ])("%s", (_label, effects) => {
        expect(planSmokeTest(effects).kind).toBe("skip");
        expect(cardDependent(effects)).toEqual([]);
    });

    const UNPREDICTABLE_BODIES: [string, EffectOp[]][] = [
        [
            "a body of two Ops",
            [
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        filter: { type: "Creature" },
                    },
                    effects: [TAP, PUMP],
                } as unknown as EffectOp,
            ],
        ],
        ["a P/T read off a noncreature", [sweep(PUMP, { type: "Artifact" })]],
        [
            "damage the filler would die to",
            [
                sweep(
                    { op: "dealDamage", amount: 8, to: { ref: "$each" } },
                    { type: "Creature" }
                ),
            ],
        ],
    ];

    it.each(UNPREDICTABLE_BODIES)(
        "a body the board cannot predict names its own reason: %s",
        (_label, effects) => {
            expect(planSmokeTest(effects).kind).toBe("skip");
            expect(cardDependent(effects)).not.toEqual([]);
            expect(cardDependent(effects)).not.toContain(UNMODELLED);
        }
    );

    it("a body naming its own reason replaces the sweep's", () => {
        const reasons = cardDependent([
            sweep(
                {
                    op: "grantAbility",
                    target: { ref: "$each" },
                    grantedActivatedId: "smoke-granted",
                    duration: { phase: "end-of-turn" },
                },
                { type: "Creature" }
            ),
        ]);
        expect(reasons).toEqual([
            expect.stringContaining(`Op "grantAbility" targets $source/$each`),
        ]);
    });

    it("a selector it cannot seed still holds, whatever the body says", () => {
        const reasons = cardDependent([
            sweep(DESTROY, { type: "Creature", tapped: true }),
        ]);
        expect(reasons).toContain(UNMODELLED);
    });
});

describe("the Oracle gate no longer holds a plain mass effect", () => {
    it.each([
        [
            "Devastation",
            "{5}{R}{R}",
            "Sorcery",
            "Destroy all creatures and lands.",
        ],
        ["Metal Fatigue", "{2}{W}", "Instant", "Tap all artifacts."],
        [
            "Rebuild",
            "{2}{U}",
            "Instant",
            "Return all artifacts to their owners' hands.",
        ],
        [
            "Ratchet Bomb",
            "{2}",
            "Artifact",
            "{T}: Put a charge counter on this artifact.\n{T}, Sacrifice this artifact: Destroy each nonland permanent with mana value equal to the number of charge counters on this artifact.",
        ],
        [
            "Wave of Terror",
            "{2}{B}",
            "Enchantment",
            "Cumulative upkeep {1} (At the beginning of your upkeep, put an age counter on this permanent, then sacrifice it unless you pay its upkeep cost for each age counter on it.)\nAt the beginning of your draw step, destroy each creature with mana value equal to the number of age counters on this enchantment. They can't be regenerated.",
        ],
        [
            "Vandalblast",
            "{R}",
            "Sorcery",
            'Destroy target artifact you don\'t control.\nOverload {4}{R} (You may cast this spell for its overload cost. If you do, change "target" in its text to "each.")',
        ],
        [
            "Crossbow Ambush",
            "{G}",
            "Instant",
            "Creatures you control gain reach until end of turn. (They can block creatures with flying.)",
        ],
        [
            "Nature's Cloak",
            "{2}{G}",
            "Sorcery",
            "Green creatures you control gain forestwalk until end of turn. (They can't be blocked as long as defending player controls a Forest.)",
        ],
        [
            "Skullcrack",
            "{1}{R}",
            "Instant",
            "Players can't gain life this turn. Damage can't be prevented this turn. Skullcrack deals 3 damage to target player or planeswalker.",
        ],
        [
            "Crash Through",
            "{R}",
            "Sorcery",
            "Creatures you control gain trample until end of turn. (Each of those creatures can deal excess combat damage to the player or planeswalker it's attacking.)\nDraw a card.",
        ],
    ])("%s", (name, manaCost, typeLine, oracleText) => {
        const outcome = compileCard(
            oracleCard({
                name,
                manaCost,
                typeLine,
                oracleText,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("ready");
    });
});

describe("a linked graveyard exile put back after the board is sacrificed (CR 608.2c, CR 701.21a)", () => {
    function exileLinked(filter: EffectCardFilter | undefined): EffectOp {
        return {
            op: "forEach",
            select: {
                set: "graveyard",
                ...(filter === undefined ? {} : { filter }),
            },
            effects: [
                {
                    op: "moveZone",
                    target: { ref: "$each" },
                    from: "graveyard",
                    to: "exile",
                    linkToSource: true,
                },
            ],
        } as EffectOp;
    }
    const SACRIFICE = { op: "sacrifice", target: { ref: "$each" } };
    const RETURN = {
        op: "forEach",
        select: { set: "exiledWithSource" },
        simultaneous: true,
        effects: [
            {
                op: "moveZone",
                target: { ref: "$each" },
                from: "exile",
                to: "battlefield",
            },
        ],
    } as EffectOp;
    const creatures: EffectCardFilter = { type: "Creature" };
    const exile = exileLinked(creatures);
    const wipe = sweep(SACRIFICE, creatures);

    it("every seat's creature cards come back and its creatures stay dead", () => {
        const script = [exile, wipe, RETURN];
        const plan = runPlan(script);
        expect(plan.assertions).toHaveLength(3);
        resolveSpell(plan, script);
        expect(failures(plan)).toEqual([]);
    });

    it.each<[string, EffectOp[]]>([
        [
            "exiles every card",
            [exileLinked(undefined), wipe, RETURN] as EffectOp[],
        ],
        ["returns before it sacrifices", [exile, RETURN, wipe]],
        [
            "sacrifices one seat only",
            [
                exile,
                sweep(SACRIFICE, creatures, { controller: "controller" }),
                RETURN,
            ],
        ],
        ["never returns the pile", [exile, wipe]],
    ])("breaks on a script that %s", (_name, mutant) => {
        const plan = runPlan([exile, wipe, RETURN]);
        resolveSpell(plan, mutant);
        expect(failures(plan)).not.toEqual([]);
    });

    it("a linked exile with nothing putting it back leaves the cards exiled", () => {
        const plan = runPlan([exile]);
        resolveSpell(plan, [exile, RETURN]);
        expect(failures(plan)).not.toEqual([]);
    });

    it("a return with no linked exile before it stays unplanned", () => {
        expect(skipReasons([RETURN])).toContain(UNMODELLED);
    });
});

// CR 608.2h — "deals X damage to each creature, where X is the number of …":
// the amount is a battlefield count, read as the sweep resolves. The count's
// bank is seeded beside the sweep's seats, and a member the count also admits
// (Chain Reaction counts the creatures it damages) is counted with it.
describe("a damage sweep whose amount counts the battlefield (CR 608.2h)", () => {
    const countDamage = (count: object): object => ({
        op: "dealDamage",
        amount: { count },
        to: { ref: "$each" },
    });
    const CONTROLLER_GATES = {
        zone: "battlefield",
        controller: "controller",
        filter: { subtype: "Gate" },
    };
    const EVERY_BEAST = {
        zone: "battlefield",
        acrossAllPlayers: true,
        filter: { subtype: "Beast" },
    };
    const EVERY_CREATURE = {
        zone: "battlefield",
        acrossAllPlayers: true,
        filter: { type: ["Creature"] },
    };
    const SHAPES: [string, EffectOp[]][] = [
        [
            "the Gates you control",
            [sweep(countDamage(CONTROLLER_GATES), { type: "Creature" })],
        ],
        [
            "the Beasts on the battlefield, creatures without flying",
            [
                sweep(countDamage(EVERY_BEAST), {
                    type: "Creature",
                    excludeAbility: "flying",
                }),
            ],
        ],
        [
            "the creatures on the battlefield, members included",
            [sweep(countDamage(EVERY_CREATURE), { type: "Creature" })],
        ],
        [
            "the creatures you control, your members only",
            [
                sweep(
                    countDamage({
                        zone: "battlefield",
                        controller: "controller",
                        filter: { type: "Creature" },
                    }),
                    { type: "Creature" }
                ),
            ],
        ],
        [
            "the Beasts on the battlefield, to each player as well",
            [
                sweep(countDamage(EVERY_BEAST), {
                    type: "Creature",
                    excludeAbility: "flying",
                }),
                {
                    op: "forEach",
                    select: { set: "players" },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: { count: EVERY_BEAST },
                            to: { player: { ref: "$each" } },
                        },
                    ],
                } as unknown as EffectOp,
            ],
        ],
    ];

    it.each(SHAPES)("damage equal to %s", (_label, effects) => {
        const plan = runPlan(effects);
        expect(failures(plan)).not.toEqual([]);
        resolveSpell(plan, effects);
        expect(failures(plan)).toEqual([]);
    });

    // A body reading another count than the one the plan sized deals another
    // amount, so the members' marked damage mispredicts.
    it.each([
        ["the Gates you control, read as every Gate", CONTROLLER_GATES],
        ["every creature, read as the Gates you control", EVERY_CREATURE],
    ])("%s breaks the plan", (_label, planned) => {
        const misread =
            planned === CONTROLLER_GATES
                ? { ...CONTROLLER_GATES, controller: "opponent" }
                : CONTROLLER_GATES;
        const plan = runPlan([
            sweep(countDamage(planned), { type: "Creature" }),
        ]);
        resolveSpell(plan, [sweep(countDamage(misread), { type: "Creature" })]);
        expect(failures(plan)).not.toEqual([]);
    });
});

// CR 400.7 + CR 122.1 — "Put a +1/+1 counter on each Frog, Rabbit, Raccoon, or
// Squirrel you control that entered the battlefield this turn": the sweep's
// `enteredThisTurn` clause is seeded, members stamped as entered on the
// scenario's turn and one bystander that was not.
describe("a sweep over permanents that entered this turn (CR 400.7)", () => {
    const COUNTER = {
        op: "counters",
        action: "add",
        counter: "+1/+1",
        target: { ref: "$each" },
        count: 1,
    };
    const ENTERED = {
        type: "Creature",
        subtype: ["Frog", "Rabbit"],
        enteredThisTurn: true,
    } as EffectCardFilter;
    const effects = [sweep(COUNTER, ENTERED, { controller: "controller" })];

    it("plans a run, and the board it seeds mispredicts a no-op", () => {
        const plan = runPlan(effects);
        expect(failures(plan)).not.toEqual([]);
    });

    it("holds once the real selector resolves", () => {
        const plan = runPlan(effects);
        resolveSpell(plan, effects);
        expect(failures(plan)).toEqual([]);
    });

    it("a selector that drops the entry clause breaks the plan", () => {
        const plan = runPlan(effects);
        const { enteredThisTurn: _dropped, ...wider } = ENTERED;
        resolveSpell(plan, [
            sweep(COUNTER, wider as EffectCardFilter, {
                controller: "controller",
            }),
        ]);
        expect(failures(plan)).not.toEqual([]);
    });
});

// CR 111.1 — "each other creature you control that's a token or a Rabbit": one
// member per alternative, and a card meeting neither as the bystander.
describe("a sweep over tokens or a subtype (CR 111.1)", () => {
    const TOKEN_OR_RABBIT: EffectCardFilter = {
        type: "Creature",
        any: [{ isToken: true }, { subtype: "Rabbit" }],
    };
    const narrow = [sweep(GRANT, TOKEN_OR_RABBIT)];

    it("holds once the real selector resolves", () => {
        const plan = runPlan(narrow);
        resolveSpell(plan, narrow);
        expect(failures(plan)).toEqual([]);
    });

    it.each<[string, EffectCardFilter]>([
        ["both alternatives", { type: "Creature" }],
        ["the token alternative", { type: "Creature", subtype: "Rabbit" }],
        ["the subtype alternative", { type: "Creature", isToken: true }],
        ["the type clause", { any: TOKEN_OR_RABBIT.any }],
    ])("a selector dropping %s breaks the plan", (_label, other) => {
        const plan = runPlan(narrow);
        resolveSpell(plan, [sweep(GRANT, other)]);
        expect(failures(plan)).not.toEqual([]);
    });

    it.each<[string, object, EffectCardFilter]>([
        // CR 111.7 — a token gone to a zone is not there to be seen.
        ["a body that moves a token", BOUNCE, TOKEN_OR_RABBIT],
        [
            "an alternative of two clauses",
            GRANT,
            { any: [{ isToken: true, subtype: "Rabbit" }] },
        ],
        [
            "an alternative the reader does not name",
            GRANT,
            { any: [{ isToken: true }, { tapped: true }] },
        ],
        [
            "alternatives beside a subtype",
            GRANT,
            { subtype: "Elf", any: [{ isToken: true }] },
        ],
    ])("%s keeps the skip", (_label, body, filter) => {
        expect(planSmokeTest([sweep(body, filter)]).kind).toBe("skip");
    });
});

describe("a tap toggle flips each member from its own status (CR 701.26a, CR 701.26b)", () => {
    const toggle = (tapped: boolean, then: object, otherwise: object) => ({
        op: "if",
        predicate: {
            objectMatchesFilter: { ref: "$each" },
            filter: { tapped },
        },
        then: [then],
        else: [otherwise],
    });
    const TOGGLE = sweep(toggle(true, UNTAP, TAP), { type: "Creature" });

    it("runs, and holds on the board it seeds with both a tapped and an untapped member", () => {
        const plan = runPlan([TOGGLE]);
        const seeded = plan.scenario.state.players
            .flatMap((p) => p.battlefield)
            .filter((c) => c.id.includes("-member-"))
            .map((c) => c.isTapped === true);
        expect(seeded).toContain(true);
        expect(seeded).toContain(false);
        resolveSpell(plan, [TOGGLE]);
        expect(failures(plan)).toEqual([]);
    });

    it("the negated predicate with swapped branches is the same toggle", () => {
        const plan = runPlan([
            sweep(toggle(false, TAP, UNTAP), { type: "Creature" }),
        ]);
        resolveSpell(plan, [TOGGLE]);
        expect(failures(plan)).toEqual([]);
    });

    const WRONG: [string, EffectOp[]][] = [
        ["a tap of every member", [sweep(TAP, { type: "Creature" })]],
        ["an untap of every member", [sweep(UNTAP, { type: "Creature" })]],
        [
            "two sweeps in a row (the untapped members are re-tapped)",
            [
                sweep(UNTAP, { type: "Creature", tapped: true }),
                sweep(TAP, { type: "Creature", tapped: false }),
            ],
        ],
    ];

    it.each(WRONG)("breaks on %s", (_label, wrong) => {
        const plan = runPlan([TOGGLE]);
        resolveSpell(plan, wrong);
        expect(failures(plan)).not.toEqual([]);
    });

    it.each([
        ["`then` repeats the status the predicate names", TAP, TAP],
        ["`else` repeats the status the predicate excludes", UNTAP, UNTAP],
    ])("a body whose %s is not a toggle", (_label, then, otherwise) => {
        const plan = planSmokeTest([
            sweep(toggle(true, then, otherwise), { type: "Creature" }),
        ]);
        expect(plan.kind).toBe("skip");
    });
});
