// Effect Script validator tests (ADR 0045 / ADR 0046, issue #800): schema,
// vocabulary (Mechanics Registry authority), mutual exclusivity and JSON
// purity — plus the three-way coverage guard keeping the Op registry, the
// interpreter's executor table and the validator's field schemas in exact
// 1:1 correspondence.

import { describe, it, expect } from "vitest";
import type {
    CardDefinition,
    AbilityMode,
    CardType,
    EffectOp,
} from "../../../cards/types";
import {
    EFFECT_OP_REGISTRY,
    TARGET_INFORMATION_READS,
} from "../../../cards/mechanicsRegistry";
import { enteredTrigger } from "../../../cards/abilities/triggers/enteredTrigger";
import { OP_EXECUTORS } from "../interpreter";
import {
    SCHEMA_OP_NAMES,
    schemaFieldNamesOf,
    validateEffectScript,
    validateAbilityEffectScript,
    validateAiEffectsScript,
    validateAbilityAiEffectsScript,
    type EffectScriptHost,
} from "../validate";

const host = (overrides: Partial<EffectScriptHost>): EffectScriptHost => ({
    id: "test-host",
    name: "Test Host",
    ...overrides,
});

const validScript: EffectOp[] = [
    { op: "dealDamage", amount: 3, to: { target: 0 } },
    { op: "draw", player: "controller", count: 2 },
    { op: "gainLife", player: { target: 0 }, amount: 1 },
    { op: "loseLife", player: "opponent", amount: 2 },
    { op: "destroy", target: { target: 1 } },
    { op: "exile", target: { target: 2 } },
];

describe("explore nesting + token-ability target arity (CR 701.44, issue #2376)", () => {
    const exploreInForEach: EffectOp[] = [
        {
            op: "forEach",
            select: {
                set: "permanents",
                zone: "battlefield",
                controller: "controller",
                filter: { type: "Creature" },
            },
            effects: [{ op: "explore", target: { ref: "$each" } }],
        },
    ];

    it("rejects `explore` inside a forEach body (CR 701.44c/d are not implemented)", () => {
        const errors = validateEffectScript(
            host({ effects: exploreInForEach })
        );
        expect(errors).toHaveLength(1);
        expect(errors[0]).toMatch(/"explore" appears inside a forEach body/);
        expect(errors[0]).toMatch(/701\.44d/);
    });

    it("accepts a bare `explore` — the single-permanent shape the Op implements", () => {
        expect(
            validateEffectScript(
                host({ effects: [{ op: "explore", target: { target: 0 } }] })
            )
        ).toEqual([]);
    });

    it("rejects a token ability whose body reads a target slot its requirement does not guarantee", () => {
        // The fail-open the `targetRequirement` allowlist widening opened: the
        // body would resolve slot 0 to undefined and silently skip.
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "createToken",
                        controller: "controller",
                        token: {
                            name: "Test Map",
                            types: ["Artifact"],
                            activatedAbilities: [
                                {
                                    id: "t-explore",
                                    oracleText:
                                        "Sacrifice this token: explore.",
                                    cost: { sacrifice: true },
                                    useStack: true,
                                    effects: [
                                        {
                                            op: "explore",
                                            target: { target: 0 },
                                        },
                                    ],
                                },
                            ],
                        },
                    } as never,
                ],
            })
        );
        expect(
            errors.some((e) =>
                /references announced target slot 0 but the ability's targetRequirement guarantees only 0/.test(
                    e
                )
            )
        ).toBe(true);
    });

    it("accepts the same token ability once it declares the target it reads", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "createToken",
                        controller: "controller",
                        token: {
                            name: "Test Map",
                            types: ["Artifact"],
                            activatedAbilities: [
                                {
                                    id: "t-explore",
                                    oracleText:
                                        "Sacrifice this token: explore.",
                                    cost: { sacrifice: true },
                                    useStack: true,
                                    targetRequirement: {
                                        type: "Creature",
                                        count: 1,
                                        controller: "you",
                                    },
                                    effects: [
                                        {
                                            op: "explore",
                                            target: { target: 0 },
                                        },
                                    ],
                                },
                            ],
                        },
                    } as never,
                ],
            })
        );
        expect(errors).toEqual([]);
    });

    it("an `X` count guarantees no slot — the fail-CLOSED reading (CR 601.2c)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "createToken",
                        controller: "controller",
                        token: {
                            name: "Test Map",
                            types: ["Artifact"],
                            activatedAbilities: [
                                {
                                    id: "t-explore",
                                    oracleText:
                                        "Sacrifice this token: explore.",
                                    cost: { sacrifice: true },
                                    useStack: true,
                                    targetRequirement: {
                                        type: "Creature",
                                        count: "X",
                                    },
                                    effects: [
                                        {
                                            op: "explore",
                                            target: { target: 0 },
                                        },
                                    ],
                                },
                            ],
                        },
                    } as never,
                ],
            })
        );
        expect(errors.some((e) => /guarantees only 0 target/.test(e))).toBe(
            true
        );
    });
});

describe("validateEffectScript — schema + vocabulary (ADR 0045)", () => {
    it("accepts a well-formed flat script using every Op", () => {
        expect(validateEffectScript(host({ effects: validScript }))).toEqual(
            []
        );
    });

    it("trivially passes a card without effects[]", () => {
        expect(validateEffectScript(host({ resolve: () => {} }))).toEqual([]);
    });

    it("rejects an unknown Op name (Mechanics Registry is the authority)", () => {
        const errors = validateEffectScript(
            host({ effects: [{ op: "vaporize", amount: 1 } as never] })
        );
        expect(errors).toHaveLength(1);
        expect(errors[0]).toMatch(/unknown Op "vaporize"/);
        expect(errors[0]).toMatch(/EFFECT_OP_REGISTRY/);
    });

    it("rejects an empty effects[]", () => {
        expect(validateEffectScript(host({ effects: [] }))[0]).toMatch(
            /must not be empty/
        );
    });

    it("rejects a non-object entry and an entry without an op string", () => {
        const errors = validateEffectScript(
            host({ effects: ["dealDamage", { amount: 3 }] as never })
        );
        expect(errors.some((e) => /plain object/.test(e))).toBe(true);
        expect(errors.some((e) => /missing string "op"/.test(e))).toBe(true);
    });

    it("rejects a missing required field", () => {
        const errors = validateEffectScript(
            host({ effects: [{ op: "draw", player: "controller" } as never] })
        );
        expect(errors).toHaveLength(1);
        expect(errors[0]).toMatch(/missing field "count"/);
    });

    it("rejects invalid field values (zero / negative / non-integer amounts, bad refs)", () => {
        for (const bad of [
            { op: "dealDamage", amount: 0, to: { target: 0 } },
            { op: "dealDamage", amount: -3, to: { target: 0 } },
            { op: "draw", player: "controller", count: 1.5 },
            { op: "gainLife", player: "somebody", amount: 1 },
            { op: "destroy", target: { target: -1 } },
            {
                op: "dealDamage",
                amount: 1,
                to: { target: 0, player: "controller" },
            },
        ] as never[]) {
            const errors = validateEffectScript(host({ effects: [bad] }));
            expect(errors.length, JSON.stringify(bad)).toBeGreaterThan(0);
        }
    });

    it("rejects unknown extra fields — the grammar is frozen (ADR 0045)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "gainLife",
                        player: "controller",
                        amount: 1,
                        forEach: "$each",
                    } as never,
                ],
            })
        );
        expect(errors).toHaveLength(1);
        expect(errors[0]).toMatch(/unknown field "forEach".*frozen/);
    });

    // grantAbility carries exactly one payload (issue #738): a keyword static
    // grant (`ability`) OR a duration-scoped activated-ability grant
    // (`grantedActivatedId`). Both-set or neither-set is a schema error.
    it("accepts grantAbility with only ability (keyword grant)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "grantAbility",
                        ability: "haste",
                        target: { target: 0 },
                        duration: { phase: "end-of-turn" },
                    },
                ],
            })
        );
        expect(errors).toEqual([]);
    });

    it("accepts grantAbility with only grantedActivatedId (activated grant)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "grantAbility",
                        grantedActivatedId: "some-template",
                        target: { target: 0 },
                        duration: { phase: "end-of-turn" },
                    },
                ],
            })
        );
        expect(errors).toEqual([]);
    });

    it("rejects grantAbility with BOTH ability and grantedActivatedId", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "grantAbility",
                        ability: "haste",
                        grantedActivatedId: "some-template",
                        target: { target: 0 },
                        duration: { phase: "end-of-turn" },
                    },
                ],
            })
        );
        expect(errors.some((e) => /exactly one of/.test(e))).toBe(true);
    });

    it("rejects grantAbility with NEITHER ability nor grantedActivatedId", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "grantAbility",
                        target: { target: 0 },
                        duration: { phase: "end-of-turn" },
                    } as never,
                ],
            })
        );
        expect(errors.some((e) => /exactly one of/.test(e))).toBe(true);
    });
});

describe("validateEffectScript — bind + ref + count constructs (#802)", () => {
    it("accepts the Swords to Plowshares shape (bind then ref-on-bound-object)", () => {
        const effects: EffectOp[] = [
            { op: "exile", target: { target: 0 }, bind: "$c" },
            {
                op: "gainLife",
                player: { ref: "$c.controller" },
                amount: { ref: "$c.power" },
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("accepts a count-driven amount (draw a card for each creature)", () => {
        const effects: EffectOp[] = [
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
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("accepts a chosen-cost X amount (Earthquake / Drain Life, issue #852)", () => {
        const effects: EffectOp[] = [
            { op: "dealDamage", amount: { X: true }, to: { target: 0 } },
            { op: "gainLife", player: "controller", amount: { X: true } },
            { op: "draw", player: "controller", count: { X: true } },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("accepts a chosen-cost X in a signed pump position (Howl from Beyond +X/+0)", () => {
        const effects: EffectOp[] = [
            {
                op: "pump",
                target: { target: 0 },
                power: { X: true },
                toughness: 0,
                duration: { phase: "end-of-turn" },
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("rejects a malformed X value (X must be the literal true)", () => {
        for (const bad of [
            { op: "dealDamage", amount: { X: false }, to: { target: 0 } },
            { op: "dealDamage", amount: { X: 1 }, to: { target: 0 } },
            {
                op: "dealDamage",
                amount: { X: true, extra: 1 },
                to: { target: 0 },
            },
        ] as never[]) {
            const errors = validateEffectScript(host({ effects: [bad] }));
            expect(errors.length, JSON.stringify(bad)).toBeGreaterThan(0);
        }
    });

    it("accepts a counters value over an announced target and a forEach $each (issue #1015)", () => {
        // { target: N } at a spell site; { ref: "$each" } inside a permanents
        // forEach body — both legal object selectors for `of`.
        const effects: EffectOp[] = [
            {
                op: "gainLife",
                player: "controller",
                amount: { counters: { of: { target: 0 }, type: "+1/+1" } },
            },
            {
                op: "forEach",
                select: { set: "permanents", zone: "battlefield" },
                effects: [
                    {
                        op: "if",
                        predicate: {
                            left: {
                                counters: {
                                    of: { ref: "$each" },
                                    type: "fuse",
                                },
                            },
                            op: "ge",
                            right: 2,
                        },
                        then: [{ op: "destroy", target: { ref: "$each" } }],
                    },
                ],
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("accepts a counters value over the ability-site $source (issue #1015)", () => {
        const effects: EffectOp[] = [
            {
                op: "gainLife",
                player: "controller",
                amount: {
                    counters: { of: { ref: "$source" }, type: "charge" },
                },
            },
        ];
        // $source is only pre-declared at ability sites.
        expect(
            validateAbilityEffectScript(
                { id: "src-gain", effects },
                "Test Host"
            )
        ).toEqual([]);
    });

    // Issue #2605 — `moveSpellFromStack`'s `destination` is REQUIRED (unlike
    // `counter`'s, which defaults to CR 701.6a's graveyard): there is no zone a
    // non-counter stack departure silently belongs in, so an omitted or
    // counter-only destination is a rejection, not a default.
    it("accepts every moveSpellFromStack destination and rejects the rest", () => {
        for (const destination of [
            "hand",
            "library-top",
            "library-bottom",
            "exile",
        ] as const) {
            expect(
                validateEffectScript(
                    host({
                        effects: [
                            {
                                op: "moveSpellFromStack",
                                target: { target: 0 },
                                destination,
                            },
                        ],
                    })
                ),
                destination
            ).toEqual([]);
        }
        for (const bad of [
            { op: "moveSpellFromStack", target: { target: 0 } }, // no destination
            {
                op: "moveSpellFromStack",
                target: { target: 0 },
                destination: "graveyard", // a `counter` destination, not one of ours
            },
            {
                op: "moveSpellFromStack",
                target: { target: 0 },
                destination: "graveyard",
            },
            {
                op: "moveSpellFromStack",
                target: { target: 0 },
                destination: "top", // the pre-#2605 primitive's vocabulary
            },
        ] as never[]) {
            const errors = validateEffectScript(host({ effects: [bad] }));
            expect(errors.length, JSON.stringify(bad)).toBeGreaterThan(0);
        }
    });

    it("rejects a malformed counters value (missing/empty type, unknown key, non-object of)", () => {
        for (const bad of [
            { op: "gainLife", player: "controller", amount: { counters: {} } },
            {
                op: "gainLife",
                player: "controller",
                amount: { counters: { of: { target: 0 } } }, // no type
            },
            {
                op: "gainLife",
                player: "controller",
                amount: { counters: { of: { target: 0 }, type: "" } }, // empty type
            },
            {
                op: "gainLife",
                player: "controller",
                amount: {
                    counters: { of: { target: 0 }, type: "fuse", extra: 1 },
                },
            },
            {
                op: "gainLife",
                player: "controller",
                amount: { counters: { of: 5, type: "fuse" } }, // of not a selector
            },
        ] as never[]) {
            const errors = validateEffectScript(host({ effects: [bad] }));
            expect(errors.length, JSON.stringify(bad)).toBeGreaterThan(0);
        }
    });

    it("rejects a counters value whose $source is unavailable at a spell site (issue #1015)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "gainLife",
                        player: "controller",
                        amount: {
                            counters: {
                                of: { ref: "$source" },
                                type: "charge",
                            },
                        },
                    },
                ] as never,
            })
        );
        expect(errors.length).toBeGreaterThan(0);
        expect(errors.some((e) => /\$source/.test(e))).toBe(true);
    });

    it("rejects a ref to an undefined binding (static ref-check)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "gainLife",
                        player: "controller",
                        amount: { ref: "$ghost.power" },
                    },
                ] as never,
            })
        );
        expect(errors).toHaveLength(1);
        expect(errors[0]).toMatch(/undefined binding "\$ghost"/);
    });

    it("rejects a ref that reads a binding declared by a LATER Op (snapshot ordering)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "gainLife",
                        player: "controller",
                        amount: { ref: "$c.power" },
                    },
                    { op: "exile", target: { target: 0 }, bind: "$c" },
                ] as never,
            })
        );
        expect(errors.some((e) => /undefined binding "\$c"/.test(e))).toBe(
            true
        );
    });

    it("rejects an unknown property path on a bound object", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    { op: "exile", target: { target: 0 }, bind: "$c" },
                    {
                        op: "gainLife",
                        player: "controller",
                        amount: { ref: "$c.banana" },
                    },
                ] as never,
            })
        );
        expect(errors).toHaveLength(1);
        expect(errors[0]).toMatch(/unknown property path "\.banana"/);
    });

    it("rejects a player property in a numeric position and vice versa", () => {
        const numericMisuse = validateEffectScript(
            host({
                effects: [
                    { op: "exile", target: { target: 0 }, bind: "$c" },
                    {
                        op: "gainLife",
                        player: "controller",
                        amount: { ref: "$c.controller" },
                    },
                ] as never,
            })
        );
        expect(numericMisuse[0]).toMatch(/number position/);

        const playerMisuse = validateEffectScript(
            host({
                effects: [
                    { op: "exile", target: { target: 0 }, bind: "$c" },
                    {
                        op: "gainLife",
                        player: { ref: "$c.power" },
                        amount: 1,
                    },
                ] as never,
            })
        );
        expect(playerMisuse[0]).toMatch(/player position/);
    });

    it("rejects a bad count spec (unknown zone / bad controller)", () => {
        for (const bad of [
            {
                op: "draw",
                player: "controller",
                count: { count: { zone: "moon", controller: "controller" } },
            },
            {
                op: "draw",
                player: "controller",
                count: { count: { zone: "battlefield", controller: "nobody" } },
            },
        ] as never[]) {
            const errors = validateEffectScript(host({ effects: [bad] }));
            expect(errors.length, JSON.stringify(bad)).toBeGreaterThan(0);
        }
    });

    it("rejects `bind` on an Op that does not support it (frozen grammar)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "gainLife",
                        player: "controller",
                        amount: 1,
                        bind: "$x",
                    },
                ] as never,
            })
        );
        expect(errors.some((e) => /unknown field "bind".*frozen/.test(e))).toBe(
            true
        );
    });
});

describe("validateEffectScript — mutual exclusivity per effect site", () => {
    const effects: EffectOp[] = [
        { op: "gainLife", player: "controller", amount: 1 },
    ];

    it("rejects effects[] combined with resolve", () => {
        const errors = validateEffectScript(
            host({ effects, resolve: () => {} })
        );
        expect(errors.some((e) => /effects\[\] and resolve/.test(e))).toBe(
            true
        );
    });

    it("rejects effects[] combined with resolveSteps", () => {
        const errors = validateEffectScript(
            host({ effects, resolveSteps: [() => {}] })
        );
        expect(errors.some((e) => /effects\[\] and resolveSteps/.test(e))).toBe(
            true
        );
    });

    it("rejects effects[] combined with the effect shorthand", () => {
        const errors = validateEffectScript(
            host({ effects, effect: "destroy-target" })
        );
        expect(errors.some((e) => /effects\[\] and effect/.test(e))).toBe(true);
    });

    it("rejects effects[] combined with modes", () => {
        const errors = validateEffectScript(
            host({
                effects,
                modes: [{ id: "m1", label: "Mode", oracleText: "..." }],
            })
        );
        expect(errors.some((e) => /effects\[\] and modes/.test(e))).toBe(true);
    });
});

describe("validateAiEffectsScript / validateAbilityAiEffectsScript — AI-only shadow scripts (PRD #1423, issue #1431/#1514)", () => {
    it("trivially passes a card with no aiEffects", () => {
        expect(validateAiEffectsScript(host({ resolve: () => {} }))).toEqual(
            []
        );
    });

    it("accepts a well-formed shadow script on a resolve()-only card (coexistence is legal)", () => {
        const errors = validateAiEffectsScript(
            host({
                resolve: () => {},
                aiEffects: [{ op: "dealDamage", amount: 3, to: { target: 0 } }],
            })
        );
        expect(errors).toEqual([]);
    });

    it("rejects an unknown Op name in aiEffects (Mechanics Registry is still the authority)", () => {
        const errors = validateAiEffectsScript(
            host({
                resolve: () => {},
                aiEffects: [{ op: "vaproize", amount: 1 } as never],
            })
        );
        expect(errors).toHaveLength(1);
        expect(errors[0]).toMatch(/unknown Op "vaproize"/);
        expect(errors[0]).toContain("aiEffects");
    });

    it("rejects an unknown Op in a cast-time mode's aiEffects (CR 700.2)", () => {
        const errors = validateAiEffectsScript(
            host({
                modes: [
                    {
                        id: "burn",
                        label: "Burn",
                        oracleText: "Deal 3 damage to target creature.",
                        resolve: () => {},
                        aiEffects: [{ op: "vaproize", amount: 1 } as never],
                    },
                    {
                        id: "exile",
                        label: "Exile",
                        oracleText: "Exile target artifact.",
                        resolve: () => {},
                        aiEffects: [{ op: "exile", target: { target: 0 } }],
                    },
                ],
            })
        );
        expect(errors).toHaveLength(1);
        expect(errors[0]).toMatch(/mode "burn" aiEffects/);
        expect(errors[0]).toMatch(/unknown Op "vaproize"/);
    });

    it("rejects a dangling ref in aiEffects (same ref/binding integrity check as effects[])", () => {
        const errors = validateAiEffectsScript(
            host({
                resolve: () => {},
                aiEffects: [
                    { op: "destroy", target: { ref: "$nope.foo" } } as never,
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
    });

    it("rejects a non-JSON-pure value in aiEffects (ADR 0046 purity)", () => {
        const errors = validateAiEffectsScript(
            host({
                resolve: () => {},
                aiEffects: [
                    { op: "draw", player: "controller", count: () => 1 },
                ] as never,
            })
        );
        expect(errors.length).toBeGreaterThan(0);
    });

    it("rejects an empty aiEffects[]", () => {
        const errors = validateAiEffectsScript(
            host({ resolve: () => {}, aiEffects: [] })
        );
        expect(errors[0]).toMatch(/must not be empty/);
    });

    it("does NOT flag coexistence with resolve/resolveSteps/effect/modes as an error (shadow scripts are legitimate alongside them)", () => {
        const validAiEffects: EffectOp[] = [
            { op: "gainLife", player: "controller", amount: 1 },
        ];
        expect(
            validateAiEffectsScript(
                host({ resolve: () => {}, aiEffects: validAiEffects })
            )
        ).toEqual([]);
        expect(
            validateAiEffectsScript(
                host({ resolveSteps: [() => {}], aiEffects: validAiEffects })
            )
        ).toEqual([]);
        expect(
            validateAiEffectsScript(
                host({
                    effect: "destroy-target",
                    aiEffects: validAiEffects,
                })
            )
        ).toEqual([]);
    });

    it("ability-site: trivially passes an ability with no aiEffects", () => {
        expect(
            validateAbilityAiEffectsScript({ id: "a1" }, "Test (id)")
        ).toEqual([]);
    });

    it("ability-site: accepts a well-formed shadow script alongside resolve()", () => {
        const errors = validateAbilityAiEffectsScript(
            {
                id: "a1",
                resolve: () => {},
                aiEffects: [
                    { op: "gainLife", player: "controller", amount: 2 },
                ],
            },
            "Test (id)"
        );
        expect(errors).toEqual([]);
    });

    it("ability-site: rejects an unknown Op name in aiEffects", () => {
        const errors = validateAbilityAiEffectsScript(
            {
                id: "a1",
                resolve: () => {},
                aiEffects: [{ op: "vaproize", amount: 1 } as never],
            },
            "Test (id)"
        );
        expect(errors).toHaveLength(1);
        expect(errors[0]).toMatch(/unknown Op "vaproize"/);
        expect(errors[0]).toContain("aiEffects");
    });

    it("ability-site: accepts an $event ref at a trigger site (same $event scope as a real effects[] script)", () => {
        const errors = validateAbilityAiEffectsScript(
            {
                id: "trig",
                resolve: () => {},
                aiEffects: [
                    { op: "destroy", target: { ref: "$event.blockerId" } },
                ],
            },
            "Test (id)",
            "BLOCKERS_CONFIRMED"
        );
        expect(errors).toEqual([]);
    });
});

describe("validateEffectScript — JSON purity (ADR 0046)", () => {
    it("rejects non-finite numbers", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    { op: "gainLife", player: "controller", amount: NaN },
                ] as never,
            })
        );
        expect(errors.some((e) => /non-finite|invalid value/.test(e))).toBe(
            true
        );
    });

    it("rejects non-plain-JSON values (RegExp, functions, undefined holes)", () => {
        for (const impure of [
            { op: "destroy", target: /x/ },
            { op: "draw", player: "controller", count: () => 1 },
            {
                op: "gainLife",
                player: "controller",
                amount: 1,
                note: undefined,
            },
        ] as never[]) {
            const errors = validateEffectScript(host({ effects: [impure] }));
            expect(errors.length, JSON.stringify(impure)).toBeGreaterThan(0);
        }
    });

    it("a valid script round-trips through JSON.stringify unchanged", () => {
        expect(JSON.parse(JSON.stringify(validScript))).toEqual(validScript);
    });
});

describe("Op coverage guard — registry ↔ interpreter ↔ validator (1:1)", () => {
    const registryOps = EFFECT_OP_REGISTRY.map((row) => row.op).sort();

    it("Op names in EFFECT_OP_REGISTRY are unique", () => {
        expect(new Set(registryOps).size).toBe(registryOps.length);
    });

    it("every registered Op has an interpreter executor, and vice versa", () => {
        expect(Object.keys(OP_EXECUTORS).sort()).toEqual(registryOps);
    });

    it("every registered Op has a validator field schema, and vice versa", () => {
        expect([...SCHEMA_OP_NAMES].sort()).toEqual(registryOps);
    });

    it("every registered Op carries a CR reference and a SpellContext binding", () => {
        // The frozen STRUCTURAL constructs (ADR 0045: bind / ref / if / forEach)
        // are registered for the coverage guard but bind to interpreter control
        // flow, not a SpellContext primitive — they are exempt from the
        // primitive-binding requirement (they have no game-action primitive).
        const STRUCTURAL_OPS = new Set(["if", "forEach"]);
        for (const row of EFFECT_OP_REGISTRY) {
            expect(row.cr, row.op).toMatch(/^\d+\.\d+/);
            if (STRUCTURAL_OPS.has(row.op)) continue;
            expect(row.binding, row.op).toMatch(/^SpellContext\./);
        }
    });
});

// --- choice / discard Ops (issue #805) ---------------------------------------

describe("validateEffectScript — choice Op (CR 608.2 / 101.4, issue #805)", () => {
    const choiceOp: EffectOp = {
        op: "choice",
        kind: "discard-hand",
        player: { target: 0 },
        zone: "hand",
        count: 2,
        prompt: "Discard two cards.",
        bind: "$picked",
    };
    const discardOp: EffectOp = {
        op: "discard",
        player: { target: 0 },
        cards: { ref: "$picked" },
    };

    it("accepts a well-formed choice → discard script (Mind Rot shape)", () => {
        expect(
            validateEffectScript(host({ effects: [choiceOp, discardOp] }))
        ).toEqual([]);
    });

    it("rejects a choice kind outside the scriptable allow-list", () => {
        const errors = validateEffectScript(
            host({
                effects: [{ ...choiceOp, kind: "untap-pick" } as never],
            })
        );
        expect(errors.some((e) => /field "kind"/.test(e))).toBe(true);
    });

    it("rejects a choice without a bind (a choice whose picks nothing consumes is meaningless)", () => {
        const noBind = { ...(choiceOp as never as Record<string, unknown>) };
        delete noBind.bind;
        const errors = validateEffectScript(
            host({ effects: [noBind] as never })
        );
        expect(errors.some((e) => /missing field "bind"/.test(e))).toBe(true);
    });

    // issue #677 broadened `filter` to zone "library" and "hand" too (both
    // hidden-to-the-opponent zones the interpreter precomputes an explicit
    // `candidateIds` allow-list for); issue #680 broadened it to "graveyard"
    // too (Titania's "a LAND card", Exhume's "a CREATURE card") — the
    // interpreter's graveyard branch now precomputes the same allow-list from
    // the filter, so every zone accepts one.
    it("accepts a filter on the graveyard zone (issue #680 — Titania, Exhume)", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            ...choiceOp,
                            kind: "choose-graveyard-card",
                            zone: "graveyard",
                            filter: { type: "Creature" },
                        } as never,
                    ],
                })
            )
        ).toEqual([]);
        // ... and on the battlefield too.
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            ...choiceOp,
                            kind: "sacrifice-permanents",
                            zone: "battlefield",
                            filter: { type: "Creature" },
                        } as never,
                    ],
                })
            )
        ).toEqual([]);
    });

    // issue #897 — the OR-ACROSS-fields `any` clause list (Magda, Brazen
    // Outlaw's "an artifact or Dragon card": `type: "Artifact"` OR
    // `subtype: "Dragon"`, two different fields).
    it("accepts a filter with a disjunctive any clause (issue #897)", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            ...choiceOp,
                            zone: "library",
                            filter: {
                                any: [
                                    { type: "Artifact" },
                                    { subtype: "Dragon" },
                                ],
                            },
                        } as never,
                    ],
                })
            )
        ).toEqual([]);
    });

    it("rejects an any clause that isn't a non-empty array of valid filters", () => {
        const emptyArray = validateEffectScript(
            host({
                effects: [
                    {
                        ...choiceOp,
                        zone: "library",
                        filter: { any: [] },
                    } as never,
                ],
            })
        );
        expect(emptyArray.some((e) => /field "filter"/.test(e))).toBe(true);

        const malformedClause = validateEffectScript(
            host({
                effects: [
                    {
                        ...choiceOp,
                        zone: "library",
                        filter: { any: [{ type: 123 }] },
                    } as never,
                ],
            })
        );
        expect(malformedClause.some((e) => /field "filter"/.test(e))).toBe(
            true
        );
    });

    it("rejects duplicate binding names (the persisted binding store is keyed by name)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    { op: "destroy", target: { target: 0 }, bind: "$x" },
                    { ...choiceOp, bind: "$x" } as never,
                ],
            })
        );
        expect(
            errors.some((e) => /re-declares an existing binding/.test(e))
        ).toBe(true);
    });

    it("rejects a picks ref carrying a property path", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    choiceOp,
                    {
                        op: "discard",
                        player: { target: 0 },
                        cards: { ref: "$picked.power" },
                    } as never,
                ],
            })
        );
        expect(errors.some((e) => /field "cards"/.test(e))).toBe(true);
    });

    it("rejects a picks ref naming an undefined or later binding", () => {
        const errors = validateEffectScript(
            host({ effects: [discardOp, choiceOp] })
        );
        expect(
            errors.some((e) =>
                /references undefined binding "\$picked"/.test(e)
            )
        ).toBe(true);
    });

    it("rejects a picks position reading a SNAPSHOT binding (family mismatch)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    { op: "exile", target: { target: 0 }, bind: "$gone" },
                    {
                        op: "discard",
                        player: "controller",
                        cards: { ref: "$gone" },
                    },
                ],
            })
        );
        expect(
            errors.some((e) =>
                /names a snapshot binding in a picks position/.test(e)
            )
        ).toBe(true);
    });

    it("rejects a numeric/player position reading a PICKS binding (family mismatch)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    choiceOp,
                    {
                        op: "gainLife",
                        player: "controller",
                        amount: { ref: "$picked.power" },
                    },
                ],
            })
        );
        expect(
            errors.some((e) =>
                /names a picks binding in a number position/.test(e)
            )
        ).toBe(true);
    });

    it("still accepts snapshot refs across a choice (bind across suspended resolution)", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        { op: "exile", target: { target: 0 }, bind: "$gone" },
                        {
                            ...choiceOp,
                            player: "controller",
                        } as never,
                        {
                            op: "discard",
                            player: "controller",
                            cards: { ref: "$picked" },
                        },
                        {
                            op: "gainLife",
                            player: { ref: "$gone.controller" },
                            amount: { ref: "$gone.power" },
                        },
                    ],
                })
            )
        ).toEqual([]);
    });
});

// --- addMana computed amounts (CR 106.1) -----------------------------------

describe("validateEffectScript — addMana per-colour amount (CR 106.1)", () => {
    const addMana = (mana: Record<string, unknown>): EffectOp =>
        ({ op: "addMana", mana }) as never;

    it("accepts a fixed integer and a computed EffectValue per colour", () => {
        expect(
            validateEffectScript(host({ effects: [addMana({ B: 3 })] }))
        ).toEqual([]);
        expect(
            validateEffectScript(
                host({
                    effects: [
                        addMana({
                            B: 1,
                            U: {
                                count: {
                                    zone: "battlefield",
                                    controller: "opponent",
                                    filter: { subtype: "Island" },
                                },
                            },
                        }),
                    ],
                })
            )
        ).toEqual([]);
    });

    it("rejects a non-positive fixed amount, a fractional one and a non-value object", () => {
        for (const bad of [0, -1, 1.5, { nonsense: 1 }, "2"]) {
            expect(
                validateEffectScript(host({ effects: [addMana({ U: bad })] }))
                    .length
            ).toBeGreaterThan(0);
        }
    });

    it("rejects a generic key and an empty pool", () => {
        expect(
            validateEffectScript(host({ effects: [addMana({ X: 1 })] })).length
        ).toBeGreaterThan(0);
        expect(
            validateEffectScript(host({ effects: [addMana({})] })).length
        ).toBeGreaterThan(0);
    });
});

// --- EffectCardFilter.manaCostEquals (issue #1881, ADR 0078 decision 8) ----

describe("validateEffectScript — EffectCardFilter.manaCostEquals (issue #1881)", () => {
    const libraryChoiceOp = (filter: Record<string, unknown>): EffectOp =>
        ({
            op: "choice",
            kind: "search-library",
            player: "controller",
            zone: "library",
            filter,
            count: { min: 0, max: 1 },
            prompt: "Search your library for a card.",
            bind: "$picked",
        }) as never;

    it("accepts a scalar ManaCost clause, including generic/xFactor/phyrexian/hybrid pips", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [libraryChoiceOp({ manaCostEquals: {} })],
                })
            )
        ).toEqual([]);
        expect(
            validateEffectScript(
                host({
                    effects: [libraryChoiceOp({ manaCostEquals: { X: 1 } })],
                })
            )
        ).toEqual([]);
        expect(
            validateEffectScript(
                host({
                    effects: [libraryChoiceOp({ manaCostEquals: { X: "X" } })],
                })
            )
        ).toEqual([]);
        expect(
            validateEffectScript(
                host({
                    effects: [
                        libraryChoiceOp({
                            manaCostEquals: {
                                generic: 2,
                                B: 1,
                                xFactor: 2,
                                phyrexian: { U: 1 },
                                hybrid: [["B", "G"]],
                            },
                        }),
                    ],
                })
            )
        ).toEqual([]);
    });

    it("accepts a non-empty array clause (OR, mirroring subtype/type/color)", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        libraryChoiceOp({
                            manaCostEquals: [{}, { X: 1 }],
                        }),
                    ],
                })
            )
        ).toEqual([]);
    });

    it("rejects an empty array clause", () => {
        const errors = validateEffectScript(
            host({
                effects: [libraryChoiceOp({ manaCostEquals: [] })],
            })
        );
        expect(errors.some((e) => /field "filter"/.test(e))).toBe(true);
    });

    it("rejects a malformed pip (negative / non-integer)", () => {
        const negative = validateEffectScript(
            host({
                effects: [libraryChoiceOp({ manaCostEquals: { W: -1 } })],
            })
        );
        expect(negative.some((e) => /field "filter"/.test(e))).toBe(true);

        const fractional = validateEffectScript(
            host({
                effects: [libraryChoiceOp({ manaCostEquals: { W: 1.5 } })],
            })
        );
        expect(fractional.some((e) => /field "filter"/.test(e))).toBe(true);
    });

    it("rejects an unrecognised key inside the ManaCost value (fail closed)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    libraryChoiceOp({ manaCostEquals: { notAManaKey: 1 } }),
                ],
            })
        );
        expect(errors.some((e) => /field "filter"/.test(e))).toBe(true);
    });

    it("rejects a malformed hybrid pip (wrong arity / non-colour entry)", () => {
        const wrongArity = validateEffectScript(
            host({
                effects: [
                    libraryChoiceOp({
                        manaCostEquals: { hybrid: [["B"]] },
                    }),
                ],
            })
        );
        expect(wrongArity.some((e) => /field "filter"/.test(e))).toBe(true);

        const notAColor = validateEffectScript(
            host({
                effects: [
                    libraryChoiceOp({
                        manaCostEquals: { hybrid: [["B", "Z"]] },
                    }),
                ],
            })
        );
        expect(notAColor.some((e) => /field "filter"/.test(e))).toBe(true);
    });

    it("rejects a malformed phyrexian pip map", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    libraryChoiceOp({
                        manaCostEquals: { phyrexian: { Z: 1 } },
                    }),
                ],
            })
        );
        expect(errors.some((e) => /field "filter"/.test(e))).toBe(true);
    });
});

// --- EffectCardFilter.color — the dynamic sacrificed-colours shape ----------
// (CR 105.2 / 608.2h, issue #3806)
//
// `color` accepts a literal colour (or array) OR the cost-sacrificed
// permanent's last-known colours. The whole design defence of the shared
// `{ sacrificed: { read } }` vocabulary is that its two `read` literals are
// DISJOINT — `"colors"` is not in `EffectSacrificedValue`'s numeric union
// ("manaValue" | "power" | "toughness") and vice versa — because
// `resolveValue`'s `sacrificed` branch (`gre/effects/interpreter.ts`) is a
// ternary chain that FALLS THROUGH to `getAdditionalSacrificeMv()`: a colour
// read admitted in a numeric position would silently become a mana value.
// `tsc` is the first gate; these are the second, and they are what reds if a
// future widening loosens either union.
describe("EffectCardFilter.color — { sacrificed: { read: 'colors' } } (issue #3806)", () => {
    const discardOp = (filter: Record<string, unknown>): EffectOp =>
        ({
            op: "discard",
            player: "opponent",
            filter,
        }) as never;

    it("accepts the literal shapes and the dynamic sacrificed-colours shape", () => {
        for (const color of [
            "B",
            ["B", "R"],
            { sacrificed: { read: "colors" } },
        ]) {
            expect(
                validateEffectScript(host({ effects: [discardOp({ color })] }))
            ).toEqual([]);
        }
    });

    it("REJECTS a numeric sacrificed read in the colour position", () => {
        for (const read of ["manaValue", "power", "toughness"]) {
            const errors = validateEffectScript(
                host({
                    effects: [discardOp({ color: { sacrificed: { read } } })],
                })
            );
            expect(errors.length).toBeGreaterThan(0);
        }
    });

    it("REJECTS a malformed dynamic shape — extra key, wrong key, bare string", () => {
        for (const color of [
            { sacrificed: { read: "colors", plus: 1 } },
            { sacrificed: { read: "colors" }, of: "controller" },
            { sacrificed: { reads: "colors" } },
            { sacrificed: "colors" },
            "colors",
        ]) {
            const errors = validateEffectScript(
                host({ effects: [discardOp({ color })] })
            );
            expect(errors.length).toBeGreaterThan(0);
        }
    });

    it("REJECTS the colours read in a NUMERIC value position (the fall-through trap)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "dealDamage",
                        amount: { sacrificed: { read: "colors" } },
                        to: { target: 0 },
                    } as never,
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
    });
});

describe("EffectCardFilter.color — { manaSpent: { read: 'colors' } } (issue #5410)", () => {
    const choiceOp = (color: unknown): EffectOp =>
        ({
            op: "choice",
            kind: "choose-permanents",
            player: "controller",
            zone: "battlefield",
            allControllers: true,
            filter: { color },
            count: 1,
            prompt: "Choose a source",
            bind: "$src",
        }) as never;

    it("accepts the dynamic mana-spent-colours shape", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [choiceOp({ manaSpent: { read: "colors" } })],
                })
            )
        ).toEqual([]);
    });

    it("REJECTS a malformed mana-spent shape", () => {
        for (const color of [
            { manaSpent: { read: "colors", plus: 1 } },
            { manaSpent: { read: "colors" }, of: "controller" },
            { manaSpent: { read: "amount" } },
            { manaSpent: "colors" },
        ]) {
            const errors = validateEffectScript(
                host({ effects: [choiceOp(color)] })
            );
            expect(errors.length).toBeGreaterThan(0);
        }
    });
});

describe("preventDamage all-from-source `to` — a player only (CR 615.1a, issue #5410)", () => {
    const op = (to: unknown): EffectOp =>
        ({
            op: "preventDamage",
            mode: "all-from-source",
            source: { target: 0 },
            to,
        }) as never;

    it("accepts `to: { player }`", () => {
        expect(
            validateEffectScript(
                host({ effects: [op({ player: "controller" })] })
            )
        ).toEqual([]);
    });

    it("REJECTS a permanent recipient, an extra key and a bare player ref", () => {
        for (const to of [
            { target: 0 },
            { player: "controller", target: 0 },
            "controller",
        ]) {
            const errors = validateEffectScript(host({ effects: [op(to)] }));
            expect(errors.length).toBeGreaterThan(0);
        }
    });
});

describe("preventDamage all-from-chosen-source `whenPrevented` (CR 603.7b / 615.1a)", () => {
    const pick: EffectOp = {
        op: "choice",
        kind: "pick-source",
        player: "controller",
        zone: "battlefield-or-stack",
        count: 1,
        prompt: "Choose a source.",
        bind: "$chosen",
    } as never;
    const gain = (amount: unknown): EffectOp =>
        ({ op: "gainLife", player: "controller", amount }) as never;
    const shield = (extra: Record<string, unknown>): EffectOp =>
        ({
            op: "preventDamage",
            mode: "all-from-chosen-source",
            source: { ref: "$chosen" },
            ...extra,
        }) as never;
    const watch = (effects: EffectOp[], more: object = {}) => ({
        oracleText:
            "Whenever damage is prevented this way, gain that much life.",
        effects,
        ...more,
    });
    const errorsOf = (op: EffectOp) =>
        validateEffectScript(host({ effects: [pick, op] }));

    it("accepts the trigger beside `to: { player }`, its body reading `$event.amount`", () => {
        expect(
            errorsOf(
                shield({
                    to: { player: "controller" },
                    whenPrevented: watch([gain({ ref: "$event.amount" })], {
                        sourceColors: ["B", "R"],
                    }),
                })
            )
        ).toEqual([]);
    });

    it("REJECTS the trigger without `to`, a permanent `to` and a malformed trigger", () => {
        for (const extra of [
            { whenPrevented: watch([gain(1)]) },
            { to: { target: 0 } },
            { to: { player: "controller" }, whenPrevented: watch([]) },
            {
                to: { player: "controller" },
                whenPrevented: watch([gain(1)], { sourceColors: [] }),
            },
            {
                to: { player: "controller" },
                whenPrevented: watch([gain(1)], { sourceColors: ["X"] }),
            },
            {
                to: { player: "controller" },
                whenPrevented: watch([gain(1)], { extra: true }),
            },
        ]) {
            expect(errorsOf(shield(extra)).length, JSON.stringify(extra)).toBe(
                1
            );
        }
    });

    it("REJECTS a `$event` field DAMAGE_PREVENTED does not carry, an outer binding and an invalid body Op", () => {
        for (const effects of [
            [gain({ ref: "$event.damagedPlayer" })],
            [gain({ ref: "$chosen.power" })],
            [{ op: "gainLife", player: "controller" } as never],
        ]) {
            expect(
                errorsOf(
                    shield({
                        to: { player: "controller" },
                        whenPrevented: watch(effects),
                    })
                ).length,
                JSON.stringify(effects)
            ).toBeGreaterThan(0);
        }
    });

    it("REJECTS the field on another mode", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "preventDamage",
                        mode: "all-from-source",
                        source: { target: 0 },
                        to: { player: "controller" },
                        whenPrevented: watch([gain(1)]),
                    } as never,
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
    });
});

describe("grantFlashback `card` — a target slot or a forEach member (CR 702.34a)", () => {
    const eachScript = (card: unknown): EffectOp[] => [
        {
            op: "forEach",
            select: { set: "graveyard", controller: "controller" },
            effects: [{ op: "grantFlashback", card } as never],
        },
    ];

    it("accepts a graveyard forEach member's `$each` and an announced slot", () => {
        expect(
            validateEffectScript(
                host({ effects: eachScript({ ref: "$each" }) })
            )
        ).toEqual([]);
        expect(
            validateEffectScript(
                host({
                    effects: [{ op: "grantFlashback", card: { target: 0 } }],
                })
            )
        ).toEqual([]);
    });

    it("REJECTS a `$each` outside a forEach and a malformed selector", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [{ op: "grantFlashback", card: { ref: "$each" } }],
                })
            ).length
        ).toBeGreaterThan(0);
        expect(
            validateEffectScript(host({ effects: eachScript("$each") })).length
        ).toBeGreaterThan(0);
    });
});

describe("grantCastFromGraveyard `card` — a forEach member (CR 601.3)", () => {
    const grant = (card: unknown) =>
        ({
            op: "grantCastFromGraveyard",
            card,
            player: "controller",
            window: "this-turn",
        }) as never;

    it("accepts a graveyard forEach member's `$each`, an announced slot, and no `$each` outside a forEach", () => {
        const errors = (effects: EffectOp[]) =>
            validateEffectScript(host({ effects }));
        expect(
            errors([
                {
                    op: "forEach",
                    select: { set: "graveyard", controller: "controller" },
                    effects: [grant({ ref: "$each" })],
                },
            ])
        ).toEqual([]);
        expect(errors([grant({ target: 0 })])).toEqual([]);
        expect(errors([grant({ ref: "$each" })])).not.toEqual([]);
        // Any other ref there is still a picks ref, which nothing bound.
        expect(errors([grant({ ref: "$nothing" })])).not.toEqual([]);
    });
});

// --- EffectCardFilter.hasAbility — battlefield-only (issue #1097) -----------
//
// `hasAbility` reads the LIVE `staticAbilities` array via `toPermanentFilter`
// / `matchesPermanentFilter` (`gre/effects/interpreter.ts`) — a hidden-zone
// card shape (`matchesCardFilter`, hand/library/graveyard/exile) carries no
// ability data at all, so the field is REJECTED there as a static authoring
// error rather than silently validating and matching every card at runtime
// (the #897 fail-open class this repo already caught once). Pins the
// behaviour at the three sites the field is threaded through:
// `forEach`/`count`'s battlefield-vs-graveyard branch and `choice`'s
// zone-conditional filter.
describe("EffectCardFilter.hasAbility — rejected outside a live battlefield read (issue #1097)", () => {
    it("accepts hasAbility on a forEach permanents (battlefield) selector", () => {
        const effects: EffectOp[] = [
            {
                op: "forEach",
                select: {
                    set: "permanents",
                    zone: "battlefield",
                    filter: { type: "Creature", hasAbility: "flying" },
                },
                effects: [
                    { op: "dealDamage", amount: 1, to: { ref: "$each" } },
                ],
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("rejects hasAbility on a forEach graveyard selector", () => {
        const effects: EffectOp[] = [
            {
                op: "forEach",
                select: {
                    set: "graveyard",
                    controller: "controller",
                    filter: { type: "Creature", hasAbility: "flying" },
                },
                effects: [
                    {
                        op: "moveZone",
                        target: { ref: "$each" },
                        to: "hand",
                    },
                ],
            },
        ];
        const errors = validateEffectScript(host({ effects }));
        expect(errors.some((e) => /field "select"/.test(e))).toBe(true);
    });

    it("accepts hasAbility on a count construct's battlefield zone", () => {
        const effects: EffectOp[] = [
            {
                op: "draw",
                player: "controller",
                count: {
                    count: {
                        zone: "battlefield",
                        controller: "controller",
                        filter: { type: "Creature", hasAbility: "flying" },
                    },
                },
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("rejects hasAbility on a count construct's graveyard zone", () => {
        const effects: EffectOp[] = [
            {
                op: "draw",
                player: "controller",
                count: {
                    count: {
                        zone: "graveyard",
                        controller: "controller",
                        filter: { type: "Creature", hasAbility: "flying" },
                    },
                },
            },
        ];
        const errors = validateEffectScript(host({ effects }));
        expect(errors.length).toBeGreaterThan(0);
    });

    it("accepts hasAbility on a choice Op scoped to zone: battlefield", () => {
        const effects: EffectOp[] = [
            {
                op: "choice",
                kind: "sacrifice-permanents",
                player: { target: 0 },
                zone: "battlefield",
                filter: { type: "Creature", hasAbility: "flying" },
                count: 1,
                prompt: "Sacrifice a creature with flying.",
                bind: "$sac",
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("rejects hasAbility on a choice Op scoped to zone: graveyard", () => {
        const effects: EffectOp[] = [
            {
                op: "choice",
                kind: "choose-graveyard-card",
                player: { target: 0 },
                zone: "graveyard",
                filter: { type: "Creature", hasAbility: "flying" },
                count: 1,
                prompt: "Choose a creature card with flying.",
                bind: "$picked",
            },
        ];
        const errors = validateEffectScript(host({ effects }));
        expect(
            errors.some((e) =>
                /filter\.hasAbility.*zone: "battlefield"/.test(e)
            )
        ).toBe(true);
    });
});

// --- EffectCardFilter.excludeAbility — battlefield-only (issue #4310) -------
//
// The exclusion twin of `hasAbility`, gated at exactly the same sites: a
// hidden-zone card carries no ability data, so `matchesCardFilter` would ignore
// the field and match every card (fail OPEN).
describe("EffectCardFilter.excludeAbility — rejected outside a live battlefield read (issue #4310)", () => {
    it("accepts excludeAbility on a forEach permanents (battlefield) selector", () => {
        const effects: EffectOp[] = [
            {
                op: "forEach",
                select: {
                    set: "permanents",
                    zone: "battlefield",
                    filter: { type: "Creature", excludeAbility: "flying" },
                },
                effects: [
                    { op: "dealDamage", amount: 1, to: { ref: "$each" } },
                ],
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("rejects excludeAbility on a forEach graveyard selector", () => {
        const effects: EffectOp[] = [
            {
                op: "forEach",
                select: {
                    set: "graveyard",
                    controller: "controller",
                    filter: { type: "Creature", excludeAbility: "flying" },
                },
                effects: [
                    {
                        op: "moveZone",
                        target: { ref: "$each" },
                        to: "hand",
                    },
                ],
            },
        ];
        const errors = validateEffectScript(host({ effects }));
        expect(errors.some((e) => /field "select"/.test(e))).toBe(true);
    });

    it("rejects excludeAbility on a choice Op scoped to zone: graveyard", () => {
        const effects: EffectOp[] = [
            {
                op: "choice",
                kind: "choose-graveyard-card",
                player: { target: 0 },
                zone: "graveyard",
                filter: { type: "Creature", excludeAbility: "flying" },
                count: 1,
                prompt: "Choose a creature card without flying.",
                bind: "$picked",
            },
        ];
        const errors = validateEffectScript(host({ effects }));
        expect(
            errors.some((e) =>
                /filter\.excludeAbility.*zone: "battlefield"/.test(e)
            )
        ).toBe(true);
    });
});

// --- EffectCardFilter.isAttacking — battlefield-only (issue #1097) ----------
//
// `isAttacking` is `hasAbility`'s combat-role sibling: it reads the LIVE
// `isAttacking` flag via `toPermanentFilter` / `matchesPermanentFilter`
// (`gre/effects/interpreter.ts`) — a hidden-zone card shape has no combat
// role at all, so the field is REJECTED there exactly like `hasAbility` is.
// Pins the same three sites `hasAbility`'s own describe block above pins.
describe("EffectCardFilter.isAttacking — rejected outside a live battlefield read (issue #1097)", () => {
    it("accepts isAttacking on a forEach permanents (battlefield) selector", () => {
        const effects: EffectOp[] = [
            {
                op: "forEach",
                select: {
                    set: "permanents",
                    zone: "battlefield",
                    filter: { type: "Creature", isAttacking: true },
                },
                effects: [{ op: "skipNextUntap", target: { ref: "$each" } }],
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    // CR 702.49a (issue #2390) — the Ninjutsu hand source. Both riders are
    // narrow on purpose: `from: "hand"` and `attacking` mean nothing except
    // for one object entering the battlefield, and a shape that validated
    // elsewhere would be a second way to say something the Op cannot do.
    it('accepts from: "hand" with to: "battlefield" on the target shape', () => {
        const effects: EffectOp[] = [
            {
                op: "moveZone",
                target: { ref: "$source" },
                from: "hand",
                to: "battlefield",
                tapped: true,
                attacking: true,
            },
        ];
        expect(
            validateAbilityEffectScript(host({ effects }), "Test Card")
        ).toEqual([]);
    });

    it('rejects from: "hand" with any other destination', () => {
        const effects: EffectOp[] = [
            {
                op: "moveZone",
                target: { ref: "$source" },
                from: "hand",
                to: "graveyard",
            },
        ];
        const errors = validateAbilityEffectScript(
            host({ effects }),
            "Test Card"
        );
        expect(errors.some((e) => /field "from"/.test(e))).toBe(true);
    });

    // CR 603.7a + CR 700.4 — the one non-reanimating departed-object move: a
    // delayed dies trigger exiling the card the watched creature became.
    it('accepts from: "graveyard" with to: "exile" on a snapshot ref', () => {
        const effects: EffectOp[] = [
            {
                op: "moveZone",
                target: { ref: "$source" },
                from: "graveyard",
                to: "exile",
            },
        ];
        expect(
            validateAbilityEffectScript(host({ effects }), "Test Card")
        ).toEqual([]);
    });

    it('rejects from: "exile" or "graveyard" with any other non-battlefield destination', () => {
        for (const [from, to] of [
            ["exile", "hand"],
            ["exile", "library"],
            ["graveyard", "library-top"],
        ] as const) {
            const errors = validateAbilityEffectScript(
                host({
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            from,
                            to,
                        },
                    ],
                }),
                "Test Card"
            );
            expect(errors.some((e) => /field "from"/.test(e))).toBe(true);
        }
    });

    it('admits from: "graveyard" into the library — a swept target shuffled back (CR 701.24a)', () => {
        const errors = validateAbilityEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        target: { ref: "$source" },
                        from: "graveyard",
                        to: "library",
                    },
                ],
            }),
            "Test Card"
        );
        expect(errors.filter((e) => /field "from"/.test(e))).toEqual([]);
    });

    it("rejects attacking outside the target shape into the battlefield", () => {
        const effects: EffectOp[] = [
            {
                op: "moveZone",
                target: { ref: "$source" },
                from: "hand",
                to: "battlefield",
                attacking: true,
            },
        ];
        expect(
            validateAbilityEffectScript(host({ effects }), "Test Card")
        ).toEqual([]);
        const onHand: EffectOp[] = [
            {
                op: "moveZone",
                target: { ref: "$source" },
                to: "hand",
                attacking: true,
            } as EffectOp,
        ];
        const errors = validateAbilityEffectScript(
            host({ effects: onHand }),
            "Test Card"
        );
        expect(errors.some((e) => /field "attacking"/.test(e))).toBe(true);
    });

    it("rejects isAttacking on a forEach graveyard selector", () => {
        const effects: EffectOp[] = [
            {
                op: "forEach",
                select: {
                    set: "graveyard",
                    controller: "controller",
                    filter: { type: "Creature", isAttacking: true },
                },
                effects: [
                    {
                        op: "moveZone",
                        target: { ref: "$each" },
                        to: "hand",
                    },
                ],
            },
        ];
        const errors = validateEffectScript(host({ effects }));
        expect(errors.some((e) => /field "select"/.test(e))).toBe(true);
    });

    it("accepts isAttacking on a count construct's battlefield zone", () => {
        const effects: EffectOp[] = [
            {
                op: "draw",
                player: "controller",
                count: {
                    count: {
                        zone: "battlefield",
                        controller: "controller",
                        filter: { type: "Creature", isAttacking: true },
                    },
                },
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("rejects isAttacking on a count construct's graveyard zone", () => {
        const effects: EffectOp[] = [
            {
                op: "draw",
                player: "controller",
                count: {
                    count: {
                        zone: "graveyard",
                        controller: "controller",
                        filter: { type: "Creature", isAttacking: true },
                    },
                },
            },
        ];
        const errors = validateEffectScript(host({ effects }));
        expect(errors.length).toBeGreaterThan(0);
    });

    it("accepts isAttacking on a choice Op scoped to zone: battlefield", () => {
        const effects: EffectOp[] = [
            {
                op: "choice",
                kind: "sacrifice-permanents",
                player: { target: 0 },
                zone: "battlefield",
                filter: { type: "Creature", isAttacking: true },
                count: 1,
                prompt: "Sacrifice an attacking creature.",
                bind: "$sac",
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("rejects isAttacking on a choice Op scoped to zone: graveyard", () => {
        const effects: EffectOp[] = [
            {
                op: "choice",
                kind: "choose-graveyard-card",
                player: { target: 0 },
                zone: "graveyard",
                filter: { type: "Creature", isAttacking: true },
                count: 1,
                prompt: "Choose an attacking creature card.",
                bind: "$picked",
            },
        ];
        const errors = validateEffectScript(host({ effects }));
        expect(
            errors.some((e) =>
                /filter\.isAttacking.*zone: "battlefield"/.test(e)
            )
        ).toBe(true);
    });
});

// --- EffectCardFilter.controlledSinceTurnStart — battlefield-only
// (issue #1944) --------------------------------------------------------------
//
// The third sibling of `hasAbility`/`isAttacking`: Keldon Twilight's "…that
// they controlled since the beginning of the turn" reads a LIVE permanent's
// controller against the turn-scoped control-continuity ledger
// (`gre/controlContinuity.ts`) via `toPermanentFilter`. A card in a hidden
// zone has no controller at all (CR 108.4), so the field is REJECTED there
// rather than silently matching every card.
describe("EffectCardFilter.controlledSinceTurnStart — rejected outside a live battlefield read (issue #1944)", () => {
    it("accepts it on a choice Op scoped to zone: battlefield", () => {
        const effects: EffectOp[] = [
            {
                op: "choice",
                kind: "sacrifice-permanents",
                player: { target: 0 },
                zone: "battlefield",
                filter: { type: "Creature", controlledSinceTurnStart: true },
                count: 1,
                prompt: "Sacrifice a creature you have held all turn.",
                bind: "$sac",
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("rejects it on a choice Op scoped to zone: graveyard", () => {
        const effects: EffectOp[] = [
            {
                op: "choice",
                kind: "choose-graveyard-card",
                player: { target: 0 },
                zone: "graveyard",
                filter: { type: "Creature", controlledSinceTurnStart: true },
                count: 1,
                prompt: "Choose a creature card.",
                bind: "$picked",
            },
        ];
        const errors = validateEffectScript(host({ effects }));
        expect(
            errors.some((e) =>
                /filter\.controlledSinceTurnStart.*zone: "battlefield"/.test(e)
            )
        ).toBe(true);
    });

    it("rejects it on a forEach graveyard selector", () => {
        const effects: EffectOp[] = [
            {
                op: "forEach",
                select: {
                    set: "graveyard",
                    controller: "controller",
                    filter: {
                        type: "Creature",
                        controlledSinceTurnStart: true,
                    },
                },
                effects: [
                    { op: "moveZone", target: { ref: "$each" }, to: "hand" },
                ],
            },
        ];
        const errors = validateEffectScript(host({ effects }));
        expect(errors.some((e) => /field "select"/.test(e))).toBe(true);
    });

    it("accepts it on a forEach permanents (battlefield) selector", () => {
        const effects: EffectOp[] = [
            {
                op: "forEach",
                select: {
                    set: "permanents",
                    zone: "battlefield",
                    filter: {
                        type: "Creature",
                        controlledSinceTurnStart: true,
                    },
                },
                effects: [{ op: "skipNextUntap", target: { ref: "$each" } }],
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });
});

// --- EffectCardFilter.excludeSource — battlefield-only (issue #2373) --------
//
// `excludeSource` ("another creature or an artifact", Gut, True Soul Zealot)
// is `hasAbility`'s self-identity sibling: it propagates onto
// `PermanentFilter.excludeInstanceIds` via `toPermanentFilter` — a hidden-zone
// card shape (`matchesCardFilter`) has no source-identity comparison to make
// at all, so the field is REJECTED there exactly like `hasAbility` is. Only
// wired through the `choice` Op today (the site Gut needs); pins that one
// site's accept/reject pair.
describe("EffectCardFilter.excludeSource — rejected outside a live battlefield read (issue #2373)", () => {
    it("accepts excludeSource on a choice Op scoped to zone: battlefield", () => {
        const effects: EffectOp[] = [
            {
                op: "choice",
                kind: "sacrifice-permanents",
                player: { target: 0 },
                zone: "battlefield",
                filter: { type: "Creature", excludeSource: true },
                count: { min: 0, max: 1 },
                prompt: "Sacrifice another creature.",
                bind: "$sac",
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("rejects excludeSource on a choice Op scoped to zone: graveyard", () => {
        const effects: EffectOp[] = [
            {
                op: "choice",
                kind: "choose-graveyard-card",
                player: { target: 0 },
                zone: "graveyard",
                filter: { type: "Creature", excludeSource: true },
                count: 1,
                prompt: "Choose a creature card.",
                bind: "$picked",
            },
        ];
        const errors = validateEffectScript(host({ effects }));
        expect(
            errors.some((e) =>
                /filter\.excludeSource.*zone: "battlefield"/.test(e)
            )
        ).toBe(true);
    });

    it("accepts excludeSource nested inside an `any` clause (Gut's own shape)", () => {
        const effects: EffectOp[] = [
            {
                op: "choice",
                kind: "sacrifice-permanents",
                player: { target: 0 },
                zone: "battlefield",
                filter: {
                    any: [
                        { type: "Creature", excludeSource: true },
                        { type: "Artifact" },
                    ],
                },
                count: { min: 0, max: 1 },
                prompt: "Sacrifice another creature or an artifact.",
                bind: "$sac",
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });
});

// --- EffectCardFilter.manaCostEquals — REJECTED on a live battlefield read
// (issue #1898 finding 3) ----------------------------------------------------
//
// The INVERSE of the `hasAbility`/`isAttacking` describe blocks right above:
// those two fields are honest ONLY for `zone: "battlefield"` and rejected
// elsewhere; `manaCostEquals` is honest ONLY for a hidden-zone card shape
// (`matchesCardFilter`'s `card.cost`, read off the registry by `getHandCards`/
// `getLibraryCards`/`getGraveyardCards`/`getExileCards`) and must be REJECTED
// for `zone: "battlefield"` — `toPermanentFilter` (`gre/effects/
// interpreter.ts`) has no mapping for it at all, so an unguarded acceptance
// would validate cleanly and then silently match EVERY permanent at runtime
// (the exact fail-open hole this ticket exists to close). Pins the same
// selector sites `hasAbility`/`isAttacking` pin, PLUS `objectMatchesFilter`
// (always a live battlefield read, no zone field to switch on at all).
describe("EffectCardFilter.manaCostEquals — rejected on a live battlefield read (issue #1898 finding 3)", () => {
    it("accepts manaCostEquals on a forEach graveyard selector", () => {
        const effects: EffectOp[] = [
            {
                op: "forEach",
                select: {
                    set: "graveyard",
                    controller: "controller",
                    filter: { type: "Creature", manaCostEquals: {} },
                },
                effects: [
                    {
                        op: "moveZone",
                        target: { ref: "$each" },
                        to: "hand",
                    },
                ],
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("rejects manaCostEquals on a forEach permanents (battlefield) selector", () => {
        const effects: EffectOp[] = [
            {
                op: "forEach",
                select: {
                    set: "permanents",
                    zone: "battlefield",
                    filter: { type: "Artifact", manaCostEquals: {} },
                },
                effects: [
                    { op: "dealDamage", amount: 1, to: { ref: "$each" } },
                ],
            },
        ];
        const errors = validateEffectScript(host({ effects }));
        expect(errors.some((e) => /field "select"/.test(e))).toBe(true);
    });

    it("accepts manaCostEquals on a count construct's graveyard zone", () => {
        const effects: EffectOp[] = [
            {
                op: "draw",
                player: "controller",
                count: {
                    count: {
                        zone: "graveyard",
                        controller: "controller",
                        filter: { type: "Creature", manaCostEquals: {} },
                    },
                },
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("rejects manaCostEquals on a count construct's battlefield zone", () => {
        const effects: EffectOp[] = [
            {
                op: "draw",
                player: "controller",
                count: {
                    count: {
                        zone: "battlefield",
                        controller: "controller",
                        filter: { type: "Artifact", manaCostEquals: {} },
                    },
                },
            },
        ];
        const errors = validateEffectScript(host({ effects }));
        expect(errors.length).toBeGreaterThan(0);
    });

    it("accepts manaCostEquals on a choice Op scoped to zone: library", () => {
        const effects: EffectOp[] = [
            {
                op: "choice",
                kind: "search-library",
                player: "controller",
                zone: "library",
                filter: { manaCostEquals: {} },
                count: { min: 0, max: 1 },
                prompt: "Search your library for a card.",
                bind: "$picked",
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("rejects manaCostEquals on a choice Op scoped to zone: battlefield — the Urza's Saga III near-miss", () => {
        const effects: EffectOp[] = [
            {
                op: "choice",
                kind: "sacrifice-permanents",
                player: { target: 0 },
                zone: "battlefield",
                filter: { type: "Artifact", manaCostEquals: {} },
                count: 1,
                prompt: "Sacrifice an artifact with mana cost {0}.",
                bind: "$sac",
            },
        ];
        const errors = validateEffectScript(host({ effects }));
        expect(
            errors.some((e) =>
                /filter\.manaCostEquals.*zone: "battlefield"/.test(e)
            )
        ).toBe(true);
    });

    it("rejects manaCostEquals on an objectMatchesFilter predicate (always a live battlefield read, Figure of Destiny shape)", () => {
        const errors = validateAbilityEffectScript(
            {
                id: "ability",
                effects: [
                    {
                        op: "if",
                        predicate: {
                            objectMatchesFilter: { ref: "$source" },
                            filter: { manaCostEquals: {} },
                        },
                        then: [
                            { op: "gainLife", player: "controller", amount: 1 },
                        ],
                    },
                ],
            },
            "Test (id)"
        );
        expect(errors.length).toBeGreaterThan(0);
    });

    it("accepts an equivalent boundMatchesFilter predicate (CR 608.2h snapshot, unaffected)", () => {
        const errors = validateAbilityEffectScript(
            {
                id: "ability",
                effects: [
                    { op: "exile", target: { target: 0 }, bind: "$gone" },
                    {
                        op: "if",
                        predicate: {
                            boundMatchesFilter: { ref: "$gone" },
                            filter: { manaCostEquals: {} },
                        },
                        then: [
                            { op: "gainLife", player: "controller", amount: 1 },
                        ],
                    },
                ],
            },
            "Test (id)"
        );
        expect(errors).toEqual([]);
    });
});

// --- if construct + mayPay / counter Ops (ADR 0045, issue #806) --------------

describe("validateEffectScript — if construct + mayPay/counter (issue #806)", () => {
    it("accepts the Force Spike shape (mayPay binds a boolean, if reads it)", () => {
        const effects: EffectOp[] = [
            {
                op: "mayPay",
                player: { controllerOf: { target: 0 } },
                cost: { X: 1 },
                prompt: "Pay {1}?",
                bind: "$paid",
            },
            {
                op: "if",
                predicate: { not: { binding: "$paid" } },
                then: [{ op: "counter", target: { target: 0 } }],
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("accepts a comparison predicate over a bound snapshot", () => {
        const effects: EffectOp[] = [
            { op: "exile", target: { target: 0 }, bind: "$c" },
            {
                op: "if",
                predicate: { left: { ref: "$c.power" }, op: "ge", right: 3 },
                then: [{ op: "gainLife", player: "controller", amount: 2 }],
                else: [{ op: "gainLife", player: "controller", amount: 1 }],
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("rejects an if predicate naming an undefined boolean binding", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "if",
                        predicate: { binding: "$ghost" },
                        then: [
                            { op: "gainLife", player: "controller", amount: 1 },
                        ],
                    },
                ] as never,
            })
        );
        expect(errors.some((e) => /undefined binding "\$ghost"/.test(e))).toBe(
            true
        );
    });

    it("rejects a snapshot binding read in a boolean predicate position (family mismatch)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    { op: "exile", target: { target: 0 }, bind: "$snap" },
                    {
                        op: "if",
                        predicate: { binding: "$snap" },
                        then: [
                            { op: "gainLife", player: "controller", amount: 1 },
                        ],
                    },
                ] as never,
            })
        );
        expect(
            errors.some((e) => /snapshot binding in a boolean position/.test(e))
        ).toBe(true);
    });

    it("rejects a boolean binding read in a numeric position (family mismatch)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "mayPay",
                        player: "opponent",
                        cost: { X: 1 },
                        prompt: "Pay?",
                        bind: "$paid",
                    },
                    {
                        op: "gainLife",
                        player: "controller",
                        amount: { ref: "$paid.power" },
                    },
                ] as never,
            })
        );
        expect(
            errors.some((e) => /boolean binding in a number position/.test(e))
        ).toBe(true);
    });

    it("validates Ops nested inside an if branch (a malformed branch Op fails)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "if",
                        predicate: { left: 1, op: "eq", right: 1 },
                        then: [{ op: "gainLife", player: "controller" }],
                    },
                ] as never,
            })
        );
        expect(errors.some((e) => /then\[0\].*missing field/.test(e))).toBe(
            true
        );
    });

    it("a branch-local bind does not leak past the if (scoping)", () => {
        // `$b` is bound only inside the then branch; a later top-level Op that
        // references it must fail as undefined.
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "if",
                        predicate: { left: 1, op: "eq", right: 1 },
                        then: [
                            { op: "exile", target: { target: 0 }, bind: "$b" },
                        ],
                    },
                    {
                        op: "gainLife",
                        player: "controller",
                        amount: { ref: "$b.power" },
                    },
                ] as never,
            })
        );
        expect(errors.some((e) => /undefined binding "\$b"/.test(e))).toBe(
            true
        );
    });

    it("accepts a guild-hybrid may-pay pip and refuses a malformed one (CR 702.101a)", () => {
        const withCost = (cost: unknown) =>
            validateEffectScript({
                id: "t",
                name: "T",
                rarity: "common",
                types: ["Sorcery"],
                effects: [
                    {
                        op: "mayPay",
                        player: "controller",
                        cost,
                        prompt: "Pay?",
                        bind: "$paid",
                    },
                    {
                        op: "if",
                        predicate: { binding: "$paid" },
                        then: [{ op: "draw", player: "controller", count: 1 }],
                    },
                ],
            } as unknown as CardDefinition);
        expect(withCost({ hybrid: [["W", "B"]] })).toEqual([]);
        expect(withCost({ mana: { hybrid: [["W", "B"]], X: 1 } })).toEqual([]);
        expect(withCost({ hybrid: [["W"]] })).not.toEqual([]);
        expect(withCost({ hybrid: [["W", "nope"]] })).not.toEqual([]);
    });

    it("reads loseLife's bindLost as a number, and only after the Op (CR 119.3)", () => {
        const script = (effects: unknown[]) =>
            validateEffectScript({
                id: "t",
                name: "T",
                rarity: "common",
                types: ["Sorcery"],
                effects,
            } as unknown as CardDefinition);
        const lose = {
            op: "loseLife",
            player: "opponent",
            amount: 1,
            bindLost: "$lost",
        };
        const gain = {
            op: "gainLife",
            player: "controller",
            amount: { ref: "$lost" },
        };
        expect(script([lose, gain])).toEqual([]);
        expect(script([gain, lose])).not.toEqual([]);
    });

    it("rejects a mayPay whose bind is missing (a boolean nothing reads is meaningless)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "mayPay",
                        player: "opponent",
                        cost: { X: 1 },
                        prompt: "Pay?",
                    },
                ] as never,
            })
        );
        expect(errors.some((e) => /missing field "bind"/.test(e))).toBe(true);
    });
});

// --- forEach construct + sacrifice Op (ADR 0045, issue #807) -----------------

describe("validateEffectScript — forEach construct (ADR 0045, issue #807)", () => {
    const sweep: EffectOp = {
        op: "forEach",
        select: {
            set: "permanents",
            zone: "battlefield",
            filter: { type: "Creature" },
        },
        effects: [{ op: "destroy", target: { ref: "$each" } }],
    };
    const eachPlayerSac: EffectOp = {
        op: "forEach",
        select: { set: "players" },
        effects: [
            {
                op: "choice",
                kind: "sacrifice-permanents",
                player: { ref: "$each" },
                zone: "battlefield",
                filter: { type: "Creature" },
                count: 1,
                prompt: "Choose a creature to sacrifice.",
                bind: "$sac",
            },
            { op: "sacrifice", permanents: { ref: "$sac" } },
        ],
    };

    it("accepts the sweep shape (permanents set, $each object ref)", () => {
        expect(validateEffectScript(host({ effects: [sweep] }))).toEqual([]);
    });

    it("accepts the each-player shape (players set, choice + sacrifice inside)", () => {
        expect(
            validateEffectScript(host({ effects: [eachPlayerSac] }))
        ).toEqual([]);
    });

    it("accepts $each value refs (power/toughness/controller) in a permanents body", () => {
        const script: EffectOp[] = [
            {
                op: "forEach",
                select: { set: "permanents", zone: "battlefield" },
                effects: [
                    {
                        op: "dealDamage",
                        amount: { ref: "$each.power" },
                        to: { player: { ref: "$each.controller" } },
                    },
                ],
            },
        ];
        expect(validateEffectScript(host({ effects: script }))).toEqual([]);
    });

    it("rejects an invalid selector (unknown set, wrong zone, unknown key)", () => {
        for (const select of [
            { set: "graveyards" },
            { set: "permanents", zone: "graveyard" },
            { set: "permanents", zone: "battlefield", colour: "white" },
            { set: "players", zone: "battlefield" },
        ]) {
            const errors = validateEffectScript(
                host({
                    effects: [{ ...sweep, select } as never],
                })
            );
            expect(
                errors.some((e) => /field "select"/.test(e)),
                JSON.stringify(select)
            ).toBe(true);
        }
    });

    it("rejects a forEach with unknown fields or an empty body (frozen grammar)", () => {
        const unknownField = validateEffectScript(
            host({ effects: [{ ...sweep, limit: 3 } as never] })
        );
        expect(unknownField.some((e) => /unknown field "limit"/.test(e))).toBe(
            true
        );
        const emptyBody = validateEffectScript(
            host({ effects: [{ ...sweep, effects: [] } as never] })
        );
        expect(emptyBody.length).toBeGreaterThan(0);
    });

    it("rejects nested forEach — one construct level per script", () => {
        const nested = validateEffectScript(
            host({ effects: [{ ...sweep, effects: [sweep] } as never] })
        );
        expect(
            nested.some((e) => /must not nest inside a forEach body/.test(e))
        ).toBe(true);
    });

    it("validates body Ops against the same schema/vocabulary rules", () => {
        const errors = validateEffectScript(
            host({
                effects: [{ ...sweep, effects: [{ op: "vaporize" }] } as never],
            })
        );
        expect(errors.some((e) => /unknown Op "vaporize"/.test(e))).toBe(true);
    });

    it("rejects $each outside a forEach body (undefined binding)", () => {
        const errors = validateEffectScript(
            host({
                effects: [{ op: "destroy", target: { ref: "$each" } } as never],
            })
        );
        expect(errors.some((e) => /undefined binding "\$each"/.test(e))).toBe(
            true
        );
    });

    it("family-checks $each per selector: a players-set $each is NOT an object/value ref, a permanents-set $each is NOT a bare player ref", () => {
        const objMisuse = validateEffectScript(
            host({
                effects: [
                    {
                        op: "forEach",
                        select: { set: "players" },
                        effects: [{ op: "destroy", target: { ref: "$each" } }],
                    } as never,
                ],
            })
        );
        expect(
            objMisuse.some((e) =>
                /player binding in an object position/.test(e)
            )
        ).toBe(true);
        const valueMisuse = validateEffectScript(
            host({
                effects: [
                    {
                        op: "forEach",
                        select: { set: "players" },
                        effects: [
                            {
                                op: "gainLife",
                                player: "controller",
                                amount: { ref: "$each.power" },
                            },
                        ],
                    } as never,
                ],
            })
        );
        expect(
            valueMisuse.some((e) =>
                /player binding in a number position/.test(e)
            )
        ).toBe(true);
        const playerMisuse = validateEffectScript(
            host({
                effects: [
                    {
                        op: "forEach",
                        select: { set: "permanents", zone: "battlefield" },
                        effects: [
                            {
                                op: "gainLife",
                                player: { ref: "$each" },
                                amount: 1,
                            },
                        ],
                    } as never,
                ],
            })
        );
        expect(
            playerMisuse.some((e) =>
                /snapshot binding in a bare player position/.test(e)
            )
        ).toBe(true);
    });

    it("scopes a body SNAPSHOT binding to the construct — a later single-object ref to it is refused", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "forEach",
                        select: { set: "players" },
                        effects: [
                            {
                                op: "destroy",
                                target: { target: 0 },
                                bind: "$gone",
                            },
                        ],
                    },
                    {
                        op: "gainLife",
                        player: "controller",
                        amount: { ref: "$gone.power" },
                    },
                ] as never,
            })
        );
        expect(errors.some((e) => /\$gone/.test(e))).toBe(true);
    });

    it("reads a body PICKS binding past the construct, as one set (issue #2608)", () => {
        // "Each player exiles … until …. You may cast … from among the
        // nonland cards exiled this way" — every iteration's picks, unioned.
        expect(
            validateEffectScript(
                host({
                    effects: [
                        eachPlayerSac,
                        {
                            op: "discard",
                            player: "controller",
                            cards: { ref: "$sac" },
                        },
                    ] as never,
                })
            )
        ).toEqual([]);
    });

    // "For each permanent destroyed this way, its controller reveals … and
    // exiles that card. Those players put the exiled cards onto the
    // battlefield" — the reveal sits in the `if` branch that only a destroyed
    // member takes, and the exiled cards are read past the sweep as one set.
    const destroyThenRevealInBranch = {
        op: "forEach",
        select: { set: "targets" },
        effects: [
            { op: "destroy", target: { ref: "$each" } },
            {
                op: "if",
                predicate: {
                    objectMatchesFilter: { ref: "$each" },
                    filter: { type: "Creature" },
                },
                then: [],
                else: [
                    {
                        op: "revealUntilMatch",
                        player: { ref: "$each.controller" },
                        filter: { type: "Creature" },
                        match: "exile",
                        rest: "shuffleIntoLibrary",
                        bind: "$hit",
                    },
                ],
            },
        ],
    };
    const returnHits = {
        op: "forEach",
        select: { set: "bound", ref: "$hit" },
        simultaneous: true,
        effects: [
            {
                op: "moveZone",
                target: { ref: "$each" },
                from: "exile",
                to: "battlefield",
            },
        ],
    };

    it("reads a PICKS binding from an `if` branch in the body past the construct, as one set", () => {
        expect(
            validateEffectScript(
                host({
                    targetRequirement: { type: "Creature", count: "X" },
                    effects: [destroyThenRevealInBranch, returnHits] as never,
                })
            )
        ).toEqual([]);
    });

    it("still scopes an `if` branch binding outside any forEach to the branch", () => {
        const errors = validateEffectScript(
            host({
                targetRequirement: { type: "Creature", count: 1 },
                effects: [
                    destroyThenRevealInBranch.effects[1],
                    returnHits,
                ] as never,
            })
        );
        expect(errors.some((e) => /\$hit/.test(e))).toBe(true);
    });

    it("keeps OUTER bindings readable inside the body (bind across iterations)", () => {
        const script: EffectOp[] = [
            { op: "exile", target: { target: 0 }, bind: "$c" },
            {
                op: "forEach",
                select: { set: "players" },
                effects: [
                    {
                        op: "dealDamage",
                        amount: { ref: "$c.power" },
                        to: { player: { ref: "$each" } },
                    },
                ],
            },
        ];
        expect(validateEffectScript(host({ effects: script }))).toEqual([]);
    });

    it('reserves "$each" — an Op bind may not shadow it', () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    { op: "destroy", target: { target: 0 }, bind: "$each" },
                ] as never,
            })
        );
        expect(errors.some((e) => /"\$each" is reserved/.test(e))).toBe(true);
    });

    it("rejects re-declaring an OUTER binding inside a forEach body", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    { op: "exile", target: { target: 0 }, bind: "$sac" },
                    eachPlayerSac, // body binds "$sac" again — collides with outer
                ] as never,
            })
        );
        expect(
            errors.some((e) => /re-declares an existing binding/.test(e))
        ).toBe(true);
    });

    it("a valid forEach script survives a JSON round-trip unchanged (ADR 0046 purity)", () => {
        expect(JSON.parse(JSON.stringify([sweep, eachPlayerSac]))).toEqual([
            sweep,
            eachPlayerSac,
        ]);
    });
});

// --- forEach { set: "graveyard" }, simultaneous (CR 400.7 / 614-batch,
// issue #1094) -----------------------------------------------------------
describe("validateEffectScript — forEach simultaneous batch reanimation (CR 400.7 / 614-batch, issue #1094)", () => {
    const reanimateBody: EffectOp[] = [
        { op: "moveZone", target: { ref: "$each" }, to: "battlefield" },
    ];
    // `simultaneous` is a valid optional field on the forEach variant, so the
    // canonical shape type-checks without a cast.
    const replenishShape: EffectOp = {
        op: "forEach",
        select: { set: "graveyard", filter: { type: "Enchantment" } },
        simultaneous: true,
        effects: reanimateBody,
    };

    it("accepts the canonical shape (graveyard set + single reanimating moveZone body)", () => {
        expect(
            validateEffectScript(host({ effects: [replenishShape] }))
        ).toEqual([]);
    });

    // issue #14370 — "return this card and target land card": the source joins
    // the announced GRAVEYARD cards, and only those.
    it("accepts includeSource over announced graveyard targets alone", () => {
        const sweep = (select: object) =>
            validateEffectScript(
                host({
                    targetRequirement: {
                        type: "Land",
                        count: 1,
                        zone: "graveyard",
                    },
                    effects: [
                        {
                            op: "forEach",
                            select,
                            simultaneous: true,
                            effects: reanimateBody,
                        } as never,
                    ],
                })
            );
        expect(
            sweep({ set: "targets", zone: "graveyard", includeSource: true })
        ).toEqual([]);
        expect(sweep({ set: "targets", includeSource: true })).not.toEqual([]);
    });

    it("accepts simultaneous with a controller override on the body moveZone", () => {
        const script: EffectOp = {
            op: "forEach",
            select: { set: "graveyard", filter: { type: "Enchantment" } },
            simultaneous: true,
            effects: [
                {
                    op: "moveZone",
                    target: { ref: "$each" },
                    to: "battlefield",
                    controller: "controller",
                },
            ],
        };
        expect(validateEffectScript(host({ effects: [script] }))).toEqual([]);
    });

    it("revealUntilMatch: accepts matchCount + tapped + libraryBottomRandom, rejects tapped off the battlefield (issue #10561)", () => {
        const ok: EffectOp = {
            op: "revealUntilMatch",
            player: "controller",
            filter: { type: "Land" },
            matchCount: 2,
            match: "battlefield",
            tapped: true,
            rest: "libraryBottomRandom",
        };
        expect(validateEffectScript(host({ effects: [ok] }))).toEqual([]);
        const toHand: EffectOp = { ...ok, match: "hand" };
        expect(
            validateEffectScript(host({ effects: [toHand] })).some((e) =>
                /"tapped" is only valid with match: "battlefield"/.test(e)
            )
        ).toBe(true);
        const attackingToHand: EffectOp = {
            ...ok,
            tapped: undefined,
            attacking: true,
            match: "hand",
        };
        delete (attackingToHand as { tapped?: boolean }).tapped;
        expect(
            validateEffectScript(host({ effects: [attackingToHand] })).some(
                (e) =>
                    /"attacking" is only valid with match: "battlefield"/.test(
                        e
                    )
            )
        ).toBe(true);
        expect(
            validateEffectScript(
                host({ effects: [{ ...ok, attacking: true }] })
            )
        ).toEqual([]);
        const zero: EffectOp = { ...ok, matchCount: 0 };
        expect(
            validateEffectScript(host({ effects: [zero] })).length
        ).toBeGreaterThan(0);
    });

    it("revealUntilMatch: matchTotalManaValue is a positive integer, never beside matchCount", () => {
        const ok: EffectOp = {
            op: "revealUntilMatch",
            player: "controller",
            filter: {},
            matchTotalManaValue: 4,
            match: "exile",
            rest: "exile",
        };
        const errorsOf = (op: EffectOp) =>
            validateEffectScript(host({ effects: [op] }));
        expect(errorsOf(ok)).toEqual([]);
        expect(
            errorsOf({ ...ok, matchTotalManaValue: 0 }).length
        ).toBeGreaterThan(0);
        expect(
            errorsOf({ ...ok, matchCount: 2 }).some((e) =>
                /"matchTotalManaValue" is not valid with "matchCount"/.test(e)
            )
        ).toBe(true);
    });

    it("rejects simultaneous over a non-graveyard set", () => {
        const script: EffectOp = {
            op: "forEach",
            select: { set: "permanents", zone: "battlefield" },
            simultaneous: true,
            effects: [{ op: "destroy", target: { ref: "$each" } }],
        };
        const errors = validateEffectScript(host({ effects: [script] }));
        expect(
            errors.some((e) =>
                /"simultaneous" is only valid with .* "graveyard"/.test(e)
            )
        ).toBe(true);
    });

    it("rejects simultaneous with a multi-Op body", () => {
        const script: EffectOp = {
            op: "forEach",
            select: { set: "graveyard", filter: { type: "Enchantment" } },
            simultaneous: true,
            effects: [
                ...reanimateBody,
                { op: "draw", player: "controller", count: 1 },
            ],
        };
        const errors = validateEffectScript(host({ effects: [script] }));
        expect(
            errors.some((e) =>
                /"simultaneous" over \{ set: "graveyard" \} requires "effects"/.test(
                    e
                )
            )
        ).toBe(true);
    });

    it("rejects simultaneous with a body that doesn't move $each to the battlefield", () => {
        const wrongTo: EffectOp = {
            op: "forEach",
            select: { set: "graveyard", filter: { type: "Enchantment" } },
            simultaneous: true,
            effects: [{ op: "moveZone", target: { ref: "$each" }, to: "hand" }],
        };
        expect(
            validateEffectScript(host({ effects: [wrongTo] })).some((e) =>
                /"simultaneous" over \{ set: "graveyard" \} requires "effects"/.test(
                    e
                )
            )
        ).toBe(true);

        const wrongTarget: EffectOp = {
            op: "forEach",
            select: { set: "graveyard", filter: { type: "Enchantment" } },
            simultaneous: true,
            effects: [
                { op: "moveZone", target: { target: 0 }, to: "battlefield" },
            ],
        };
        expect(
            validateEffectScript(host({ effects: [wrongTarget] })).some((e) =>
                /"simultaneous" over \{ set: "graveyard" \} requires "effects"/.test(
                    e
                )
            )
        ).toBe(true);
    });

    it("simultaneous defaults to false/absent — omitting it keeps the sequential per-member walk valid", () => {
        const sequential: EffectOp = {
            op: "forEach",
            select: { set: "graveyard", filter: { type: "Enchantment" } },
            effects: reanimateBody,
        };
        expect(validateEffectScript(host({ effects: [sequential] }))).toEqual(
            []
        );
    });

    it("rejects a non-boolean simultaneous value", () => {
        const script = {
            op: "forEach",
            select: { set: "graveyard", filter: { type: "Enchantment" } },
            simultaneous: "yes",
            effects: reanimateBody,
        } as unknown as EffectOp;
        const errors = validateEffectScript(host({ effects: [script] }));
        expect(
            errors.some((e) => /field "simultaneous" has invalid value/.test(e))
        ).toBe(true);
    });

    it("a valid simultaneous forEach script survives a JSON round-trip unchanged (ADR 0046 purity)", () => {
        expect(JSON.parse(JSON.stringify([replenishShape]))).toEqual([
            replenishShape,
        ]);
    });
});

describe("validateEffectScript — animate colours (CR 613.1e layer 5, issue #1872)", () => {
    it("accepts a non-empty colour list", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "animate",
                            target: { target: 0 },
                            power: 3,
                            toughness: 2,
                            colors: ["U", "B"],
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                })
            )
        ).toEqual([]);
    });

    it("rejects an EMPTY colour list — omit the field instead (CR 105.2)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "animate",
                        target: { target: 0 },
                        power: 3,
                        toughness: 2,
                        colors: [],
                    },
                ],
            })
        );
        expect(errors.some((e) => /"colors" must be non-empty/.test(e))).toBe(
            true
        );
    });

    it("rejects a colour outside the five-plus-colourless vocabulary", () => {
        const script = {
            op: "animate",
            target: { target: 0 },
            power: 3,
            toughness: 2,
            colors: ["U", "Purple"],
        } as unknown as EffectOp;
        const errors = validateEffectScript(host({ effects: [script] }));
        expect(errors.some((e) => /"colors" has invalid value/.test(e))).toBe(
            true
        );
    });
});

describe("validateEffectScript — cards exiled this way (CR 110.4a, CR 608.2c, issue #10552)", () => {
    const EXILE = {
        op: "exileTopOfLibrary",
        player: "controller",
        count: 4,
        bindAll: "$exiled",
    };
    const BODY = {
        op: "moveZone",
        target: { ref: "$each" },
        from: "exile",
        to: "battlefield",
    };
    const PERMANENT = {
        set: "bound",
        ref: "$exiled",
        filter: { type: ["Artifact", "Land"] },
    };
    const script = (forEach: Record<string, unknown>) =>
        host({ effects: [EXILE, forEach] as unknown as EffectOp[] });

    it("accepts the filtered simultaneous return of the bound exile list", () => {
        expect(
            validateEffectScript(
                script({
                    op: "forEach",
                    select: PERMANENT,
                    simultaneous: true,
                    effects: [BODY],
                })
            )
        ).toEqual([]);
    });

    it("rejects a bound filter on the per-member walk (it reads exile cards only)", () => {
        const errors = validateEffectScript(
            script({ op: "forEach", select: PERMANENT, effects: [BODY] })
        );
        expect(
            errors.some((e) =>
                /\{ set: "bound", filter \} requires "simultaneous": true/.test(
                    e
                )
            )
        ).toBe(true);
    });

    it("rejects a simultaneous bound return whose body does not name exile", () => {
        const errors = validateEffectScript(
            script({
                op: "forEach",
                select: PERMANENT,
                simultaneous: true,
                effects: [{ ...BODY, from: "graveyard" }],
            })
        );
        expect(errors.some((e) => /over \{ set: "bound" \}/.test(e))).toBe(
            true
        );
    });

    it("rejects a bound selector field it does not read", () => {
        const errors = validateEffectScript(
            script({
                op: "forEach",
                select: { ...PERMANENT, controller: "controller" },
                simultaneous: true,
                effects: [BODY],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
    });
});

describe("validateEffectScript — linked exile pile (CR 607.2a, issue #5200)", () => {
    const pileReturn = (
        body: Record<string, unknown>,
        select: Record<string, unknown> = { set: "exiledWithSource" }
    ) =>
        ({
            op: "forEach",
            select,
            simultaneous: true,
            effects: [body],
        }) as unknown as EffectOp;
    const BODY = {
        op: "moveZone",
        target: { ref: "$each" },
        from: "exile",
        to: "battlefield",
    };

    it("accepts the pile return: moveZone $each from exile to the battlefield", () => {
        expect(
            validateEffectScript(host({ effects: [pileReturn(BODY)] }))
        ).toEqual([]);
    });

    it("accepts a controller, entry counters and an in-addition stamp on the body (CR 110.2, CR 122.6, CR 205.1b)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    pileReturn({
                        ...BODY,
                        controller: "controller",
                        entersWithCounters: { flying: 1 },
                        entersAlsoAs: {
                            subtypes: ["Spirit"],
                            basePower: 1,
                            baseToughness: 1,
                        },
                    }),
                ],
            })
        );
        expect(errors).toEqual([]);
    });

    it("rejects an empty or unknown-keyed in-addition stamp", () => {
        for (const entersAlsoAs of [{}, { power: 1 }, { subtypes: [] }]) {
            const errors = validateEffectScript(
                host({
                    effects: [pileReturn({ ...BODY, entersAlsoAs })],
                })
            );
            expect(errors.length).toBeGreaterThan(0);
        }
    });

    it("rejects a body that does not name exile as its zone", () => {
        const errors = validateEffectScript(
            host({ effects: [pileReturn({ ...BODY, from: "graveyard" })] })
        );
        expect(
            errors.some((e) => /over \{ set: "exiledWithSource" \}/.test(e))
        ).toBe(true);
    });

    it("rejects the per-member walk: the pile returns as one instruction", () => {
        const sequential = {
            ...(pileReturn(BODY) as unknown as Record<string, unknown>),
        };
        delete sequential.simultaneous;
        const errors = validateEffectScript(
            host({ effects: [sequential as unknown as EffectOp] })
        );
        expect(
            errors.some((e) => /requires "simultaneous": true/.test(e))
        ).toBe(true);
    });

    it("accepts a card filter narrowing the pile (CR 607.2a)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    pileReturn(BODY, {
                        set: "exiledWithSource",
                        filter: { type: "Creature" },
                    }),
                ],
            })
        );
        expect(errors).toEqual([]);
    });

    it("rejects a selector field the link does not read", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    pileReturn(BODY, {
                        set: "exiledWithSource",
                        controller: "controller",
                    }),
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
    });

    it("accepts exile linkToSource as a boolean only", () => {
        const ok = { op: "exile", target: { target: 0 }, linkToSource: true };
        const bad = { ...ok, linkToSource: "yes" };
        const withTarget = (op: unknown) => host({ effects: [op as EffectOp] });
        expect(validateEffectScript(withTarget(ok))).toEqual([]);
        expect(validateEffectScript(withTarget(bad)).length).toBeGreaterThan(0);
    });
});

describe("validateEffectScript — moveZone untilSourceLeaves (CR 610.3b)", () => {
    const pick: EffectOp = {
        op: "choice",
        kind: "choose-hand-card",
        player: "controller",
        zone: "hand",
        count: { min: 0, max: 1 },
        prompt: "Choose a card.",
        bind: "$taken",
    };
    const cardsMove = {
        op: "moveZone",
        cards: { ref: "$taken" },
        player: "controller",
        from: "hand",
        to: "exile",
        linkToSource: true,
        untilSourceLeaves: true,
    };
    const errorsFor = (op: unknown) =>
        validateEffectScript(host({ effects: [pick, op as EffectOp] }));

    it("accepts the declaration on a linked `cards` exile", () => {
        expect(errorsFor(cardsMove)).toEqual([]);
    });

    it.each([
        ["without linkToSource", { linkToSource: undefined }],
        [
            "with a destination other than exile",
            { to: "graveyard", linkToSource: undefined },
        ],
        ["as a non-boolean", { untilSourceLeaves: "yes" }],
    ])("rejects it %s", (_label, change) => {
        const op = JSON.parse(JSON.stringify({ ...cardsMove, ...change }));
        expect(errorsFor(op).length).toBeGreaterThan(0);
    });

    it("rejects it on the `target` shape", () => {
        const op = {
            op: "moveZone",
            target: { target: 0 },
            to: "exile",
            linkToSource: true,
            untilSourceLeaves: true,
        };
        const errors = validateEffectScript(
            host({ effects: [op as EffectOp] })
        );
        expect(errors.join("\n")).toContain("untilSourceLeaves");
    });
});

describe("validateEffectScript — moveZone cards controller (CR 110.2a)", () => {
    const search: EffectOp = {
        op: "choice",
        kind: "search-library",
        player: "controller",
        zone: "library",
        zoneOwnerId: { target: 0 },
        count: { min: 0, max: 1 },
        prompt: "Search that player's library for a creature card.",
        bind: "$picked",
    };
    const steal = {
        op: "moveZone",
        cards: { ref: "$picked" },
        player: { target: 0 },
        from: "library",
        to: "battlefield",
        controller: "controller",
    };
    const errorsFor = (op: unknown) =>
        validateEffectScript(host({ effects: [search, op as EffectOp] }));

    it("accepts the controller on a pick put onto the battlefield", () => {
        expect(errorsFor(steal)).toEqual([]);
    });

    it.each([
        ["with a destination other than the battlefield", { to: "hand" }],
        ["on a hand pick", { from: "hand" }],
    ])("rejects it %s", (_label, change) => {
        const errors = errorsFor({ ...steal, ...change });
        expect(errors.join("\n")).toContain('field "controller"');
    });
});

describe("validateEffectScript — forEach simultaneous players choices-then-actions (CR 101.4, issue #1872)", () => {
    const innocentBloodShape: EffectOp = {
        op: "forEach",
        select: { set: "players" },
        simultaneous: true,
        effects: [
            {
                op: "choice",
                kind: "sacrifice-permanents",
                player: { ref: "$each" },
                zone: "battlefield",
                filter: { type: "Creature" },
                count: 1,
                prompt: "Choose a creature to sacrifice.",
                bind: "$sac",
            },
            { op: "sacrifice", permanents: { ref: "$sac" } },
        ],
    };

    it("accepts the canonical shape (players set + [choice, sacrifice] body)", () => {
        expect(
            validateEffectScript(host({ effects: [innocentBloodShape] }))
        ).toEqual([]);
    });

    it("accepts a [choice, discard] body", () => {
        const script: EffectOp = {
            op: "forEach",
            select: { set: "players" },
            simultaneous: true,
            effects: [
                {
                    op: "choice",
                    kind: "discard-hand",
                    player: { ref: "$each" },
                    zone: "hand",
                    count: 1,
                    prompt: "Discard a card.",
                    bind: "$disc",
                },
                {
                    op: "discard",
                    player: { ref: "$each" },
                    cards: { ref: "$disc" },
                },
            ],
        };
        expect(validateEffectScript(host({ effects: [script] }))).toEqual([]);
    });

    it("rejects a terminal Op that reads a DIFFERENT binding than the choice bound", () => {
        const script = {
            ...innocentBloodShape,
            effects: [
                (innocentBloodShape as { effects: EffectOp[] }).effects[0],
                { op: "sacrifice", permanents: { ref: "$other" } },
            ],
        } as unknown as EffectOp;
        expect(
            validateEffectScript(host({ effects: [script] })).some((e) =>
                /"simultaneous" over \{ set: "players" \} requires "effects"/.test(
                    e
                )
            )
        ).toBe(true);
    });

    it("rejects a body whose terminal Op is not sacrifice/discard (a moveZone reanimation — Exhume's shape)", () => {
        const script = {
            op: "forEach",
            select: { set: "players" },
            simultaneous: true,
            effects: [
                {
                    op: "choice",
                    kind: "choose-graveyard-card",
                    player: { ref: "$each" },
                    zone: "graveyard",
                    filter: { type: "Creature" },
                    count: 1,
                    prompt: "Choose a creature card.",
                    bind: "$rean",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$rean" },
                    to: "battlefield",
                    player: { ref: "$each" },
                },
            ],
        } as unknown as EffectOp;
        expect(
            validateEffectScript(host({ effects: [script] })).some((e) =>
                /"simultaneous" over \{ set: "players" \} requires "effects"/.test(
                    e
                )
            )
        ).toBe(true);
    });

    it("rejects a THREE-Op body — pass 2 must hold exactly the one applying Op", () => {
        const script = {
            ...innocentBloodShape,
            effects: [
                ...(innocentBloodShape as { effects: EffectOp[] }).effects,
                { op: "draw", player: "controller", count: 1 },
            ],
        } as unknown as EffectOp;
        expect(
            validateEffectScript(host({ effects: [script] })).some((e) =>
                /"simultaneous" over \{ set: "players" \} requires "effects"/.test(
                    e
                )
            )
        ).toBe(true);
    });

    it("rejects a body whose FIRST Op is not a choice", () => {
        const script = {
            ...innocentBloodShape,
            effects: [
                { op: "draw", player: "controller", count: 1 },
                { op: "sacrifice", permanents: { ref: "$sac" } },
            ],
        } as unknown as EffectOp;
        expect(
            validateEffectScript(host({ effects: [script] })).some((e) =>
                /"simultaneous" over \{ set: "players" \} requires "effects"/.test(
                    e
                )
            )
        ).toBe(true);
    });

    it("still rejects simultaneous over a set that is neither graveyard nor players", () => {
        const script: EffectOp = {
            op: "forEach",
            select: { set: "permanents", zone: "battlefield" },
            simultaneous: true,
            effects: [{ op: "destroy", target: { ref: "$each" } }],
        };
        expect(
            validateEffectScript(host({ effects: [script] })).some((e) =>
                /"simultaneous" is only valid with/.test(e)
            )
        ).toBe(true);
    });

    it("a valid simultaneous players forEach survives a JSON round-trip unchanged (ADR 0046 purity)", () => {
        expect(JSON.parse(JSON.stringify([innocentBloodShape]))).toEqual([
            innocentBloodShape,
        ]);
    });
});

describe("validateEffectScript — sacrifice Op (CR 701.21, issue #807)", () => {
    it("requires exactly one of `permanents` / `target`", () => {
        // Neither form present (issue #731 — the Op is now a `permanents`
        // picks OR a single `target`).
        const missing = validateEffectScript(
            host({ effects: [{ op: "sacrifice" } as never] })
        );
        expect(missing.some((e) => /exactly one of "permanents"/.test(e))).toBe(
            true
        );
        // Both forms present — also rejected.
        const both = validateEffectScript(
            host({
                effects: [
                    {
                        op: "sacrifice",
                        permanents: { ref: "$sac" },
                        target: { target: 0 },
                    },
                ] as never,
            })
        );
        expect(both.some((e) => /exactly one of "permanents"/.test(e))).toBe(
            true
        );
        const propertyRef = validateEffectScript(
            host({
                effects: [
                    { op: "sacrifice", permanents: { ref: "$x.power" } },
                ] as never,
            })
        );
        expect(propertyRef.some((e) => /field "permanents"/.test(e))).toBe(
            true
        );
    });

    it("rejects a sacrifice consuming a snapshot binding (family mismatch)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    { op: "exile", target: { target: 0 }, bind: "$snap" },
                    { op: "sacrifice", permanents: { ref: "$snap" } },
                ] as never,
            })
        );
        expect(
            errors.some((e) => /snapshot binding in a picks position/.test(e))
        ).toBe(true);
    });
});

describe("validateEffectScript — reveal Op (CR 701.20a, issue #945)", () => {
    it('requires exactly one of "zone" / "cards"', () => {
        // Both shapes present — rejected (the XOR guard at validate.ts:1073).
        const both = validateEffectScript(
            host({
                effects: [
                    {
                        op: "reveal",
                        player: "controller",
                        zone: "hand",
                        cards: { ref: "$sac" },
                    },
                ] as never,
            })
        );
        expect(
            both.some((e) => /exactly one of "zone" or "cards"/.test(e))
        ).toBe(true);
        // Neither shape present — also rejected.
        const neither = validateEffectScript(
            host({
                effects: [{ op: "reveal", player: "controller" }] as never,
            })
        );
        expect(
            neither.some((e) => /exactly one of "zone" or "cards"/.test(e))
        ).toBe(true);
    });
});

// coinFlip's win/loss branch grammar (CR 705, issue #851) accepts a
// deliberate no-op branch — `effects: []` — as of issue #1367 (Mana Crypt's
// win branch does nothing at all). The relaxation is LENGTH-only: a branch
// still needs a `consequence` string and an `effects` ARRAY, so a branch
// missing `effects` entirely, or carrying a non-array value, stays rejected
// (fail-closed).
describe("validateEffectScript — coinFlip no-op branch (issue #1367)", () => {
    it("accepts a coinFlip whose win branch has an empty effects[] (Mana Crypt shape)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "coinFlip",
                        win: { consequence: "Nothing happens.", effects: [] },
                        loss: {
                            consequence: "Deals 3 damage to you.",
                            effects: [
                                {
                                    op: "dealDamage",
                                    amount: 3,
                                    to: { player: "controller" },
                                },
                            ],
                        },
                    },
                ],
            })
        );
        expect(errors).toEqual([]);
    });

    it("still requires an `effects` array on each branch — missing entirely is rejected", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "coinFlip",
                        win: { consequence: "Nothing happens." },
                        loss: {
                            consequence: "Lose 3 life.",
                            effects: [
                                {
                                    op: "loseLife",
                                    player: "controller",
                                    amount: 3,
                                },
                            ],
                        },
                    } as never,
                ],
            })
        );
        expect(
            errors.some((e) =>
                /Op "coinFlip" field "win" has invalid value/.test(e)
            )
        ).toBe(true);
    });

    it("still requires an `effects` array on each branch — a non-array value is rejected", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "coinFlip",
                        win: {
                            consequence: "Nothing happens.",
                            effects: "not-an-array",
                        },
                        loss: {
                            consequence: "Lose 3 life.",
                            effects: [
                                {
                                    op: "loseLife",
                                    player: "controller",
                                    amount: 3,
                                },
                            ],
                        },
                    } as never,
                ],
            })
        );
        expect(
            errors.some((e) =>
                /Op "coinFlip" field "win" has invalid value/.test(e)
            )
        ).toBe(true);
    });
});

// delayedTrigger Op schema + capture/body scoping (CR 603.7, ADR 0048, issue
// #838). The body is validated as a FRESH script (its only initial bindings
// are the capture keys); capture sources resolve in the OUTER scope.
describe("validateEffectScript — delayedTrigger Op (CR 603.7, ADR 0048)", () => {
    const wellFormed: EffectOp[] = [
        { op: "destroy", target: { target: 0 }, bind: "$dead" },
        {
            op: "delayedTrigger",
            timing: "next-end-step",
            oracleText: "At the beginning of the next end step, do things.",
            capture: {
                $it: { target: 0 },
                $who: { ref: "$dead.controller" },
                $tag: "a-literal",
            },
            effects: [
                { op: "destroy", target: { ref: "$it" } },
                { op: "loseLife", player: { ref: "$who" }, amount: 1 },
            ],
        },
    ];

    it("accepts capture from a target slot, a .controller ref and a literal, with a body reading them", () => {
        expect(validateEffectScript(host({ effects: wellFormed }))).toEqual([]);
    });

    it("rejects an unknown timing and a missing oracleText", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "next-eon",
                        effects: [
                            { op: "gainLife", player: "controller", amount: 1 },
                        ],
                    } as never,
                ],
            })
        );
        expect(errors.some((e) => /field "timing"/.test(e))).toBe(true);
        expect(errors.some((e) => /missing field "oracleText"/.test(e))).toBe(
            true
        );
    });

    it("rejects an empty body", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "next-end-step",
                        oracleText: "x",
                        effects: [],
                    } as never,
                ],
            })
        );
        expect(errors.some((e) => /non-empty Op list/.test(e))).toBe(true);
    });

    it("requires targetPlayer for the player-scoped timings and rejects it elsewhere (CR 504/505)", () => {
        const missing = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "next-main-phase",
                        oracleText: "x",
                        effects: [
                            { op: "gainLife", player: "controller", amount: 1 },
                        ],
                    } as never,
                ],
            })
        );
        expect(missing.some((e) => /"targetPlayer" is required/.test(e))).toBe(
            true
        );
        const extra = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "next-end-of-combat",
                        oracleText: "x",
                        targetPlayer: "controller",
                        effects: [
                            { op: "gainLife", player: "controller", amount: 1 },
                        ],
                    } as never,
                ],
            })
        );
        expect(
            extra.some((e) => /only valid with the player-scoped/.test(e))
        ).toBe(true);
    });

    it.each([
        ["next-upkeep", "your next upkeep"],
        ["next-end-step", "your next end step"],
    ])(
        'accepts "%s" either way: bare or with a targetPlayer ("%s", CR 603.7)',
        (timing) => {
            for (const scoped of [false, true]) {
                const errors = validateEffectScript(
                    host({
                        effects: [
                            {
                                op: "delayedTrigger",
                                timing,
                                oracleText: "x",
                                ...(scoped
                                    ? { targetPlayer: "controller" }
                                    : {}),
                                effects: [
                                    {
                                        op: "gainLife",
                                        player: "controller",
                                        amount: 1,
                                    },
                                ],
                            } as never,
                        ],
                    })
                );
                expect(errors).toEqual([]);
            }
        }
    );

    it("rejects a capture ref naming an undefined outer binding", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "next-end-step",
                        oracleText: "x",
                        capture: { $it: { ref: "$ghost" } },
                        effects: [{ op: "destroy", target: { ref: "$it" } }],
                    } as never,
                ],
            })
        );
        expect(errors.some((e) => /undefined binding "\$ghost"/.test(e))).toBe(
            true
        );
    });

    it("rejects a body ref that reaches for an OUTER binding — the body scope is the capture keys only", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    { op: "destroy", target: { target: 0 }, bind: "$dead" },
                    {
                        op: "delayedTrigger",
                        timing: "next-end-step",
                        oracleText: "x",
                        effects: [
                            // `$dead` is an outer binding — NOT visible at
                            // fire time (ADR 0048: captures only).
                            {
                                op: "gainLife",
                                player: { ref: "$dead.controller" },
                                amount: 1,
                            },
                        ],
                    } as never,
                ],
            })
        );
        expect(errors.some((e) => /undefined binding "\$dead"/.test(e))).toBe(
            true
        );
    });

    it("rejects a nested delayedTrigger inside a delayedTrigger body (ADR 0048)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "next-upkeep",
                        oracleText: "x",
                        effects: [
                            {
                                op: "delayedTrigger",
                                timing: "next-end-step",
                                oracleText: "y",
                                effects: [
                                    {
                                        op: "gainLife",
                                        player: "controller",
                                        amount: 1,
                                    },
                                ],
                            },
                        ],
                    } as never,
                ],
            })
        );
        expect(
            errors.some((e) => /must not nest inside a delayedTrigger/.test(e))
        ).toBe(true);
    });

    it("rejects reserved capture keys and non-property power captures", () => {
        const reserved = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "next-end-step",
                        oracleText: "x",
                        capture: { $each: { target: 0 } },
                        effects: [{ op: "destroy", target: { ref: "$each" } }],
                    } as never,
                ],
            })
        );
        expect(
            reserved.some((e) => /field "capture" has invalid value/.test(e))
        ).toBe(true);
        const power = validateEffectScript(
            host({
                effects: [
                    { op: "destroy", target: { target: 0 }, bind: "$dead" },
                    {
                        op: "delayedTrigger",
                        timing: "next-end-step",
                        oracleText: "x",
                        capture: { $n: { ref: "$dead.power" } },
                        effects: [
                            { op: "gainLife", player: "controller", amount: 1 },
                        ],
                    } as never,
                ],
            })
        );
        expect(
            power.some((e) => /only ".controller" property captures/.test(e))
        ).toBe(true);
    });

    // CR 603.7a / 603.10 (issue #1470) — the INDEFINITE instance leave-watch
    // shares every field rule with its this-turn twin; it differs only at the
    // CLEANUP purge (phases.ts), which the validator never sees.
    it("accepts the indefinite leave-watch timing with a watch, and requires the watch", () => {
        const ok = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "leaves-battlefield-indefinite",
                        oracleText:
                            "When it dies or is exiled, return it to the battlefield tapped.",
                        watch: { target: 0 },
                        capture: { $land: { target: 0 } },
                        effects: [
                            {
                                op: "moveZone",
                                target: { ref: "$land" },
                                from: "graveyard",
                                to: "battlefield",
                                tapped: true,
                            },
                        ],
                    },
                ],
            })
        );
        expect(ok).toEqual([]);
        const missing = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "leaves-battlefield-indefinite",
                        oracleText: "x",
                        effects: [
                            { op: "gainLife", player: "controller", amount: 1 },
                        ],
                    },
                ],
            })
        );
        expect(
            missing.some((e) =>
                /"leaves-battlefield-indefinite" is instance-scoped/.test(e)
            )
        ).toBe(true);
    });

    // CR 603.7a / 509.1h — the unblocked-attack watch is the THIRD
    // instance-scoped timing: same required `watch`, different firing event
    // (ATTACKER_UNBLOCKED instead of PERMANENT_LEFT). The validator must treat
    // it exactly like the leave-watches, and must still REJECT a `watch` on a
    // phase-boundary timing (a `startsWith("leaves-battlefield")`-style check
    // would have silently let one through).
    it("accepts the unblocked-attack timing with a watch, requires the watch, and still rejects a watch on a phase-boundary timing", () => {
        const ok = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "attacks-unblocked",
                        oracleText:
                            "When that creature attacks and isn't blocked this turn, you gain life equal to its power.",
                        watch: { target: 0 },
                        capture: { $c: { target: 0 } },
                        effects: [
                            {
                                op: "gainLife",
                                player: "controller",
                                amount: { ref: "$c.power" },
                            },
                        ],
                    },
                ],
            })
        );
        expect(ok).toEqual([]);
        const missing = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "attacks-unblocked",
                        oracleText: "x",
                        effects: [
                            { op: "gainLife", player: "controller", amount: 1 },
                        ],
                    },
                ],
            })
        );
        expect(
            missing.some((e) =>
                /"attacks-unblocked" is instance-scoped/.test(e)
            )
        ).toBe(true);
        const strayWatch = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "next-end-step",
                        oracleText: "x",
                        watch: { target: 0 },
                        effects: [
                            { op: "gainLife", player: "controller", amount: 1 },
                        ],
                    },
                ],
            })
        );
        expect(
            strayWatch.some((e) =>
                /field "watch" is only valid with the instance-scoped timings/.test(
                    e
                )
            )
        ).toBe(true);
    });

    // CR 603.7a / 700.4 — the dies-watch is the FOURTH instance-scoped timing
    // (Sandals of Abdallah): same required `watch`, firing on CREATURE_DIED.
    it("accepts the dies timing with a watch and requires the watch", () => {
        const ok = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "dies",
                        oracleText:
                            "When that creature dies this turn, destroy this artifact.",
                        watch: { target: 0 },
                        capture: { $c: { target: 0 } },
                        effects: [
                            {
                                op: "gainLife",
                                player: "controller",
                                amount: { ref: "$c.toughness" },
                            },
                        ],
                    },
                ],
            })
        );
        expect(ok).toEqual([]);
        const missing = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "dies",
                        oracleText: "x",
                        effects: [
                            { op: "gainLife", player: "controller", amount: 1 },
                        ],
                    },
                ],
            })
        );
        expect(missing.some((e) => /"dies" is instance-scoped/.test(e))).toBe(
            true
        );
    });
});

// --- delayedTrigger LIST-valued capture (ADR 0049, issue #866) --------------
// A `{ select }` capture source freezes a `string[]` list binding; the body
// iterates it with `forEach { set: "bound", ref }`. The validator: accepts the
// list-select capture shape, types the body binding as a `list` family, and
// requires a `{ set: "bound" }` ref to name a list binding (never a scalar one).
describe("validateEffectScript — delayedTrigger LIST capture (ADR 0049, issue #866)", () => {
    const wellFormed: EffectOp[] = [
        {
            op: "delayedTrigger",
            timing: "next-end-of-combat",
            oracleText:
                "At end of combat, destroy all creatures that blocked or were blocked by it.",
            capture: {
                $partners: {
                    select: { set: "combatPartners", of: { target: 0 } },
                },
            },
            effects: [
                {
                    op: "forEach",
                    select: { set: "bound", ref: "$partners" },
                    effects: [{ op: "destroy", target: { ref: "$each" } }],
                },
            ],
        },
    ];

    it("accepts a combatPartners list capture iterated by a bound forEach", () => {
        expect(validateEffectScript(host({ effects: wellFormed }))).toEqual([]);
    });

    it("rejects a bound forEach whose ref names an undefined binding", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "next-end-of-combat",
                        oracleText: "x",
                        effects: [
                            {
                                op: "forEach",
                                select: { set: "bound", ref: "$ghost" },
                                effects: [
                                    { op: "destroy", target: { ref: "$each" } },
                                ],
                            },
                        ],
                    } as never,
                ],
            })
        );
        expect(
            errors.some((e) =>
                /forEach \{ set: "bound" \} ref "\$ghost" references undefined/.test(
                    e
                )
            )
        ).toBe(true);
    });

    it("rejects a bound forEach whose ref names a NON-list binding (a snapshot)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    // `$dead` is a snapshot binding, not a list — a bound set
                    // may only iterate a list-valued capture.
                    { op: "destroy", target: { target: 0 }, bind: "$dead" },
                    {
                        op: "forEach",
                        select: { set: "bound", ref: "$dead" },
                        effects: [{ op: "destroy", target: { ref: "$each" } }],
                    } as never,
                ],
            })
        );
        expect(
            errors.some((e) =>
                /forEach \{ set: "bound" \} ref "\$dead" names a snapshot binding/.test(
                    e
                )
            )
        ).toBe(true);
    });

    it("rejects a list-valued capture with an unknown set", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "next-end-of-combat",
                        oracleText: "x",
                        capture: {
                            $partners: {
                                select: { set: "bogusSet", of: { target: 0 } },
                            },
                        },
                        effects: [
                            {
                                op: "forEach",
                                select: { set: "bound", ref: "$partners" },
                                effects: [
                                    { op: "destroy", target: { ref: "$each" } },
                                ],
                            },
                        ],
                    } as never,
                ],
            })
        );
        expect(
            errors.some((e) => /field "capture" has invalid value/.test(e))
        ).toBe(true);
    });

    it("rejects a scalar ref that reads a list binding in an object position (family mismatch)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "next-end-of-combat",
                        oracleText: "x",
                        capture: {
                            $partners: {
                                select: {
                                    set: "combatPartners",
                                    of: { target: 0 },
                                },
                            },
                        },
                        // A list binding has no scalar object position — reading
                        // `$partners` as a single object is a family error.
                        effects: [
                            { op: "destroy", target: { ref: "$partners" } },
                        ],
                    } as never,
                ],
            })
        );
        expect(
            errors.some((e) =>
                /names a list binding in an object position/.test(e)
            )
        ).toBe(true);
    });
});

// --- forEach{set:"bound"} widened to accept PICKS bindings (issue #1284) ----
// A `choice` Op's `bind` (family "picks") and a delayedTrigger/divideIntoPiles
// list-valued capture (family "list") are the IDENTICAL `string[]` runtime
// storage — `readBinding`/`recallChoice` don't distinguish them, and
// `execForEach`'s per-member `$each` snapshot binding is produced the same way
// regardless of which family supplied the member set. This was a
// validator-only restriction (the interpreter already ran a picks-family bound
// forEach correctly, per the issue's throwaway spike); the four frozen
// structural constructs (bind/ref/if/forEach, ADR 0045) stay frozen — this
// only widens an existing family-check allow-list.
describe('validateEffectScript — forEach{set:"bound"} accepts a PICKS binding (issue #1284)', () => {
    it("accepts a choice Op's picks binding iterated by a bound forEach", () => {
        const script: EffectOp[] = [
            {
                op: "choice",
                kind: "choose-permanents",
                player: "controller",
                zone: "battlefield",
                filter: { type: "Land" },
                count: { min: 0, max: 3 },
                prompt: "Untap up to three lands.",
                bind: "$lands",
            },
            {
                op: "forEach",
                select: { set: "bound", ref: "$lands" },
                effects: [
                    {
                        op: "tapUntap",
                        action: "untap",
                        target: { ref: "$each" },
                    },
                ],
            },
        ];
        expect(validateEffectScript(host({ effects: script }))).toEqual([]);
    });

    it("still rejects a bound forEach whose ref names a BOOLEAN binding (a mayPay bind)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "mayPay",
                        player: "controller",
                        prompt: "Pay {1}?",
                        cost: { generic: 1 },
                        bind: "$paid",
                    },
                    {
                        op: "forEach",
                        select: { set: "bound", ref: "$paid" },
                        effects: [{ op: "destroy", target: { ref: "$each" } }],
                    } as never,
                ],
            })
        );
        expect(
            errors.some((e) =>
                /forEach \{ set: "bound" \} ref "\$paid" names a boolean binding/.test(
                    e
                )
            )
        ).toBe(true);
    });
});

// --- $event.<field> refs at trigger sites (ADR 0049, issue #865) ------------
// `$event.<field>` is legal ONLY at a triggered-ability site: the validator
// carries the firing event type (from `TriggeredAbility.event`) and checks the
// EVENT_FIELD_REGISTRY family against the ref position. It is rejected at spell
// / activated sites (no firing event), in a delayedTrigger BODY (the event is
// gone at fire time), for an uncensused field, and on a family mismatch.
describe("validateAbilityEffectScript — $event.<field> refs (ADR 0049, issue #865)", () => {
    const abilityHost = (effects: EffectOp[]) => ({
        id: "trig",
        effects,
    });

    it("accepts an object-family $event ref in an object position at a trigger site", () => {
        const errors = validateAbilityEffectScript(
            abilityHost([
                { op: "destroy", target: { ref: "$event.blockerId" } },
            ]),
            "Test (id)",
            "BLOCKERS_CONFIRMED"
        );
        expect(errors).toEqual([]);
    });

    it("accepts a player-family $event ref in a player position at a trigger site", () => {
        const errors = validateAbilityEffectScript(
            abilityHost([
                {
                    op: "loseLife",
                    player: { ref: "$event.damagedPlayer" },
                    amount: 1,
                },
            ]),
            "Test (id)",
            "DAMAGE_DEALT"
        );
        expect(errors).toEqual([]);
    });

    it("accepts an $event ref as a delayedTrigger CAPTURE source (nested in the trigger's own script)", () => {
        const errors = validateAbilityEffectScript(
            abilityHost([
                {
                    op: "delayedTrigger",
                    timing: "next-end-of-combat",
                    oracleText: "destroy the blocker at end of combat",
                    capture: { $blk: { ref: "$event.blockerId" } },
                    effects: [{ op: "destroy", target: { ref: "$blk" } }],
                },
            ]),
            "Test (id)",
            "BLOCKERS_CONFIRMED"
        );
        expect(errors).toEqual([]);
    });

    it("rejects a family mismatch (object field in a player position)", () => {
        const errors = validateAbilityEffectScript(
            abilityHost([
                {
                    op: "loseLife",
                    player: { ref: "$event.blockerId" },
                    amount: 1,
                },
            ]),
            "Test (id)",
            "BLOCKERS_CONFIRMED"
        );
        expect(errors.length).toBeGreaterThan(0);
        expect(errors.join("\n")).toContain(
            "object field in a player position"
        );
    });

    // issue #4131 — the FIFTH family: a MAGNITUDE the event carries, whose one
    // legal position is a numeric `EffectValue`. Neither direction may fail
    // open: an id read as a number is NaN, a number read as an id names nothing.
    describe("the number family (DAMAGE_DEALT.amount, issue #4131)", () => {
        const gain = (amount: unknown) =>
            abilityHost([
                {
                    op: "gainLife",
                    player: "controller",
                    amount: amount as never,
                },
            ]);

        it("accepts $event.amount as a numeric amount at a DAMAGE_DEALT trigger site", () => {
            expect(
                validateAbilityEffectScript(
                    gain({ ref: "$event.amount" }),
                    "Test (id)",
                    "DAMAGE_DEALT"
                )
            ).toEqual([]);
        });

        it("rejects $event.amount at an event that carries no amount", () => {
            const errors = validateAbilityEffectScript(
                gain({ ref: "$event.amount" }),
                "Test (id)",
                "BLOCKERS_CONFIRMED"
            );
            expect(errors.join("\n")).toContain(
                'not a censused field for event "BLOCKERS_CONFIRMED"'
            );
        });

        it("rejects $event.amount at a spell / activated site (no firing event)", () => {
            const errors = validateAbilityEffectScript(
                gain({ ref: "$event.amount" }),
                "Test (id)",
                undefined
            );
            expect(errors.join("\n")).toContain(
                "only legal at a triggered-ability site"
            );
        });

        it("rejects a number field in a PLAYER position and in an OBJECT position", () => {
            const inPlayer = validateAbilityEffectScript(
                abilityHost([
                    {
                        op: "loseLife",
                        player: { ref: "$event.amount" },
                        amount: 1,
                    },
                ]),
                "Test (id)",
                "DAMAGE_DEALT"
            );
            expect(inPlayer.join("\n")).toContain(
                "number field in a player position"
            );
            const inObject = validateAbilityEffectScript(
                abilityHost([
                    { op: "destroy", target: { ref: "$event.amount" } },
                ]),
                "Test (id)",
                "DAMAGE_DEALT"
            );
            expect(inObject.join("\n")).toContain(
                "number field in a object position"
            );
        });

        it("rejects an OBJECT / PLAYER field in a numeric position", () => {
            for (const field of ["damagedPlayer", "damagedPermanent"]) {
                const errors = validateAbilityEffectScript(
                    gain({ ref: `$event.${field}` }),
                    "Test (id)",
                    "DAMAGE_DEALT"
                );
                expect(errors.join("\n"), field).toMatch(
                    /field in a number position/
                );
            }
        });

        it("rejects a number field as a delayedTrigger CAPTURE source", () => {
            const errors = validateAbilityEffectScript(
                abilityHost([
                    {
                        op: "delayedTrigger",
                        timing: "next-end-of-combat",
                        oracleText: "gain life at end of combat",
                        capture: { $n: { ref: "$event.amount" } },
                        effects: [
                            {
                                op: "gainLife",
                                player: "controller",
                                amount: 1,
                            },
                        ],
                    },
                ]),
                "Test (id)",
                "DAMAGE_DEALT"
            );
            expect(errors.join("\n")).toContain("is a number field");
        });
    });

    // issue #3206 — the THIRD family: a SPELL on the stack, whose one legal
    // position is `counter.target`. Neither direction may fail open.
    describe("the stack-object family (SPELL_CAST, issue #3206)", () => {
        it("accepts $event.spell as a counter target at a SPELL_CAST trigger site", () => {
            const errors = validateAbilityEffectScript(
                abilityHost([
                    { op: "counter", target: { ref: "$event.spell" } },
                ]),
                "Test (id)",
                "SPELL_CAST"
            );
            expect(errors).toEqual([]);
        });

        it("rejects a stack-object field in an ordinary OBJECT position", () => {
            // `destroy` resolves through `resolveObjectRef`'s BATTLEFIELD
            // recheck, which rejects every stack object — so this would
            // validate cleanly and then silently skip at runtime.
            const errors = validateAbilityEffectScript(
                abilityHost([
                    { op: "destroy", target: { ref: "$event.spell" } },
                ]),
                "Test (id)",
                "SPELL_CAST"
            );
            expect(errors.join("\n")).toContain(
                "stack-object field in a object position"
            );
        });

        it("rejects a PLAYER field in the counter-target position", () => {
            const errors = validateAbilityEffectScript(
                abilityHost([
                    { op: "counter", target: { ref: "$event.caster" } },
                ]),
                "Test (id)",
                "SPELL_CAST"
            );
            expect(errors.join("\n")).toContain(
                "player field in a stack-object position"
            );
        });

        // Review finding — the family must fail closed in the OTHER position
        // that takes an `$event` ref: a `delayedTrigger` capture. Its fire-time
        // re-binding looks the captured id up on the battlefield, then the
        // graveyard, then exile — a stack item is found in none of them, and a
        // spell that RESOLVED binds a different object (CR 400.7). Both are
        // silent, so the capture is refused rather than left to its consumer.
        it("rejects a stack-object field as a delayedTrigger CAPTURE source", () => {
            const errors = validateAbilityEffectScript(
                abilityHost([
                    {
                        op: "delayedTrigger",
                        timing: "next-end-step",
                        oracleText: "…",
                        capture: { $s: { ref: "$event.spell" } },
                        effects: [{ op: "destroy", target: { ref: "$s" } }],
                    },
                ]),
                "Test (id)",
                "SPELL_CAST"
            );
            expect(errors.join("\n")).toContain("is a stack-object field");
        });

        it("still accepts a PLAYER field as a capture source", () => {
            const errors = validateAbilityEffectScript(
                abilityHost([
                    {
                        op: "delayedTrigger",
                        timing: "next-end-step",
                        oracleText: "…",
                        capture: { $p: { ref: "$event.caster" } },
                        effects: [
                            {
                                op: "loseLife",
                                player: { ref: "$p" },
                                amount: 1,
                            },
                        ],
                    },
                ]),
                "Test (id)",
                "SPELL_CAST"
            );
            expect(errors).toEqual([]);
        });

        it("rejects an uncensused SPELL_CAST field", () => {
            const errors = validateAbilityEffectScript(
                abilityHost([
                    { op: "counter", target: { ref: "$event.bogusSpell" } },
                ]),
                "Test (id)",
                "SPELL_CAST"
            );
            expect(errors.join("\n")).toContain("not a censused field");
        });

        it("rejects $event.spell at a NON-SPELL_CAST trigger site", () => {
            const errors = validateAbilityEffectScript(
                abilityHost([
                    { op: "counter", target: { ref: "$event.spell" } },
                ]),
                "Test (id)",
                "BLOCKERS_CONFIRMED"
            );
            expect(errors.join("\n")).toContain("not a censused field");
        });
    });

    it("rejects an uncensused $event field", () => {
        const errors = validateAbilityEffectScript(
            abilityHost([{ op: "destroy", target: { ref: "$event.bogusId" } }]),
            "Test (id)",
            "BLOCKERS_CONFIRMED"
        );
        expect(errors.length).toBeGreaterThan(0);
        expect(errors.join("\n")).toContain("not a censused field");
    });

    // CR 509.1h (issue #2762) — the pair complement is censused on
    // BLOCKERS_CONFIRMED and nowhere else: an event with no attacker/blocker
    // pair has no "other combatant", and the census is what makes that a
    // STATIC error rather than a card that ships and silently no-ops.
    it("accepts $event.otherCombatant at a BLOCKERS_CONFIRMED trigger site", () => {
        const errors = validateAbilityEffectScript(
            abilityHost([
                {
                    op: "preventRegeneration",
                    target: { ref: "$event.otherCombatant" },
                },
            ]),
            "Test (id)",
            "BLOCKERS_CONFIRMED"
        );
        expect(errors).toEqual([]);
    });

    // The one error only a REGISTERED row can produce: an uncensused field
    // never reaches the family check. This is what pins the row's `family:
    // "object"` — the reject-elsewhere test above passes identically on a tree
    // where the row was never added at all.
    it("rejects $event.otherCombatant in a PLAYER position (family must match)", () => {
        const errors = validateAbilityEffectScript(
            abilityHost([
                {
                    op: "loseLife",
                    player: { ref: "$event.otherCombatant" },
                    amount: 1,
                },
            ]),
            "Test (id)",
            "BLOCKERS_CONFIRMED"
        );
        expect(errors.join("\n")).toContain(
            "family must match the ref position"
        );
    });

    it("rejects $event.otherCombatant at a NON-BLOCKERS_CONFIRMED trigger site", () => {
        const errors = validateAbilityEffectScript(
            abilityHost([
                {
                    op: "preventRegeneration",
                    target: { ref: "$event.otherCombatant" },
                },
            ]),
            "Test (id)",
            "DAMAGE_DEALT"
        );
        expect(errors.join("\n")).toContain("not a censused field");
    });

    it("rejects $event inside a delayedTrigger BODY (event gone at fire time)", () => {
        const errors = validateAbilityEffectScript(
            abilityHost([
                {
                    op: "delayedTrigger",
                    timing: "next-end-of-combat",
                    oracleText: "…",
                    effects: [
                        {
                            op: "destroy",
                            target: { ref: "$event.blockerId" },
                        },
                    ],
                },
            ]),
            "Test (id)",
            "BLOCKERS_CONFIRMED"
        );
        expect(errors.length).toBeGreaterThan(0);
        expect(errors.join("\n")).toContain("delayedTrigger body");
    });

    it("rejects $event on an ACTIVATED ability (no firing event)", () => {
        // No trigger event type passed → activated site.
        const errors = validateAbilityEffectScript(
            abilityHost([
                { op: "destroy", target: { ref: "$event.blockerId" } },
            ]),
            "Test (id)"
        );
        expect(errors.length).toBeGreaterThan(0);
        expect(errors.join("\n")).toContain("triggered-ability site");
    });

    it("rejects $event at a SPELL site", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    { op: "destroy", target: { ref: "$event.blockerId" } },
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
        expect(errors.join("\n")).toContain("triggered-ability site");
    });
});

describe("validateEffectScript — createTokenCopy `source` is an OBJECT position (issue #1459 / #1461)", () => {
    it("accepts a forEach `$each` snapshot as the copy source", () => {
        // Ocelot Pride's shape: iterate the tokens you control that entered
        // this turn and copy each one. `source` must be classified as an
        // object position by the ordered ref pass — otherwise the bare
        // `$each` binding name is parsed as a `<binding>.<property>` numeric
        // ref and reported as a malformed ref.
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "forEach",
                        select: {
                            set: "permanents",
                            zone: "battlefield",
                            controller: "controller",
                            filter: { isToken: true, enteredThisTurn: true },
                        },
                        effects: [
                            {
                                op: "createTokenCopy",
                                source: { ref: "$each" },
                                controller: "controller",
                            },
                        ],
                    },
                ],
            })
        );
        expect(errors).toEqual([]);
    });

    // CR 707.2's "except" clause (issue #2339). It is a JSON-pure literal bag
    // that `applyCopy` reads by KEY, so an unrecognised key is a silent no-op —
    // the exception simply never happens and the card ships wrong with a green
    // suite. The validator therefore rejects unknown keys and mistyped values
    // outright. (`$source` is pre-declared at ABILITY sites only, so these use
    // the same forEach `$each` source shape as the case above.)
    const withExcept = (except: unknown) =>
        host({
            effects: [
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        controller: "controller",
                        filter: { isToken: true },
                    },
                    effects: [
                        {
                            op: "createTokenCopy",
                            source: { ref: "$each" },
                            controller: "controller",
                            except,
                        },
                    ],
                } as unknown as EffectOp,
            ],
        });

    it("accepts a well-formed CR 707.2 `except` clause", () => {
        expect(
            validateEffectScript(
                withExcept({
                    basePower: 4,
                    baseToughness: 4,
                    colors: ["B"],
                    additionalSubtypes: ["Zombie"],
                    noManaCost: true,
                    imagePrintId: "print-id",
                })
            )
        ).toEqual([]);
    });

    it("rejects an `except` clause with an unknown key", () => {
        // A typo'd exception must be LOUD: `basePwer` would otherwise leave the
        // token at the copied card's printed body with nothing to show for it.
        const errors = validateEffectScript(withExcept({ basePwer: 4 }));
        expect(errors.join("\n")).toContain("except");
    });

    it("rejects an `except` clause with a mistyped value", () => {
        const errors = validateEffectScript(withExcept({ colors: ["Zombie"] }));
        expect(errors.join("\n")).toContain("except");
    });

    it("rejects an EMPTY `except` clause", () => {
        expect(validateEffectScript(withExcept({})).join("\n")).toContain(
            "except"
        );
    });

    it("still rejects an undefined binding in the source position", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "createTokenCopy",
                        source: { ref: "$nope" },
                        controller: "controller",
                    } as EffectOp,
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
        expect(errors.join("\n")).toContain("undefined binding");
    });
});

// CR 707.2 / 611.2a (issue #3236) — the `becomeCopy` Op. Two OBJECT positions
// on one Op (recipient and copied object), which is what makes the "same
// selector twice" mistake possible at all: it validates cleanly against every
// per-field rule and resolves to a permanent copying itself, a no-op the
// author cannot have meant. The clause the Oracle text actually carries —
// "except it's an artifact in addition to its other types" — is the shared
// `except` bag's new `additionalTypes` key (CR 707.9b).
describe("validateEffectScript — becomeCopy (issue #3236)", () => {
    const script = (op: unknown) => host({ effects: [op as EffectOp] });

    it("accepts two announced target slots with an additionalTypes except clause", () => {
        expect(
            validateEffectScript(
                script({
                    op: "becomeCopy",
                    target: { target: 0 },
                    source: { target: 1 },
                    except: { additionalTypes: ["Artifact"] },
                    duration: { phase: "end-of-turn" },
                })
            )
        ).toEqual([]);
    });

    it("rejects the SAME selector in both positions (CR 707.2 — a copy of itself)", () => {
        const errors = validateEffectScript(
            script({
                op: "becomeCopy",
                target: { target: 0 },
                source: { target: 0 },
            })
        );
        expect(errors.join("\n")).toContain("copy of itself");
    });

    it("rejects a mistyped additionalTypes entry", () => {
        const errors = validateEffectScript(
            script({
                op: "becomeCopy",
                target: { target: 0 },
                source: { target: 1 },
                except: { additionalTypes: ["Zombie"] },
            })
        );
        expect(errors.join("\n")).toContain("except");
    });
});

// issue #1568 — `{ opponentOf: EffectPlayerRef }`'s `collectRefUses` branch
// (validate.ts, "the wrapped ref occupies the EXACT SAME player position as
// the wrapping key"). A `{ ref }` nested inside `{ opponentOf }` must be
// classified with the OUTER keyHint (here "player"), not the child key name
// "opponentOf" the generic fallback would otherwise use — which mistags the
// ref as a "number" position and rejects `.controller` as an unknown
// property path. None of the four interpreter tests for this issue
// (`interpreter.test.ts`, "Effect Script player ref: { opponentOf }") use a
// bare `{ ref }` inside `{ opponentOf }` — they only exercise `"controller"`
// and `{ controllerOf: { target } }`, neither of which is a `{ ref }` shape —
// so this branch shipped with zero coverage; these are its tests.
describe("validateEffectScript — { opponentOf } wraps a { ref } at the SAME keyHint (issue #1568)", () => {
    it("accepts a { ref } nested ONE level inside { opponentOf } — Fractured Identity's own shape once the target's controller is captured by a bind", () => {
        const effects: EffectOp[] = [
            { op: "destroy", target: { target: 0 }, bind: "$dead" },
            {
                op: "gainLife",
                player: { opponentOf: { ref: "$dead.controller" } },
                amount: 1,
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("accepts a { ref } nested TWO levels inside { opponentOf } — the wrapper is recursive and re-complementing twice still resolves a player position", () => {
        const effects: EffectOp[] = [
            { op: "destroy", target: { target: 0 }, bind: "$dead" },
            {
                op: "gainLife",
                player: {
                    opponentOf: { opponentOf: { ref: "$dead.controller" } },
                },
                amount: 1,
            },
        ];
        expect(validateEffectScript(host({ effects }))).toEqual([]);
    });

    it("rejects { opponentOf: 42 } — the wrapped value must itself be an EffectPlayerRef", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "gainLife",
                        player: { opponentOf: 42 } as never,
                        amount: 1,
                    },
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
        expect(errors.join("\n")).toMatch(/field "player" has invalid value/);
    });

    it("rejects { opponentOf, ...extraKey } — the grammar is frozen to the single opponentOf key", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "gainLife",
                        player: {
                            opponentOf: "controller",
                            extra: "nope",
                        } as never,
                        amount: 1,
                    },
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
        expect(errors.join("\n")).toMatch(/field "player" has invalid value/);
    });
});

// issue #2993 — the moveZone ENTRY TYPE LINE: "return it to the battlefield.
// It's an enchantment." The field is consumed by the `target`-shape's
// reanimation branch and by nothing else, and BOTH halves are required: the
// author states the whole line, `[]` for no subtypes.
describe("validateEffectScript — moveZone attachTo (CR 303.4f)", () => {
    it("accepts an object-selector host on a reanimating target shape", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        target: { target: 0 },
                        to: "battlefield",
                        attachTo: { target: 1 },
                    } as EffectOp,
                ],
            })
        );
        expect(errors).toEqual([]);
    });

    it("accepts a bound snapshot ref as the host (an earlier Op's bind)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    { op: "exile", target: { target: 1 }, bind: "$h" },
                    {
                        op: "moveZone",
                        target: { target: 0 },
                        to: "battlefield",
                        attachTo: { ref: "$h" },
                    } as EffectOp,
                ],
            })
        );
        expect(errors.join("\n")).not.toContain("numeric position");
        expect(errors.join("\n")).not.toContain("number position");
    });

    it('rejects "attachTo" with a non-battlefield destination', () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        target: { target: 0 },
                        to: "hand",
                        attachTo: { target: 1 },
                    } as EffectOp,
                ],
            })
        );
        expect(errors.join("\n")).toContain('field "attachTo" is only valid');
    });

    it("rejects a malformed host selector", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        target: { target: 0 },
                        to: "battlefield",
                        attachTo: "creature",
                    } as unknown as EffectOp,
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
    });
});

describe("validateEffectScript — moveZone entersAs (issue #2993)", () => {
    it("accepts a well-formed entry type line on a reanimating target shape", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        target: { target: 0 },
                        to: "battlefield",
                        entersAs: { types: ["Enchantment"], subtypes: [] },
                    } as EffectOp,
                ],
            })
        );
        expect(errors).toEqual([]);
    });

    it('rejects "entersAs" with a non-battlefield destination', () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        target: { target: 0 },
                        to: "hand",
                        entersAs: { types: ["Enchantment"], subtypes: [] },
                    } as unknown as EffectOp,
                ],
            })
        );
        expect(errors.join("\n")).toContain('field "entersAs" is only valid');
    });

    it('rejects "entersAs" on the "cards" shape (its battlefield branch does not carry it)', () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        cards: { ref: "$picked" },
                        player: "controller",
                        from: "graveyard",
                        to: "battlefield",
                        entersAs: { types: ["Enchantment"], subtypes: [] },
                    } as unknown as EffectOp,
                ],
            })
        );
        expect(errors.join("\n")).toContain('field "entersAs" is only valid');
    });

    it("rejects an entry type line with no subtypes half — the fail-open shape", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        target: { target: 0 },
                        to: "battlefield",
                        entersAs: { types: ["Enchantment"] },
                    } as unknown as EffectOp,
                ],
            })
        );
        expect(errors.join("\n")).toContain("entersAs");
    });

    it("rejects an empty types array and an unknown card type", () => {
        for (const types of [[], ["Sheep"]]) {
            const errors = validateEffectScript(
                host({
                    effects: [
                        {
                            op: "moveZone",
                            target: { target: 0 },
                            to: "battlefield",
                            entersAs: { types, subtypes: [] },
                        } as unknown as EffectOp,
                    ],
                })
            );
            expect(errors.join("\n")).toContain("entersAs");
        }
    });
});

// issue #1726 — the moveZone POSITIONAL LIBRARY INSERT: a battlefield
// permanent target → library at a 1-based position from the top (Teferi,
// Hero of Dominaria's −3 "third from the top"). Permanent schema coverage
// for the new "position" field.
describe("validateEffectScript — moveZone target → library position (issue #1726)", () => {
    it("accepts a well-formed positional library insert", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        target: { target: 0 },
                        to: "library",
                        position: 3,
                    } as EffectOp,
                ],
            })
        );
        expect(errors).toEqual([]);
    });

    it('accepts an omitted "position" with to: "library" (top default / graveyard shuffle-in path)', () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        target: { target: 0 },
                        to: "library",
                    } as EffectOp,
                ],
            })
        );
        expect(errors).toEqual([]);
    });

    // issue #3242 — the position widened to `EffectLibraryPosition`.
    it.each([
        ["bottom", "bottom"],
        ["a beneathTop X", { beneathTop: { X: true } }],
        ["a beneathTop literal 0", { beneathTop: 0 }],
        ["a computed value", { X: true }],
    ])("accepts %s as the library position (issue #3242)", (_, position) => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        target: { target: 0 },
                        to: "library",
                        position,
                    } as EffectOp,
                ],
            })
        );
        expect(errors).toEqual([]);
    });

    it.each([
        ["a negative beneathTop", { beneathTop: -1 }],
        ["an unknown position word", "middle"],
        ["a zero literal", 0],
    ])("rejects %s as the library position (issue #3242)", (_, position) => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        target: { target: 0 },
                        to: "library",
                        position,
                    } as unknown as EffectOp,
                ],
            })
        );
        expect(errors).not.toEqual([]);
    });

    // issue #3242 — CR 108.3 `{ ownerOf: { target: n } }` player ref.
    it("accepts { ownerOf } on a target slot and rejects it on anything else (issue #3242)", () => {
        const script = (ownerOf: unknown) =>
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "optionChoice",
                            player: { ownerOf },
                            prompt: "Pick one.",
                            modes: [
                                {
                                    label: "Gain 1",
                                    effects: [
                                        {
                                            op: "gainLife",
                                            player: "controller",
                                            amount: 1,
                                        },
                                    ],
                                },
                            ],
                        } as unknown as EffectOp,
                    ],
                })
            );
        expect(script({ target: 0 })).toEqual([]);
        expect(script("controller")).not.toEqual([]);
    });

    // issue #3242 — a token spec's `staticEffectKeys` must name a factory.
    it("accepts a token's known staticEffectKeys and rejects an unknown key (issue #3242)", () => {
        const script = (staticEffectKeys: string[]) =>
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "createToken",
                            token: {
                                name: "Spirit",
                                types: ["Creature"],
                                subtypes: ["Spirit"],
                                power: 1,
                                toughness: 1,
                                staticEffectKeys,
                            },
                            controller: "controller",
                        } as unknown as EffectOp,
                    ],
                })
            );
        expect(
            script([
                "cant-block-non-spirit-self",
                "cant-be-blocked-by-non-spirit-self",
            ])
        ).toEqual([]);
        expect(script(["cant-be-blocked-by-anything"])).not.toEqual([]);
    });

    it('restrictCombat "scope" belongs to "must-block" alone (CR 702.39a)', () => {
        const check = (op: Record<string, unknown>) =>
            validateEffectScript(
                host({ effects: [op as unknown as EffectOp] })
            );
        const mustBlock = {
            op: "restrictCombat",
            restriction: "must-block",
            target: { target: 0 },
            attacker: { target: 1 },
        };
        expect(check({ ...mustBlock, scope: "combat" })).toEqual([]);
        expect(check({ ...mustBlock, scope: "phase" })).not.toEqual([]);
        expect(
            check({
                op: "restrictCombat",
                restriction: "cant-block",
                target: { target: 0 },
                scope: "combat",
            }).join("\n")
        ).toMatch(/"scope" is only allowed when "restriction" is "must-block"/);
    });

    it('restrictCombat "must-block" requires an "attacker" and no other mode accepts one (CR 509.1c, issue #3713)', () => {
        const check = (op: Record<string, unknown>) =>
            validateEffectScript(
                host({ effects: [op as unknown as EffectOp] })
            );
        expect(
            check({
                op: "restrictCombat",
                restriction: "must-block",
                target: { target: 0 },
                attacker: { target: 1 },
            })
        ).toEqual([]);
        expect(
            check({
                op: "restrictCombat",
                restriction: "must-block",
                target: { target: 0 },
            }).join("\n")
        ).toMatch(/"attacker" is required when "restriction" is "must-block"/);
        expect(
            check({
                op: "restrictCombat",
                restriction: "cant-block",
                target: { target: 0 },
                attacker: { target: 1 },
            }).join("\n")
        ).toMatch(/"attacker" is only allowed/);
    });

    it('rejects "position" with a non-library destination', () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        target: { target: 0 },
                        to: "hand",
                        position: 3,
                    } as EffectOp,
                ],
            })
        );
        expect(errors.join("\n")).toContain(
            'field "position" is only valid with "target" and to: "library"'
        );
    });

    it('rejects "position" on a non-target shape', () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        player: "controller",
                        from: "hand",
                        to: "library",
                        position: 3,
                    } as EffectOp,
                ],
            })
        );
        expect(errors.join("\n")).toContain(
            'field "position" is only valid on the "target" shape'
        );
    });

    it("rejects a non-positive position", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        target: { target: 0 },
                        to: "library",
                        position: 0,
                    } as EffectOp,
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
    });
});

// issue #1104 — the moveZone FOURTH shape: a filter-driven bulk sweep across
// one or more zones (Lobotomy). Permanent schema coverage for the new
// "fromZones" discriminator.
describe("validateEffectScript — moveZone fromZones/filter shape (issue #1104)", () => {
    it("accepts a well-formed fromZones sweep", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "choice",
                        kind: "choose-hand-card",
                        player: "controller",
                        zone: "hand",
                        zoneOwnerId: { target: 0 },
                        count: 1,
                        prompt: "Choose a card",
                        bind: "$chosen",
                    },
                    {
                        op: "moveZone",
                        player: { target: 0 },
                        fromZones: ["graveyard", "hand"],
                        filter: { name: { ref: "$chosen" } },
                        to: "exile",
                    } as EffectOp,
                ],
            })
        );
        expect(errors).toEqual([]);
    });

    it("refuses a library leg: a library is searched (CR 701.23b)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        player: { target: 0 },
                        fromZones: ["graveyard", "library"],
                        filter: { name: "Bear" },
                        to: "exile",
                    } as EffectOp,
                ],
            })
        );
        expect(errors.join("\n")).toContain(
            '"fromZones" may not list "library"'
        );
    });

    it("accepts a bindAll on the sweep and reads it as a picks binding", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        player: { target: 0 },
                        fromZones: ["graveyard"],
                        filter: { type: "Creature" },
                        to: "exile",
                        bindAll: "$exiled",
                    },
                    {
                        op: "if",
                        predicate: { picksNonEmpty: { ref: "$exiled" } },
                        then: [
                            {
                                op: "choice",
                                kind: "search-library",
                                player: "controller",
                                zone: "library",
                                zoneOwnerId: { target: 0 },
                                filter: { name: { ref: "$exiled" } },
                                count: { min: 0, max: 999 },
                                prompt: "Search.",
                                bind: "$found",
                            },
                        ],
                    },
                ],
            })
        );
        expect(errors).toEqual([]);
    });

    it('requires "player" alongside fromZones', () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        fromZones: ["hand"],
                        filter: { name: "Bear" },
                        to: "exile",
                    } as EffectOp,
                ],
            })
        );
        expect(errors.join("\n")).toContain(
            'field "player" is required with "fromZones"'
        );
    });

    it('requires "filter" alongside fromZones', () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        player: "controller",
                        fromZones: ["hand"],
                        to: "exile",
                    } as EffectOp,
                ],
            })
        );
        expect(errors.join("\n")).toContain(
            'field "filter" is required with "fromZones"'
        );
    });

    it("rejects fromZones combined with target or cards", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        target: { target: 0 },
                        player: "controller",
                        fromZones: ["hand"],
                        filter: { name: "Bear" },
                        to: "exile",
                    } as EffectOp,
                ],
            })
        );
        expect(errors.join("\n")).toContain(
            'at most one of "target" / "cards" / "fromZones"'
        );
    });

    it('rejects to: "battlefield" and to: "library-top" for the fromZones shape', () => {
        for (const to of ["battlefield", "library-top"]) {
            const errors = validateEffectScript(
                host({
                    effects: [
                        {
                            op: "moveZone",
                            player: "controller",
                            fromZones: ["hand"],
                            filter: { name: "Bear" },
                            to,
                        } as EffectOp,
                    ],
                })
            );
            expect(errors.join("\n")).toContain(
                `to: "${to}" is not valid with "fromZones"`
            );
        }
    });

    it("rejects an empty fromZones array", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        player: "controller",
                        fromZones: [],
                        filter: { name: "Bear" },
                        to: "exile",
                    } as EffectOp,
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
    });

    it('rejects "filter" on a shape other than fromZones', () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        target: { target: 0 },
                        filter: { name: "Bear" },
                        to: "hand",
                    } as EffectOp,
                ],
            })
        );
        expect(errors.join("\n")).toContain(
            'field "filter" is only valid with "fromZones"'
        );
    });
});

// `choice.candidates` + `choice.bindOther` — the constructs that make
// "choose one of THEM, then act on the other" (Barrin's Spite) expressible:
// the pick is narrowed to already-known battlefield objects, and the
// complement is snapshotted under its own binding.
/** Drops a key entirely — an optional field set to `undefined` is not the same
 *  as an absent one for `Object.keys`-based schema walks. */
function omitKey(op: EffectOp, key: string): EffectOp {
    const clone = { ...(op as Record<string, unknown>) };
    delete clone[key];
    return clone as EffectOp;
}

describe("validateEffectScript — choice candidates / bindOther", () => {
    const candidateChoice = (over: Record<string, unknown> = {}) =>
        ({
            op: "choice",
            kind: "sacrifice-permanents",
            player: { controllerOf: { target: 0 } },
            zone: "battlefield",
            candidates: [{ target: 0 }, { target: 1 }],
            count: 1,
            prompt: "Choose which of the two creatures to sacrifice",
            bind: "$sacrificed",
            bindOther: "$spared",
            ...over,
        }) as EffectOp;

    it("accepts the well-formed shape and resolves a ref to bindOther", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    candidateChoice(),
                    {
                        op: "sacrifice",
                        permanents: { ref: "$sacrificed" },
                    } as EffectOp,
                    {
                        op: "moveZone",
                        target: { ref: "$spared" },
                        to: "hand",
                    } as EffectOp,
                ],
            })
        );
        expect(errors).toEqual([]);
    });

    it("rejects candidates outside the battlefield", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    candidateChoice({
                        kind: "choose-hand-card",
                        zone: "hand",
                    }),
                ],
            })
        );
        expect(errors.join("\n")).toContain(
            'valid only with zone: "battlefield"'
        );
    });

    // issue #3205 — the ONE principled exception to "candidates ⇒ battlefield":
    // a LIBRARY set the script itself REVEALED (CR 701.20a), picked through the
    // dedicated `choose-library-card` kind. Everything that could make that
    // exception fail open is refused below.
    describe("the revealed-library exception (CR 701.20a / 400.2)", () => {
        const searchThenPick = (over: Record<string, unknown> = {}) =>
            host({
                effects: [
                    {
                        op: "choice",
                        kind: "search-library",
                        player: "controller",
                        zone: "library",
                        count: 3,
                        prompt: "Search for three cards.",
                        bind: "$found",
                    },
                    {
                        op: "reveal",
                        player: "controller",
                        cards: { ref: "$found" },
                    },
                    {
                        op: "choice",
                        kind: "choose-library-card",
                        player: { target: 0 },
                        zoneOwnerId: "controller",
                        zone: "library",
                        candidates: [{ ref: "$found" }],
                        count: 1,
                        prompt: "Choose one.",
                        bind: "$kept",
                        ...over,
                    },
                ] as EffectOp[],
            });

        it("accepts a revealed, bound library set picked by a foreign chooser", () => {
            expect(validateEffectScript(searchThenPick())).toEqual([]);
        });

        it("rejects the same pick when nothing revealed the set", () => {
            const script = searchThenPick();
            // Drop the `reveal` Op — the bind and the pick are unchanged, so
            // the ONLY thing missing is what made the set public.
            const effects = (script.effects as EffectOp[]).filter(
                (op) => (op as { op: string }).op !== "reveal"
            );
            const errors = validateEffectScript({ ...script, effects });
            expect(errors.join("\n")).toContain("was never revealed");
        });

        // Review finding — the STATIC reveal check is the whole security
        // property: the wire exposure is driven by the pick's `candidateIds`
        // and never consults `knownTo`, so a reveal that made nothing public
        // about the picked-from library must not satisfy it.
        it("rejects a reveal aimed at a DIFFERENT player's zones", () => {
            const script = searchThenPick();
            const effects = (script.effects as EffectOp[]).map((op) =>
                (op as { op: string }).op === "reveal"
                    ? ({
                          op: "reveal",
                          // Scans the TARGET's zones, not the controller's —
                          // it grants nothing about the library being picked
                          // from, so the pick would expose three never-shown
                          // cards to the chooser.
                          player: { target: 0 },
                          cards: { ref: "$found" },
                      } as EffectOp)
                    : op
            );
            const errors = validateEffectScript({ ...script, effects });
            expect(errors.join("\n")).toContain(
                "revealed to a DIFFERENT player's zones"
            );
        });

        // Review finding — `bindOther` snapshots the unpicked candidate as a
        // PERMANENT, which was implied safe only while `candidates` implied
        // `zone: "battlefield"`. The exception broke that implication.
        it("rejects bindOther on the library pick — an unpicked library card is not a permanent", () => {
            const errors = validateEffectScript(
                searchThenPick({ bindOther: "$other" })
            );
            expect(errors.join("\n")).toContain(
                '"bindOther" is valid only with zone: "battlefield"'
            );
        });

        it("rejects a candidate that is not a picks binding", () => {
            const errors = validateEffectScript(
                searchThenPick({ candidates: [{ target: 0 }] })
            );
            expect(errors.join("\n")).toContain(
                "must each be a bare binding ref"
            );
        });

        it("rejects the kind without a candidates set — it would raise a pick over the WHOLE library", () => {
            const script = searchThenPick();
            const effects = (script.effects as EffectOp[]).map((op) =>
                (op as { kind?: string }).kind === "choose-library-card"
                    ? (omitKey(op, "candidates") as EffectOp)
                    : op
            );
            const errors = validateEffectScript({ ...script, effects });
            expect(errors.join("\n")).toContain(
                'requires zone: "library" and a "candidates" set'
            );
        });

        // Narrowed by issue #2600, deliberately: `graveyard`/`exile` moved out
        // of this list because they are PUBLIC zones (CR 400.2) — see the
        // bound-set describe below, which pins what they now accept and, with
        // this case, that an OBJECT SELECTOR is still refused there. `hand` is
        // the one zone left that nothing can name ahead of the pick.
        it("still rejects candidates in the HAND, and object selectors in a public zone", () => {
            const handErrors = validateEffectScript(
                host({
                    effects: [
                        candidateChoice({
                            kind: "choose-hand-card",
                            zone: "hand",
                            bindOther: undefined,
                        }),
                    ],
                })
            );
            expect(handErrors.join("\n")).toContain(
                'valid only with zone: "battlefield"'
            );
            for (const [kind, zone] of [
                ["choose-graveyard-card", "graveyard"],
                ["choose-exile-card", "exile"],
            ] as const) {
                const errors = validateEffectScript(
                    host({
                        effects: [
                            candidateChoice({
                                kind,
                                zone,
                                bindOther: undefined,
                            }),
                        ],
                    })
                );
                expect(
                    errors.join("\n"),
                    `${kind} / ${zone} must refuse an announced-target selector`
                ).toContain("must each be a bare binding ref");
            }
        });
    });

    // issue #2600 — the SECOND exception to "candidates ⇒ battlefield": a
    // PUBLIC zone (CR 400.2), where nothing has to be revealed because the
    // zone is already public and the binding only says WHICH of its cards.
    describe("the public-zone bound set (CR 400.2, issue #2600)", () => {
        const millThenPick = (over: Record<string, unknown> = {}) =>
            host({
                effects: [
                    {
                        op: "mill",
                        player: "controller",
                        count: 3,
                        bindAll: "$milled",
                    },
                    {
                        op: "choice",
                        kind: "choose-graveyard-card",
                        player: "controller",
                        zone: "graveyard",
                        candidates: [{ ref: "$milled" }],
                        filter: { type: "Land" },
                        count: { min: 0, max: 1 },
                        prompt: "You may put a land card from among them into your hand.",
                        bind: "$kept",
                        ...over,
                    },
                    {
                        op: "moveZone",
                        cards: { ref: "$kept" },
                        player: "controller",
                        from: "graveyard",
                        to: "hand",
                    },
                ] as EffectOp[],
            });

        it("accepts a graveyard pick scoped to a milled set", () => {
            expect(validateEffectScript(millThenPick())).toEqual([]);
        });

        it("accepts the same shape in exile", () => {
            const script = millThenPick({
                kind: "choose-exile-card",
                zone: "exile",
            });
            const effects = (script.effects as EffectOp[]).map((op) =>
                (op as { op: string }).op === "moveZone"
                    ? ({ ...(op as object), from: "exile" } as EffectOp)
                    : op
            );
            expect(validateEffectScript({ ...script, effects })).toEqual([]);
        });

        it("rejects a candidate naming a binding no earlier Op declared", () => {
            const errors = validateEffectScript(
                millThenPick({ candidates: [{ ref: "$never" }] })
            );
            expect(errors.join("\n")).toContain(
                "must name a picks binding an EARLIER Op"
            );
        });

        it("rejects a candidate naming a SNAPSHOT binding — a family mismatch", () => {
            // `mill`'s own `bind` is the snapshot of the FIRST milled card, not
            // a set: reading it as a candidate source would offer one card and
            // silently look like a working "from among them".
            const script = millThenPick({ candidates: [{ ref: "$first" }] });
            const effects = (script.effects as EffectOp[]).map((op) =>
                (op as { op: string }).op === "mill"
                    ? ({ ...(op as object), bind: "$first" } as EffectOp)
                    : op
            );
            const errors = validateEffectScript({ ...script, effects });
            expect(errors.join("\n")).toContain(
                "must name a picks binding an EARLIER Op"
            );
        });

        it("rejects a candidate set that is the pick's OWN bind", () => {
            const errors = validateEffectScript(
                millThenPick({ candidates: [{ ref: "$kept" }] })
            );
            expect(errors.join("\n")).toContain("is this choice's OWN bind");
        });

        it("rejects a bindAll that re-declares an existing binding", () => {
            const script = millThenPick();
            const effects = (script.effects as EffectOp[]).map((op) =>
                (op as { op: string }).op === "mill"
                    ? ({
                          ...(op as object),
                          bind: "$milled",
                      } as EffectOp)
                    : op
            );
            const errors = validateEffectScript({ ...script, effects });
            expect(errors.join("\n")).toContain(
                'bindAll "$milled" re-declares an existing binding'
            );
        });

        // Review round 1 — the mismatch the `choose-library-card` sibling
        // already catches for its reveal's audience, asked about the PILE
        // instead: "target player mills three cards. You may put a land card
        // from among them into your hand" written with the pick left
        // defaulting to the controller's own graveyard validates, resolves,
        // intersects with nothing and silently does half the card's text.
        it("rejects a pick aimed at a DIFFERENT player's zone than the binding filled", () => {
            const script = millThenPick();
            const effects = (script.effects as EffectOp[]).map((op) =>
                (op as { op: string }).op === "mill"
                    ? ({ ...(op as object), player: { target: 0 } } as EffectOp)
                    : op
            );
            const errors = validateEffectScript({ ...script, effects });
            expect(errors.join("\n")).toContain(
                "holds cards in a DIFFERENT player's graveyard"
            );
        });

        it("accepts the foreign-zone shape once the pick names that zone owner", () => {
            const script = millThenPick({ zoneOwnerId: { target: 0 } });
            const effects = (script.effects as EffectOp[]).map((op) =>
                (op as { op: string }).op === "mill"
                    ? ({ ...(op as object), player: { target: 0 } } as EffectOp)
                    : (op as { op: string }).op === "moveZone"
                      ? ({
                            ...(op as object),
                            player: { target: 0 },
                        } as EffectOp)
                      : op
            );
            expect(validateEffectScript({ ...script, effects })).toEqual([]);
        });

        // Review round 1 — `nameCard`'s `bind` is tagged "picks" too,
        // but a nameCard binding stores a card NAME, not an instance id, so it
        // would intersect with nothing. The family check alone cannot tell the
        // two apart; the producer allow-list can.
        it("rejects a nameCard binding as a candidate source — it stores a name, not an id", () => {
            const errors = validateEffectScript(
                host({
                    effects: [
                        {
                            op: "nameCard",
                            player: "controller",
                            prompt: "Name a card.",
                            bind: "$named",
                        },
                        {
                            op: "choice",
                            kind: "choose-graveyard-card",
                            player: "controller",
                            zone: "graveyard",
                            candidates: [{ ref: "$named" }],
                            count: 1,
                            prompt: "Choose one.",
                            bind: "$kept",
                        },
                    ] as EffectOp[],
                })
            );
            expect(errors.join("\n")).toContain(
                "not known to be in a public zone"
            );
        });

        it("accepts a candidate list naming SEVERAL bindings", () => {
            expect(
                validateEffectScript(
                    host({
                        effects: [
                            {
                                op: "mill",
                                player: "controller",
                                count: 1,
                                bindAll: "$first",
                            },
                            {
                                op: "mill",
                                player: "controller",
                                count: 1,
                                bindAll: "$second",
                            },
                            {
                                op: "choice",
                                kind: "choose-graveyard-card",
                                player: "controller",
                                zone: "graveyard",
                                candidates: [
                                    { ref: "$first" },
                                    { ref: "$second" },
                                ],
                                count: 1,
                                prompt: "Choose one.",
                                bind: "$kept",
                            },
                        ] as EffectOp[],
                    })
                )
            ).toEqual([]);
        });

        // Crabomination (issue #7594): "target opponent exiles the top card
        // of their library, a card at random from their hand … cast a spell
        // from among cards exiled this way" — a face-up library exile and a
        // bound pick moved into exile are both public-zone sets (CR 400.2).
        function exileThenPick(faceDown: boolean): EffectOp[] {
            return [
                {
                    op: "exileTopOfLibrary",
                    player: "opponent",
                    count: 1,
                    bindAll: "$top",
                    ...(faceDown ? { faceDown: true } : {}),
                },
                {
                    op: "selectAtRandom",
                    zone: "hand",
                    zoneOwnerId: "opponent",
                    count: 1,
                    bind: "$fromHand",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$fromHand" },
                    player: "opponent",
                    from: "hand",
                    to: "exile",
                },
                {
                    op: "choice",
                    kind: "choose-exile-card",
                    player: "controller",
                    zone: "exile",
                    zoneOwnerId: "opponent",
                    candidates: [{ ref: "$top" }, { ref: "$fromHand" }],
                    count: 1,
                    prompt: "Choose one.",
                    bind: "$kept",
                },
            ] as EffectOp[];
        }

        it("accepts a face-up exileTopOfLibrary bindAll and a pick moved into exile as candidate sources", () => {
            expect(
                validateEffectScript(host({ effects: exileThenPick(false) }))
            ).toEqual([]);
        });

        it("rejects a FACE-DOWN exileTopOfLibrary bindAll — face-down exile is not public (CR 406.3)", () => {
            const errors = validateEffectScript(
                host({ effects: exileThenPick(true) })
            );
            expect(errors.join("\n")).toContain(
                'candidate "$top" names a picks binding whose cards are not known to be in a public zone'
            );
            expect(errors.join("\n")).not.toContain('candidate "$fromHand"');
        });

        it("rejects an EXILED set read by a graveyard pick — the sets never intersect", () => {
            const effects = exileThenPick(false).map((op) =>
                (op as { op: string }).op === "choice"
                    ? ({
                          ...(op as object),
                          kind: "choose-graveyard-card",
                          zone: "graveyard",
                      } as EffectOp)
                    : op
            );
            const errors = validateEffectScript(host({ effects }));
            expect(errors.join("\n")).toContain(
                'candidate "$top" holds cards in the exile, not the graveyard being picked from'
            );
            expect(errors.join("\n")).toContain(
                'candidate "$fromHand" holds cards in the exile, not the graveyard being picked from'
            );
        });

        it("rejects a random pick that never moved into a public zone", () => {
            const effects = exileThenPick(false).filter(
                (op) => (op as { op: string }).op !== "moveZone"
            );
            const errors = validateEffectScript(host({ effects }));
            expect(errors.join("\n")).toContain(
                'candidate "$fromHand" names a picks binding whose cards are not known to be in a public zone'
            );
        });

        it("rejects bindOther on a public-zone pick — an unpicked graveyard card is not a permanent", () => {
            const errors = validateEffectScript(
                millThenPick({ bindOther: "$other" })
            );
            expect(errors.join("\n")).toContain(
                '"bindOther" is valid only with zone: "battlefield"'
            );
        });
    });

    it("rejects bindOther without candidates", () => {
        const errors = validateEffectScript(
            host({
                effects: [omitKey(candidateChoice(), "candidates")],
            })
        );
        expect(errors.join("\n")).toContain(
            '"bindOther" requires "candidates"'
        );
    });

    it("rejects a bindOther name that re-declares an existing binding", () => {
        const errors = validateEffectScript(
            host({
                effects: [candidateChoice({ bindOther: "$sacrificed" })],
            })
        );
        expect(errors.join("\n")).toContain("re-declares an existing binding");
    });
});

// --- exileSelf / shuffleSelfIntoLibrary on a PERMANENT spell (issue #1097) --
//
// Both Ops redirect the resolving SPELL's own post-resolution destination —
// but only `finalizeSpellResolution`'s non-permanent branch (`gre/state.ts`)
// ever reads either flag. A permanent card (Creature/Artifact/Enchantment/
// Planeswalker/Battle/Land, CR 300.1) declaring either Op in its
// spell-resolution `effects[]` would get a functional-looking no-op instead
// of the redirect it names — caught here as a static authoring error instead.
describe("validateEffectScript — exileSelf/shuffleSelfIntoLibrary rejected on a permanent spell (issue #1097)", () => {
    it("rejects exileSelf on a Creature card", () => {
        const errors = validateEffectScript(
            host({
                types: ["Creature"],
                effects: [{ op: "exileSelf" }],
            })
        );
        expect(
            errors.some(
                (e) => /"exileSelf"/.test(e) && /permanent card/.test(e)
            )
        ).toBe(true);
    });

    it("rejects shuffleSelfIntoLibrary on an Artifact card", () => {
        const errors = validateEffectScript(
            host({
                types: ["Artifact"],
                effects: [{ op: "shuffleSelfIntoLibrary" }],
            })
        );
        expect(
            errors.some(
                (e) =>
                    /"shuffleSelfIntoLibrary"/.test(e) &&
                    /permanent card/.test(e)
            )
        ).toBe(true);
    });

    it("catches the Op nested inside an if branch, not just at the top level", () => {
        const errors = validateEffectScript(
            host({
                types: ["Enchantment"],
                effects: [
                    {
                        op: "if",
                        predicate: { left: 1, op: "ge", right: 1 },
                        then: [{ op: "exileSelf" }],
                        else: [],
                    },
                ],
            })
        );
        expect(errors.some((e) => /"exileSelf"/.test(e))).toBe(true);
    });

    it("accepts exileSelf on an Instant/Sorcery (Restock's own shape, issue #1097)", () => {
        const errors = validateEffectScript(
            host({
                types: ["Sorcery"],
                effects: [
                    { op: "moveZone", target: { target: 0 }, to: "hand" },
                    { op: "moveZone", target: { target: 1 }, to: "hand" },
                    { op: "exileSelf" },
                ],
            })
        );
        expect(errors).toEqual([]);
    });
});

// CR 608.2c — `returnSelfToHand` moves the card where it is printed, so an Op
// may follow it: "Return ~ to its owner's hand, then discard a card at random"
// (Hanabi Blast) is a valid script.
describe("validateEffectScript — returnSelfToHand may be followed by later Ops (CR 608.2c)", () => {
    it("accepts an Op after it", () => {
        expect(
            validateEffectScript(
                host({
                    types: ["Instant"],
                    effects: [
                        { op: "returnSelfToHand" },
                        {
                            op: "discardAtRandom",
                            player: "controller",
                            count: 1,
                        },
                    ],
                })
            )
        ).toEqual([]);
    });
});

// --- hideaway Op + its two supporting vocabulary additions (CR 702.75, issue
// #783) ----------------------------------------------------------------------
describe("hideaway Op + linked-exile / library-count vocabulary (CR 702.75, issue #783)", () => {
    it("accepts the hideaway Op with just player + look", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        { op: "hideaway", player: "controller", look: 4 },
                    ],
                })
            )
        ).toEqual([]);
    });

    it("rejects a hideaway Op carrying lookDistribute vocabulary the keyword does not offer", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    // `take` / `destination` / `optional` are deliberately NOT
                    // part of hideaway (CR 702.75a exiles exactly one card to a
                    // fixed destination, and it is not a "may").
                    {
                        op: "hideaway",
                        player: "controller",
                        look: 4,
                        take: 2,
                    } as unknown as EffectOp,
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
    });

    /** An activated-ability effect-script host (the shape
     *  `validateAbilityEffectScript` takes — the ABILITY, not the card). */
    const abilityHost = (effects: EffectOp[]) => ({
        id: "play-hidden",
        oracleText: "{U}, {T}: You may play the exiled card.",
        cost: { mana: { U: 1 }, tap: true },
        useStack: true,
        effects,
    });

    it("accepts grantCastFromExile with the CR 607 linked-exile selector", () => {
        expect(
            validateAbilityEffectScript(
                abilityHost([
                    {
                        op: "grantCastFromExile",
                        card: { exiledWithSource: true },
                        player: "controller",
                        window: "this-turn",
                        withoutPayingManaCost: true,
                        includesLand: true,
                    },
                ]),
                "Test Host"
            )
        ).toEqual([]);
    });

    it("rejects a malformed linked-exile selector", () => {
        const errors = validateAbilityEffectScript(
            abilityHost([
                {
                    op: "grantCastFromExile",
                    card: { exiledWithSource: false },
                    player: "controller",
                } as unknown as EffectOp,
            ]),
            "Test Host"
        );
        expect(errors.length).toBeGreaterThan(0);
    });

    const libraryGate = (spec: Record<string, unknown>): EffectOp[] => [
        {
            op: "if",
            predicate: {
                left: { count: spec },
                op: "le",
                right: 20,
            },
            then: [{ op: "draw", player: "controller", count: 1 }],
        } as unknown as EffectOp,
    ];

    it("accepts a library count scoped to one player and to the all-players minimum", () => {
        expect(
            validateEffectScript(
                host({
                    effects: libraryGate({
                        zone: "library",
                        controller: "controller",
                    }),
                })
            )
        ).toEqual([]);
        expect(
            validateEffectScript(
                host({
                    effects: libraryGate({
                        zone: "library",
                        smallestAcrossPlayers: true,
                    }),
                })
            )
        ).toEqual([]);
    });

    it("rejects a filtered or type-counted library count — the zone is hidden, nothing honest to match", () => {
        expect(
            validateEffectScript(
                host({
                    effects: libraryGate({
                        zone: "library",
                        controller: "controller",
                        filter: { type: "Creature" },
                    }),
                })
            ).length
        ).toBeGreaterThan(0);
        expect(
            validateEffectScript(
                host({
                    effects: libraryGate({
                        zone: "library",
                        controller: "controller",
                        countTypes: true,
                    }),
                })
            ).length
        ).toBeGreaterThan(0);
    });

    it("rejects mixing smallestAcrossPlayers with a controller or with acrossAllPlayers", () => {
        expect(
            validateEffectScript(
                host({
                    effects: libraryGate({
                        zone: "library",
                        smallestAcrossPlayers: true,
                        controller: "controller",
                    }),
                })
            ).length
        ).toBeGreaterThan(0);
        expect(
            validateEffectScript(
                host({
                    effects: libraryGate({
                        zone: "graveyard",
                        smallestAcrossPlayers: true,
                        acrossAllPlayers: true,
                    }),
                })
            ).length
        ).toBeGreaterThan(0);
    });
});

// --- hand count + difference value (issue #2006) ---------------------------
//
// The design's whole defence against an expression grammar is what the
// validator REJECTS: a `difference` operand is a terminal (positive-int
// literal or a single `count`), so nesting is unrepresentable; `from: 0` is
// refused because it would be a back-door unary negation of `minus`; and a
// `hand` count is a pure CARDINALITY read (CR 402.2 — hidden zone, public
// size), so a `filter`/`countTypes` on it is refused exactly as it is on
// `library`. Untested, those are claims rather than guarantees.

describe('validateEffectScript — count zone:"hand" + difference (issue #2006)', () => {
    const loseLife = (amount: unknown): EffectOp[] => [
        { op: "loseLife", player: "opponent", amount } as unknown as EffectOp,
    ];

    const handCount = (extra: Record<string, unknown> = {}) => ({
        count: { zone: "hand", controller: "opponent", ...extra },
    });

    it("accepts a bare hand count and a difference of the accepted operand shapes", () => {
        expect(
            validateEffectScript(host({ effects: loseLife(handCount()) }))
        ).toEqual([]);
        // count − count (Dark Suspicions), count − literal (Ivory Tower's
        // "hand minus 4"), literal − count (The Rack's "3 minus their hand").
        for (const difference of [
            {
                from: handCount(),
                minus: { count: { zone: "hand", controller: "controller" } },
            },
            { from: handCount(), minus: 4 },
            { from: 3, minus: handCount() },
        ]) {
            expect(
                validateEffectScript(
                    host({ effects: loseLife({ difference }) })
                )
            ).toEqual([]);
        }
    });

    it("rejects `from: 0` — the back-door unary negation the signed grammar's `negate` already owns", () => {
        for (const from of [0, -2]) {
            expect(
                validateEffectScript(
                    host({
                        effects: loseLife({
                            difference: { from, minus: handCount() },
                        }),
                    })
                ).length
            ).toBeGreaterThan(0);
        }
        // Symmetrically on the subtrahend — neither operand slot is a hole.
        expect(
            validateEffectScript(
                host({
                    effects: loseLife({
                        difference: { from: handCount(), minus: 0 },
                    }),
                })
            ).length
        ).toBeGreaterThan(0);
    });

    // CR 121.1 (issue #3240) — the third terminal `difference` accepts, and
    // the standalone value member it is built from.
    const drawn = (of: unknown = "controller") => ({
        cardsDrawnThisTurn: { of },
    });

    it("accepts the cardsDrawnThisTurn value member on its own and in BOTH difference slots", () => {
        expect(
            validateEffectScript(host({ effects: loseLife(drawn()) }))
        ).toEqual([]);
        for (const difference of [
            { from: drawn(), minus: 1 },
            { from: 4, minus: drawn("opponent") },
        ]) {
            expect(
                validateEffectScript(
                    host({ effects: loseLife({ difference }) })
                )
            ).toEqual([]);
        }
    });

    it("rejects a malformed cardsDrawnThisTurn — extra keys, missing `of`, non-player `of`", () => {
        // `{ target: N }` IS a legal player selector (an announced slot), so
        // the rejected shapes are the ones the SHAPE checker owns: a second
        // key (no per-member arithmetic — that is `difference`'s job), a
        // missing `of`, a non-object spec, and an `of` that is not a player
        // ref at all.
        for (const value of [
            { cardsDrawnThisTurn: { of: "controller", minus: 1 } },
            { cardsDrawnThisTurn: { of: "everyone" } },
            { cardsDrawnThisTurn: {} },
            { cardsDrawnThisTurn: true },
        ]) {
            expect(
                validateEffectScript(host({ effects: loseLife(value) })).length
            ).toBeGreaterThan(0);
        }
    });

    it("family-checks `of` as a PLAYER position, not the object position the `of` key otherwise means", () => {
        // The `of` key means OBJECT for `counters`/`manaValue`, so without the
        // ordered ref pass's own `cardsDrawnThisTurn` case a players-set
        // `$each` under it reads as an object binding and the script is
        // wrongly rejected. Inside a players `forEach`, this must be clean.
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "forEach",
                            select: { set: "players" },
                            effects: [
                                {
                                    op: "loseLife",
                                    player: { ref: "$each" },
                                    amount: drawn({ ref: "$each" }),
                                },
                            ],
                        } as never,
                    ],
                })
            )
        ).toEqual([]);
    });

    it("does NOT widen `divide` — no shipped card halves a per-turn tally", () => {
        expect(
            validateEffectScript(
                host({
                    effects: loseLife({
                        divide: { value: drawn(), by: 2, rounding: "up" },
                    }),
                })
            ).length
        ).toBeGreaterThan(0);
    });

    it("rejects a NESTED difference — the operand type is a terminal, so the grammar stays depth-1", () => {
        expect(
            validateEffectScript(
                host({
                    effects: loseLife({
                        difference: {
                            from: {
                                difference: { from: handCount(), minus: 1 },
                            },
                            minus: 1,
                        },
                    }),
                })
            ).length
        ).toBeGreaterThan(0);
        // …and in the `minus` slot, and for a non-terminal value member
        // (`X`) that `isEffectValue` would otherwise have accepted.
        expect(
            validateEffectScript(
                host({
                    effects: loseLife({
                        difference: {
                            from: 3,
                            minus: {
                                difference: { from: handCount(), minus: 1 },
                            },
                        },
                    }),
                })
            ).length
        ).toBeGreaterThan(0);
        expect(
            validateEffectScript(
                host({
                    effects: loseLife({
                        difference: { from: { X: true }, minus: 1 },
                    }),
                })
            ).length
        ).toBeGreaterThan(0);
    });

    // CR 402.3 / 701.20a (issue #2150) — the hand count's `filter` restriction
    // is lifted, but only OVER A REVEALED HAND: a `reveal { player, zone:
    // "hand" }` earlier in the same list makes it public, and "the number of
    // cards of that color revealed this way" (Darigaaz, the Igniter) counts
    // exactly that set. The shape check says the FIELD is legal; the ordered
    // pass says the READ is honest.
    const revealOpponentHand = {
        op: "reveal",
        player: "opponent",
        zone: "hand",
    } as unknown as EffectOp;

    it("accepts a `filter` on a REVEALED hand count, standalone and inside a difference operand (issue #2150)", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        revealOpponentHand,
                        ...loseLife(handCount({ filter: { color: "B" } })),
                    ],
                })
            )
        ).toEqual([]);
        // The operand slot runs the same checks, so accepting it there is not
        // a second decision — it is the same one, asserted where the old
        // rejection was also asserted.
        expect(
            validateEffectScript(
                host({
                    effects: [
                        revealOpponentHand,
                        ...loseLife({
                            difference: {
                                from: handCount({ filter: { type: "Land" } }),
                                minus: 1,
                            },
                        }),
                    ],
                })
            )
        ).toEqual([]);
    });

    it("rejects a filtered hand count with NO reveal, one revealing the WRONG hand, or one that comes after (CR 402.3)", () => {
        // No reveal at all — the read would turn a hidden zone into a public
        // number with nothing having been shown.
        expect(
            validateEffectScript(
                host({
                    effects: loseLife(handCount({ filter: { color: "B" } })),
                })
            ).length
        ).toBeGreaterThan(0);
        // A reveal of the CONTROLLER's hand makes nothing public about the
        // opponent's — `reveal` scans the named player's zones only.
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "reveal",
                            player: "controller",
                            zone: "hand",
                        } as unknown as EffectOp,
                        ...loseLife(handCount({ filter: { color: "B" } })),
                    ],
                })
            ).length
        ).toBeGreaterThan(0);
        // ORDER is the rule: a reveal AFTER the count has not happened yet
        // when the count reads (CR 608.2c — instructions in the order
        // written).
        expect(
            validateEffectScript(
                host({
                    effects: [
                        ...loseLife(handCount({ filter: { color: "B" } })),
                        revealOpponentHand,
                    ],
                })
            ).length
        ).toBeGreaterThan(0);
        // An UNFILTERED hand count is untouched — its size is public.
        expect(
            validateEffectScript(host({ effects: loseLife(handCount()) }))
        ).toEqual([]);
    });

    it("a reveal in a nested body does not license a filtered count OUTSIDE it, or vice versa (fails closed)", () => {
        // A `forEach` body, not an `if` — an `if` needs a predicate, and a
        // predicate naming an undeclared binding produces an error of its
        // OWN, which would make this whole assertion pass for the wrong
        // reason. Both halves below are scripts whose ONLY defect is the one
        // under test.
        const nest = (effects: EffectOp[]) =>
            ({
                op: "forEach",
                select: { set: "players" },
                effects,
            }) as unknown as EffectOp;

        // The body may not run, so nothing it reveals can be relied on — the
        // same list scoping `revealedBindings` uses for the
        // `choose-library-card` invariant.
        expect(
            validateEffectScript(
                host({
                    effects: [
                        nest([revealOpponentHand]),
                        ...loseLife(handCount({ filter: { color: "B" } })),
                    ],
                })
            ).length
        ).toBeGreaterThan(0);
        // And the mirror: a reveal in the OUTER list does NOT reach into a
        // nested body, which starts with an empty set.
        expect(
            validateEffectScript(
                host({
                    effects: [
                        revealOpponentHand,
                        nest(loseLife(handCount({ filter: { color: "B" } }))),
                    ],
                })
            ).length
        ).toBeGreaterThan(0);
        // Control: the SAME nesting with the reveal inside the same body as
        // the count is legal, which is what proves the two rejections above
        // are about scope and not about `forEach`.
        expect(
            validateEffectScript(
                host({
                    effects: [
                        nest([
                            revealOpponentHand,
                            ...loseLife(handCount({ filter: { color: "B" } })),
                        ]),
                    ],
                })
            )
        ).toEqual([]);
    });

    it("refuses the two BATTLEFIELD-only filter booleans off the battlefield (CR 111.7 / 400.7)", () => {
        // `matchesCardFilter` — the matcher every non-battlefield count branch
        // falls back to — evaluates neither `isToken` nor `enteredThisTurn`,
        // so admitting them on a hidden zone would match EVERY card: a whole
        // hand counted instead of 0. The fail-OPEN class, newly reachable now
        // that a hand filter is legal.
        for (const zone of ["hand", "graveyard"] as const) {
            for (const filter of [
                { isToken: true },
                { enteredThisTurn: true },
            ]) {
                expect(
                    validateEffectScript(
                        host({
                            effects: [
                                revealOpponentHand,
                                ...loseLife({
                                    count: {
                                        zone,
                                        controller: "opponent",
                                        filter,
                                    },
                                }),
                            ],
                        })
                    ).length
                ).toBeGreaterThan(0);
            }
        }
        // Both stay legal on the battlefield, where they are honest.
        expect(
            validateEffectScript(
                host({
                    effects: loseLife({
                        count: {
                            zone: "battlefield",
                            controller: "opponent",
                            filter: { isToken: true },
                        },
                    }),
                })
            )
        ).toEqual([]);
    });

    it("rejects a filtered hand count under an all-players scope — no reveal can make that set public", () => {
        for (const scope of [
            { acrossAllPlayers: true },
            { smallestAcrossPlayers: true },
        ]) {
            expect(
                validateEffectScript(
                    host({
                        effects: [
                            revealOpponentHand,
                            ...loseLife({
                                count: {
                                    zone: "hand",
                                    filter: { color: "B" },
                                    ...scope,
                                },
                            }),
                        ],
                    })
                ).length
            ).toBeGreaterThan(0);
        }
    });

    it("still rejects `countTypes` on a hand count, and a `filter` on a LIBRARY count (issue #2150)", () => {
        // Delirium (CR 207.2c — an ability word, no CR entry of its own) is a graveyard reading; no card counts card
        // types in a hand, so the composition stays unshipped rather than
        // untested.
        expect(
            validateEffectScript(
                host({ effects: loseLife(handCount({ countTypes: true })) })
            ).length
        ).toBeGreaterThan(0);
        // CR 401.2 — the library is hidden and NOTHING in a script makes it
        // public card-by-card, so its count stays cardinality-only. This is
        // the half of the old restriction that did not move.
        const libraryCount = (extra: Record<string, unknown> = {}) => ({
            count: { zone: "library", controller: "opponent", ...extra },
        });
        expect(
            validateEffectScript(host({ effects: loseLife(libraryCount()) }))
        ).toEqual([]);
        for (const extra of [
            { filter: { type: "Land" } },
            { countTypes: true },
        ]) {
            expect(
                validateEffectScript(
                    host({ effects: loseLife(libraryCount(extra)) })
                ).length
            ).toBeGreaterThan(0);
        }
    });

    it("rejects a malformed difference shape (missing operand, extra key)", () => {
        for (const difference of [
            { from: handCount() },
            { minus: handCount() },
            { from: 3, minus: 1, plus: 1 },
            {},
        ]) {
            expect(
                validateEffectScript(
                    host({ effects: loseLife({ difference }) })
                ).length
            ).toBeGreaterThan(0);
        }
    });
});

// --- plus value (issue #12359) ----------------------------------------------
//
// `difference`'s addition counterpart: two TERMINAL operands (positive-int
// literal or one `count`), so a nested value or `X` operand is refused and
// the value grammar stays depth-1.

describe("validateEffectScript — plus (issue #12359)", () => {
    const loseLife = (amount: unknown): EffectOp[] => [
        { op: "loseLife", player: "opponent", amount } as unknown as EffectOp,
    ];
    const count = {
        count: { zone: "graveyard", controller: "controller" },
    };
    const rejects = (amount: unknown) =>
        expect(
            validateEffectScript(host({ effects: loseLife(amount) })).length
        ).toBeGreaterThan(0);

    it("accepts literal + count, count + literal and count + count", () => {
        for (const plus of [
            { value: 2, add: count },
            { value: count, add: 1 },
            { value: count, add: count },
        ]) {
            expect(
                validateEffectScript(host({ effects: loseLife({ plus }) }))
            ).toEqual([]);
        }
    });

    it("rejects a NESTED plus or difference, and an `X` operand — depth-1", () => {
        rejects({
            plus: { value: { plus: { value: 1, add: count } }, add: 1 },
        });
        rejects({
            plus: { value: 2, add: { plus: { value: 1, add: count } } },
        });
        rejects({
            plus: { value: 2, add: { difference: { from: count, minus: 1 } } },
        });
        rejects({ plus: { value: { X: true }, add: 1 } });
    });

    it("rejects a malformed plus — missing operand, extra key, non-positive literal", () => {
        rejects({ plus: { value: 2 } });
        rejects({ plus: { add: count } });
        rejects({ plus: { value: 2, add: count, times: 2 } });
        rejects({ plus: { value: 0, add: count } });
        rejects({ plus: { value: count, add: -1 } });
        rejects({ plus: true });
    });
});

// --- scaled value (issue #2366) ---------------------------------------------
//
// The static sweep must accept every terminal operand `scaled` was built for
// (literal, count, X — the reason it exists) and reject anything that would
// widen it into an expression grammar: a nested `scaled`, a `difference`
// operand, or an `X`/ref-valued `times`.

describe("validateEffectScript — scaled (issue #2366)", () => {
    const loseLife = (amount: unknown): EffectOp[] => [
        { op: "loseLife", player: "opponent", amount } as unknown as EffectOp,
    ];

    it("accepts every terminal operand: literal, count, and X", () => {
        for (const value of [
            3,
            { count: { zone: "battlefield", controller: "controller" } },
            { X: true },
        ]) {
            expect(
                validateEffectScript(
                    host({ effects: loseLife({ scaled: { value, times: 2 } }) })
                )
            ).toEqual([]);
        }
    });

    it("rejects a NESTED scaled — the operand type is a terminal, so the grammar stays depth-1", () => {
        expect(
            validateEffectScript(
                host({
                    effects: loseLife({
                        scaled: {
                            value: { scaled: { value: 3, times: 2 } },
                            times: 2,
                        },
                    }),
                })
            ).length
        ).toBeGreaterThan(0);
    });

    it("rejects a `difference` as the scaled operand — a terminal, not a full EffectValue", () => {
        expect(
            validateEffectScript(
                host({
                    effects: loseLife({
                        scaled: {
                            value: { difference: { from: 3, minus: 1 } },
                            times: 2,
                        },
                    }),
                })
            ).length
        ).toBeGreaterThan(0);
    });

    it("rejects a non-positive-int `times` (0, negative, fractional)", () => {
        for (const times of [0, -2, 1.5]) {
            expect(
                validateEffectScript(
                    host({ effects: loseLife({ scaled: { value: 3, times } }) })
                ).length
            ).toBeGreaterThan(0);
        }
    });

    it("rejects an `X`/ref-valued `times` — the multiplier is a literal only (mirrors count.times, issue #999)", () => {
        for (const times of [{ X: true }, { ref: "$source.power" }]) {
            expect(
                validateEffectScript(
                    host({ effects: loseLife({ scaled: { value: 3, times } }) })
                ).length
            ).toBeGreaterThan(0);
        }
    });

    it("rejects a malformed scaled shape (missing key, extra key)", () => {
        for (const scaled of [
            { value: 3 },
            { times: 2 },
            { value: 3, times: 2, extra: 1 },
            {},
        ]) {
            expect(
                validateEffectScript(host({ effects: loseLife({ scaled }) }))
                    .length
            ).toBeGreaterThan(0);
        }
    });
});

// --- divide value (issue #2385) ---------------------------------------------
//
// The static sweep must accept every terminal operand `divide` was built for
// (literal, count — no X, deliberately narrower than `scaled`) and a
// mandatory `rounding`, and reject anything that would widen it into an
// expression grammar or make rounding silently optional.

describe("validateEffectScript — divide (issue #2385)", () => {
    const loseLife = (amount: unknown): EffectOp[] => [
        { op: "loseLife", player: "opponent", amount } as unknown as EffectOp,
    ];

    it("accepts both terminal operands: literal and count", () => {
        for (const value of [
            3,
            { count: { zone: "battlefield", controller: "controller" } },
        ]) {
            expect(
                validateEffectScript(
                    host({
                        effects: loseLife({
                            divide: { value, by: 2, rounding: "up" },
                        }),
                    })
                )
            ).toEqual([]);
        }
    });

    it("accepts a cost-`sacrificed` read as the dividend (CR 608.2h)", () => {
        expect(
            validateEffectScript(
                host({
                    effects: loseLife({
                        divide: {
                            value: { sacrificed: { read: "power" } },
                            by: 2,
                            rounding: "down",
                        },
                    }),
                })
            )
        ).toEqual([]);
        // Still a terminal: a malformed `sacrificed` is refused.
        expect(
            validateEffectScript(
                host({
                    effects: loseLife({
                        divide: {
                            value: { sacrificed: { read: "colors" } },
                            by: 2,
                            rounding: "down",
                        },
                    }),
                })
            ).length
        ).toBeGreaterThan(0);
    });

    it("accepts both rounding directions", () => {
        for (const rounding of ["up", "down"]) {
            expect(
                validateEffectScript(
                    host({
                        effects: loseLife({
                            divide: { value: 3, by: 2, rounding },
                        }),
                    })
                )
            ).toEqual([]);
        }
    });

    it("rejects an `X` operand — divide stays as narrow as difference, no X dividend", () => {
        expect(
            validateEffectScript(
                host({
                    effects: loseLife({
                        divide: { value: { X: true }, by: 2, rounding: "up" },
                    }),
                })
            ).length
        ).toBeGreaterThan(0);
    });

    it("accepts the source's cast-time X as a dividend at an ability site, and refuses every other ref (CR 400.7d)", () => {
        const drawHalf = (ref: string) =>
            [
                {
                    op: "draw",
                    player: "controller",
                    count: {
                        divide: { value: { ref }, by: 2, rounding: "down" },
                    },
                },
            ] as EffectOp[];
        expect(
            validateAbilityEffectScript(
                host({ effects: drawHalf("$source.chosenXOnCast") }),
                "Test Card"
            )
        ).toEqual([]);
        // Not off another snapshot, not a stat read, not at a spell site.
        for (const ref of ["$source.power", "$host.chosenXOnCast"]) {
            expect(
                validateAbilityEffectScript(
                    host({ effects: drawHalf(ref) }),
                    "Test Card"
                ).length
            ).toBeGreaterThan(0);
        }
        expect(
            validateEffectScript(
                host({ effects: drawHalf("$source.chosenXOnCast") })
            ).length
        ).toBeGreaterThan(0);
    });

    it("the cast-time X is a numeric read: legal as an amount, never a player, and still no difference or scaled operand", () => {
        const X = { ref: "$source.chosenXOnCast" };
        const drawing = (count: unknown, player: unknown = "controller") =>
            [{ op: "draw", player, count }] as unknown as EffectOp[];
        expect(
            validateAbilityEffectScript(
                host({ effects: drawing(X) }),
                "Test Card"
            )
        ).toEqual([]);
        for (const effects of [
            drawing(1, X),
            drawing({ difference: { from: X, minus: 1 } }),
            drawing({ scaled: { value: X, times: 2 } }),
            drawing({
                divide: {
                    value: { divide: { value: X, by: 2, rounding: "up" } },
                    by: 2,
                    rounding: "down",
                },
            }),
        ]) {
            expect(
                validateAbilityEffectScript(host({ effects }), "Test Card")
                    .length
            ).toBeGreaterThan(0);
        }
    });

    it("rejects a NESTED divide — the operand type is a terminal, so the grammar stays depth-1", () => {
        expect(
            validateEffectScript(
                host({
                    effects: loseLife({
                        divide: {
                            value: {
                                divide: { value: 4, by: 2, rounding: "up" },
                            },
                            by: 2,
                            rounding: "up",
                        },
                    }),
                })
            ).length
        ).toBeGreaterThan(0);
    });

    it("rejects a non-positive-int `by` (0, negative, fractional)", () => {
        for (const by of [0, -2, 1.5]) {
            expect(
                validateEffectScript(
                    host({
                        effects: loseLife({
                            divide: { value: 3, by, rounding: "up" },
                        }),
                    })
                ).length
            ).toBeGreaterThan(0);
        }
    });

    it("rejects a missing or invalid `rounding` — mandatory, no default (CR 107.1a)", () => {
        for (const rounding of [undefined, "nearest", "toward-zero", 1]) {
            const divide: Record<string, unknown> = { value: 3, by: 2 };
            if (rounding !== undefined) divide.rounding = rounding;
            expect(
                validateEffectScript(host({ effects: loseLife({ divide }) }))
                    .length
            ).toBeGreaterThan(0);
        }
    });

    it("rejects a malformed divide shape (missing key, extra key)", () => {
        for (const divide of [
            { value: 3, by: 2 },
            { by: 2, rounding: "up" },
            { value: 3, rounding: "up" },
            { value: 3, by: 2, rounding: "up", extra: 1 },
            {},
        ]) {
            expect(
                validateEffectScript(host({ effects: loseLife({ divide }) }))
                    .length
            ).toBeGreaterThan(0);
        }
    });
});

// --- delayedTrigger "until-next-turn-creature-attacks-you" timing
// (CR 606 / 603.7a / 506.2, issue #2385, review round 2) -------------------

describe("validateEffectScript — delayedTrigger until-next-turn-creature-attacks-you (issue #2385)", () => {
    it("accepts the timing with an $event.soleAttacker-reading body, no targetPlayer/watch", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "delayedTrigger",
                            timing: "until-next-turn-creature-attacks-you",
                            oracleText:
                                "Whenever a creature attacks you or a planeswalker you control, it gets -1/-0 until end of turn.",
                            effects: [
                                {
                                    op: "pump",
                                    target: { ref: "$event.soleAttacker" },
                                    power: -1,
                                    toughness: 0,
                                    duration: { phase: "end-of-turn" },
                                },
                            ],
                        },
                    ],
                })
            )
        ).toEqual([]);
    });

    it("rejects targetPlayer on this timing (phase-boundary-only field)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "until-next-turn-creature-attacks-you",
                        targetPlayer: "controller",
                        oracleText: "x",
                        effects: [{ op: "becomeMonarch" }],
                    } as unknown as EffectOp,
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
        expect(errors.join("\n")).toMatch(/"targetPlayer".*only valid/);
    });

    it("rejects watch on this timing (instance-scoped-only field)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "until-next-turn-creature-attacks-you",
                        watch: { ref: "$source" },
                        oracleText: "x",
                        effects: [{ op: "becomeMonarch" }],
                    } as unknown as EffectOp,
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
        expect(errors.join("\n")).toMatch(/"watch".*only valid/);
    });
});

// --- targetMatchesGraveyardFilter predicate (issue #2385) -------------------

describe("validateEffectScript — targetMatchesGraveyardFilter (issue #2385)", () => {
    it("accepts an announced target, a player ref, and a card filter", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "moveZone",
                            target: { target: 0 },
                            to: "hand",
                        },
                        {
                            op: "if",
                            predicate: {
                                targetMatchesGraveyardFilter: { target: 0 },
                                player: "controller",
                                filter: { color: "G" },
                            },
                            then: [],
                        },
                    ],
                })
            )
        ).toEqual([]);
    });

    it("rejects a missing `player` or `filter`", () => {
        for (const pred of [
            {
                targetMatchesGraveyardFilter: { target: 0 },
                filter: { color: "G" },
            },
            {
                targetMatchesGraveyardFilter: { target: 0 },
                player: "controller",
            },
        ]) {
            expect(
                validateEffectScript(
                    host({
                        effects: [
                            {
                                op: "if",
                                predicate: pred,
                                then: [],
                            } as unknown as EffectOp,
                        ],
                    })
                ).length
            ).toBeGreaterThan(0);
        }
    });

    // Review round 2 (PR #2487) — `collectRefUses`'s object-family keyHint
    // list was missing "targetMatchesGraveyardFilter", so a `{ ref: "$each"
    // }` there mis-tagged as a NUMBER ref and failed as a "malformed ref"
    // even though the predicate routes through the identical object-selector
    // path `objectMatchesFilter` uses one line above it (validate.ts). The
    // type doc on `targetMatchesGraveyardFilter` advertises this exact form
    // (a forEach-driven graveyard sweep, not just an announced target).
    it("accepts the $each form inside a forEach (review round 2, #2487)", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "forEach",
                            select: {
                                set: "graveyard",
                                controller: "controller",
                            },
                            effects: [
                                {
                                    op: "if",
                                    predicate: {
                                        targetMatchesGraveyardFilter: {
                                            ref: "$each",
                                        },
                                        player: "controller",
                                        filter: { color: "G" },
                                    },
                                    then: [],
                                },
                            ],
                        },
                    ],
                })
            )
        ).toEqual([]);
    });
});

// ---------------------------------------------------------------------------
// Reserved `$target<N>.name` ref (issue #2065) — static half.
//
// The ref namespace has more than one consumer and they do not share code:
// the interpreter RESOLVES a ref, the validator REF-CHECKS it against the
// declared-binding map. A reserved name only the interpreter learns about
// passes its unit test and is then rejected catalogue-wide here; one only the
// validator learns about ships and silently resolves to nothing. These cases
// pin the validator half — one per row of the PR's producer census, including
// every must-NOT row.
// ---------------------------------------------------------------------------

/** Winnow's shape: a board count filtered by the announced target's own name. */
const sameNameCount = (ref: string): EffectOp[] => [
    {
        op: "if",
        predicate: {
            left: {
                count: {
                    zone: "battlefield",
                    acrossAllPlayers: true,
                    filter: { name: { ref } },
                },
            },
            op: "ge",
            right: 2,
        },
        then: [{ op: "destroy", target: { target: 0 } }],
    },
];

describe("validateEffectScript — reserved $target<N>.name ref (issue #2065)", () => {
    it("accepts $target0.name in a filter name position with no preceding bind", () => {
        expect(
            validateEffectScript(
                host({ effects: sameNameCount("$target0.name") })
            )
        ).toEqual([]);
    });

    it("accepts a higher slot index ($target1.name — a multi-target script)", () => {
        expect(
            validateEffectScript(
                host({ effects: sameNameCount("$target1.name") })
            )
        ).toEqual([]);
    });

    it("rejects an unsupported property path on the reserved ref", () => {
        // `.power` is a legal SNAPSHOT property, but `$target0` is not a
        // snapshot binding and the string path has no reader for it — so it
        // must fail statically rather than resolve to undefined at runtime.
        const errors = validateEffectScript(
            host({ effects: sameNameCount("$target0.power") })
        );
        expect(errors.length).toBeGreaterThan(0);
        expect(errors.join("\n")).toMatch(/\$target0/);
    });

    it("rejects a bare $target0 (no property) in a name position", () => {
        expect(
            validateEffectScript(host({ effects: sameNameCount("$target0") }))
                .length
        ).toBeGreaterThan(0);
    });

    it("rejects a near-miss that is not the reserved shape ($targetX, $target)", () => {
        for (const ref of ["$targetX.name", "$target.name", "$targets0.name"]) {
            expect(
                validateEffectScript(host({ effects: sameNameCount(ref) }))
                    .length
            ).toBeGreaterThan(0);
        }
    });

    it("rejects the reserved ref in a NUMBER position (no numeric reader)", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "dealDamage",
                            amount: { ref: "$target0.name" },
                            to: { target: 0 },
                        },
                    ],
                })
            ).length
        ).toBeGreaterThan(0);
    });

    it("rejects the reserved ref in a PICKS position (moveZone cards)", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "moveZone",
                            cards: { ref: "$target0.name" },
                            to: "hand",
                        } as never,
                    ],
                })
            ).length
        ).toBeGreaterThan(0);
    });

    it("rejects the reserved ref in an OBJECT position (destroy target)", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        { op: "destroy", target: { ref: "$target0.name" } },
                    ],
                })
            ).length
        ).toBeGreaterThan(0);
    });

    it("rejects a bind that SHADOWS a reserved target name", () => {
        // The interpreter reads `$target0` from `ctx.targets` and never
        // consults the binding store, so a bind under that name would be
        // written and silently ignored by every reader.
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "destroy",
                            target: { target: 0 },
                            bind: "$target0",
                        },
                    ],
                })
            ).length
        ).toBeGreaterThan(0);
    });

    it("still rejects an undeclared ordinary binding in a name position", () => {
        // The non-reserved half of the `name` position is unchanged by the
        // split out of `picks` (issues #1085 / #1104).
        const errors = validateEffectScript(
            host({ effects: sameNameCount("$neverBound") })
        );
        expect(errors.length).toBeGreaterThan(0);
        expect(errors.join("\n")).toMatch(/undefined binding/);
    });
});

// A `createToken` Op's `token.triggeredAbilities[]` (CR 707.2, issue #2364) —
// `isEffectTokenSpec`/`isTokenTriggeredAbility` shape checks, plus the
// nested-`createToken` `effects[]` validation pass (mirrors the coverage
// `token.activatedAbilities[]` gets structurally, one ability-kind later).
describe("validateEffectScript — createToken token.triggeredAbilities[] (CR 707.2, issue #2364)", () => {
    const validToken = {
        name: "Pest",
        types: ["Creature"] as CardType[],
        subtypes: ["Pest"],
        power: 1,
        toughness: 1,
    };

    it("accepts a well-formed triggeredAbilities descriptor", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "createToken",
                            token: {
                                ...validToken,
                                triggeredAbilities: [
                                    {
                                        id: "pest-dies",
                                        oracleText:
                                            "When this token dies, you gain 1 life.",
                                        event: "CREATURE_DIED",
                                        effects: [
                                            {
                                                op: "gainLife",
                                                player: "controller",
                                                amount: 1,
                                            },
                                        ],
                                    },
                                ],
                            },
                            controller: "controller",
                        } as EffectOp,
                    ],
                })
            )
        ).toEqual([]);
    });

    it("rejects an unknown event kind", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "createToken",
                        token: {
                            ...validToken,
                            triggeredAbilities: [
                                {
                                    id: "pest-dies",
                                    oracleText: "When this token dies, ...",
                                    event: "DAMAGE_DEALT",
                                    effects: [
                                        {
                                            op: "gainLife",
                                            player: "controller",
                                            amount: 1,
                                        },
                                    ],
                                },
                            ],
                        },
                        controller: "controller",
                    } as unknown as EffectOp,
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
    });

    it("rejects a `resolve`/`effect` field — DSL-only, no closure escape hatch", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "createToken",
                        token: {
                            ...validToken,
                            triggeredAbilities: [
                                {
                                    id: "pest-dies",
                                    oracleText: "When this token dies, ...",
                                    event: "CREATURE_DIED",
                                    effects: [],
                                    resolve: () => {},
                                },
                            ],
                        },
                        controller: "controller",
                    } as unknown as EffectOp,
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
    });

    it("validates the ability's effects[] independently (bad ref inside the token trigger is caught)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "createToken",
                        token: {
                            ...validToken,
                            triggeredAbilities: [
                                {
                                    id: "pest-dies",
                                    oracleText: "When this token dies, ...",
                                    event: "CREATURE_DIED",
                                    effects: [
                                        {
                                            op: "gainLife",
                                            player: "controller",
                                            amount: { ref: "$neverBound" },
                                        },
                                    ],
                                },
                            ],
                        },
                        controller: "controller",
                    } as EffectOp,
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
        expect(errors.join("\n")).toMatch(
            /createToken token\.triggeredAbilities/
        );
    });
});

describe("validateEffectScript — reflexiveTrigger inline targetRequirement (CR 603.3d, review finding on issue #2365)", () => {
    // A `reflexiveTrigger` (CR 603.12) queues its own targeted trigger via
    // `StackItem.inlineTargetRequirement`, resolved by the SAME
    // `triggerTargetMinMax` (gre/rules.ts) a card-def `TriggeredAbility`
    // uses. That resolver has no CR 601.2b X-announcement step (603.3d
    // incorporates 601.2c–d, not 601.2b), so it collapses ANY `max: "X"`
    // straight down to `min` — a `{min, max: "X"}` inline requirement would
    // tsc-check and then silently choose zero variable targets at runtime.
    // `isInlineTargetRequirement` rejects that object-form shape on purpose
    // (not merely as a side effect of the bare-integer check next to it) —
    // this is that rejection's permanent proof, so nobody "fixes" the
    // integer check into accepting it without noticing what breaks.
    const reflexive = (count: unknown): EffectOp => ({
        op: "reflexiveTrigger",
        oracleText: "When you do, ~ deals damage to any target.",
        targetRequirement: { type: "any", count } as never,
        effects: [{ op: "dealDamage", amount: 1, to: { target: 0 } }],
    });

    it("accepts a bare 'X' count (the pre-existing always-inert shape)", () => {
        expect(
            validateEffectScript(host({ effects: [reflexive("X")] }))
        ).toEqual([]);
    });

    it("accepts a fixed-integer object-form count", () => {
        expect(
            validateEffectScript(
                host({ effects: [reflexive({ min: 0, max: 2 })] })
            )
        ).toEqual([]);
        expect(
            validateEffectScript(host({ effects: [reflexive({ min: 1 })] }))
        ).toEqual([]);
    });

    it("REJECTS the object-form 'up to X' shape { min, max: \"X\" } deliberately", () => {
        const errors = validateEffectScript(
            host({ effects: [reflexive({ min: 0, max: "X" })] })
        );
        expect(errors.length).toBeGreaterThan(0);
        expect(errors.join("\n")).toMatch(
            /Op "reflexiveTrigger" field "targetRequirement" has invalid value/
        );
    });
});

describe("validateEffectScript — a number worked out as a reflexive ability is created (CR 603.12, CR 608.2h)", () => {
    const three = { value: 3 };
    const body: EffectOp[] = [
        { op: "gainLife", player: "controller", amount: { ref: "$n" } },
    ];
    const errorsOf = (op: unknown) =>
        validateEffectScript(host({ effects: [op as EffectOp] })).join("\n");

    it("a captured value is a number inside the body", () => {
        expect(
            errorsOf({
                op: "reflexiveTrigger",
                oracleText: "When you do, you gain 3 life.",
                capture: { $n: three },
                effects: body,
            })
        ).toBe("");
        expect(
            errorsOf({
                op: "reflexiveTrigger",
                oracleText: "When you do, destroy it.",
                capture: { $n: three },
                effects: [{ op: "destroy", target: { ref: "$n" } }],
            })
        ).not.toBe("");
    });

    it("a delayed trigger captures objects, not values", () => {
        expect(
            errorsOf({
                op: "delayedTrigger",
                timing: "next-end-step",
                oracleText: "You gain 3 life.",
                capture: { $n: three },
                effects: body,
            })
        ).not.toBe("");
    });

    it("a ceiling on the target's mana value needs a target", () => {
        const capped = (targetRequirement?: object) =>
            errorsOf({
                op: "reflexiveTrigger",
                oracleText: "When you do, …",
                targetManaValueAtMost: 3,
                ...(targetRequirement && { targetRequirement }),
                effects: [{ op: "draw", player: "controller", count: 1 }],
            });
        expect(capped({ type: "Creature", count: 1 })).toBe("");
        expect(capped()).toMatch(/needs a "targetRequirement"/);
    });
});

describe("validateAbilityEffectScript — modes[] XOR ability-level body (CR 700.2 / 603.3c, issue #2461)", () => {
    // A MODAL ability's body lives on its modes; resolution dispatches the
    // chosen mode and IGNORES an ability-level body, so declaring both is a
    // silently-dead effect. The check has to run even though the ability
    // carries no `effects[]` of its own — that is the normal shape of a modal
    // ability, and the spell-site pattern (keyed off `def.effects`) would never
    // fire for it.
    const modes = [
        {
            id: "a",
            label: "A",
            oracleText: "A.",
            effects: [{ op: "draw", count: 1 }],
        },
    ];

    it("rejects modes[] alongside an ability-level effects[]", () => {
        const errors = validateAbilityEffectScript(
            {
                id: "ab",
                modes,
                effects: [{ op: "draw", count: 1 }],
            },
            "Test Card (test-id)"
        );
        expect(errors.join("\n")).toMatch(
            /declares both modes\[\] and effects — a modal ability's body lives on its modes/
        );
    });

    it("rejects modes[] alongside an ability-level resolve()", () => {
        const errors = validateAbilityEffectScript(
            {
                id: "ab",
                modes,
                resolve: () => {},
            },
            "Test Card (test-id)"
        );
        expect(errors.join("\n")).toMatch(
            /declares both modes\[\] and resolve/
        );
    });

    it("rejects modes[] alongside ability-level resolveSteps", () => {
        const errors = validateAbilityEffectScript(
            {
                id: "ab",
                modes,
                resolveSteps: [() => {}],
            },
            "Test Card (test-id)"
        );
        expect(errors.join("\n")).toMatch(
            /declares both modes\[\] and resolveSteps/
        );
    });

    it("accepts a modal ability with no ability-level body", () => {
        expect(
            validateAbilityEffectScript(
                { id: "ab", modes },
                "Test Card (test-id)"
            )
        ).toEqual([]);
    });

    /** The same one-mode list, typed as the factory's `modes` parameter. */
    const typedModes: AbilityMode[] = [
        {
            id: "a",
            label: "A",
            oracleText: "A.",
            effects: [{ op: "draw", player: "controller", count: 1 }],
        },
    ];

    // The three checks above are only reachable if the ability the AUTHOR wrote
    // is the ability the validator sees. `enteredTrigger` builds most ETB
    // triggers in the catalogue, so if it dropped a body passed alongside
    // `modes` the conflict would be invisible catalogue-wide and the mode-less
    // body would ship inert.
    it("sees a body the enteredTrigger factory was given alongside modes[]", () => {
        const built = enteredTrigger({
            id: "ab",
            oracleText: "When this creature enters, choose one — • A.",
            scope: "self",
            modes: typedModes,
            effects: [
                { op: "draw", player: "controller", count: 1 },
            ] as EffectOp[],
        });
        expect(
            validateAbilityEffectScript(built, "Test Card (test-id)").join("\n")
        ).toMatch(/declares both modes\[\] and effects/);
    });

    it("sees a resolve() the enteredTrigger factory was given alongside modes[]", () => {
        const built = enteredTrigger({
            id: "ab",
            oracleText: "When this creature enters, choose one — • A.",
            scope: "self",
            modes: typedModes,
            resolve: () => {},
        });
        expect(
            validateAbilityEffectScript(built, "Test Card (test-id)").join("\n")
        ).toMatch(/declares both modes\[\] and resolve/);
    });

    it("a modal enteredTrigger with no body stays body-less", () => {
        const built = enteredTrigger({
            id: "ab",
            oracleText: "When this creature enters, choose one — • A.",
            scope: "self",
            modes: typedModes,
        });
        expect(built.effects).toBeUndefined();
        expect(built.resolve).toBeUndefined();
        expect(
            validateAbilityEffectScript(built, "Test Card (test-id)")
        ).toEqual([]);
    });
});

// --- delayedTrigger `next-cleanup-step` timing (CR 603.7 / 514.3a, #2472) ---
// The cleanup boundary is a PHASE-boundary timing: accepted by the Op's
// vocabulary, and — like its five siblings — rejecting both `targetPlayer`
// (player-scoped only, CR 504/505) and `watch` (instance-scoped only,
// CR 603.7a).
describe("validateEffectScript — delayedTrigger next-cleanup-step (CR 514.3a)", () => {
    const body: EffectOp[] = [
        { op: "gainLife", player: "controller", amount: 1 },
    ];

    it("accepts the cleanup-step boundary timing", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "delayedTrigger",
                            timing: "next-cleanup-step",
                            oracleText:
                                "At the beginning of the next cleanup step, sacrifice it.",
                            effects: body,
                        },
                    ],
                })
            )
        ).toEqual([]);
    });

    it("rejects targetPlayer on the cleanup-step timing (CR 504/505)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "next-cleanup-step",
                        oracleText: "x",
                        targetPlayer: "controller",
                        effects: body,
                    } as never,
                ],
            })
        );
        expect(errors.some((e) => /"targetPlayer" is only valid/.test(e))).toBe(
            true
        );
    });

    it("rejects watch on the cleanup-step timing (CR 603.7a)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "next-cleanup-step",
                        oracleText: "x",
                        watch: { ref: "$source" },
                        effects: body,
                    } as never,
                ],
            })
        );
        expect(errors.some((e) => /"watch" is only valid/.test(e))).toBe(true);
    });
});

// CR 303.4 / 702.5a (issue #2471) — the enchant clause an `addSubtype` Op
// grants alongside an `"Aura"` subtype. Every assertion below runs through the
// real `validateEffectScript`, and every rejection is a shape that would
// otherwise be SILENT: a misspelt key is dropped into a restriction nothing
// can satisfy (the Aura is binned by the next CR 704.5m sweep), and a clause
// stamped on a non-Aura subtype sits inert on the instance until something
// else grants that permanent the Aura subtype.
describe("validateEffectScript — addSubtype enchantRestriction (CR 303.4, issue #2471)", () => {
    const grant = (op: Record<string, unknown>): string[] =>
        validateEffectScript(host({ effects: [op as never] }));

    it("accepts the full authored shape (types + players + host selector)", () => {
        expect(
            grant({
                op: "addSubtype",
                target: { target: 0 },
                subtype: "Aura",
                enchantRestriction: {
                    types: ["Creature"],
                    players: false,
                    host: { target: 0 },
                },
            })
        ).toEqual([]);
    });

    it("accepts the Op with no enchantRestriction at all (the shipped shape)", () => {
        expect(
            grant({
                op: "addSubtype",
                target: { target: 0 },
                subtype: "Angel",
            })
        ).toEqual([]);
    });

    it("rejects an unknown key inside the clause", () => {
        const errors = grant({
            op: "addSubtype",
            target: { target: 0 },
            subtype: "Aura",
            enchantRestriction: { type: "Creature" },
        });
        expect(
            errors.some((e) => /field "enchantRestriction" has invalid/.test(e))
        ).toBe(true);
    });

    it("rejects `hostId` — the RESOLVED shape, never the authored one", () => {
        const errors = grant({
            op: "addSubtype",
            target: { target: 0 },
            subtype: "Aura",
            enchantRestriction: { types: ["Creature"], hostId: "bear-1" },
        });
        expect(
            errors.some((e) => /field "enchantRestriction" has invalid/.test(e))
        ).toBe(true);
    });

    it("rejects an empty clause — a restriction that restricts nothing", () => {
        const errors = grant({
            op: "addSubtype",
            target: { target: 0 },
            subtype: "Aura",
            enchantRestriction: {},
        });
        expect(
            errors.some((e) => /field "enchantRestriction" has invalid/.test(e))
        ).toBe(true);
    });

    it("rejects a non-CardType in `types`", () => {
        const errors = grant({
            op: "addSubtype",
            target: { target: 0 },
            subtype: "Aura",
            enchantRestriction: { types: ["Goblin"] },
        });
        expect(
            errors.some((e) => /field "enchantRestriction" has invalid/.test(e))
        ).toBe(true);
    });

    it("rejects a non-object clause", () => {
        const errors = grant({
            op: "addSubtype",
            target: { target: 0 },
            subtype: "Aura",
            enchantRestriction: "creature",
        });
        expect(
            errors.some((e) => /field "enchantRestriction" has invalid/.test(e))
        ).toBe(true);
    });

    it("CR 303.4 — rejects a clause on any subtype other than Aura", () => {
        const errors = grant({
            op: "addSubtype",
            target: { target: 0 },
            subtype: "Angel",
            enchantRestriction: { types: ["Creature"] },
        });
        expect(
            errors.some((e) =>
                /"enchantRestriction" is only valid with subtype "Aura"/.test(e)
            )
        ).toBe(true);
    });
});

// ADR 0085 decision 3 (issue #2077) — the per-cost DSL reader is
// `{ additionalCostPaid: "<id>" }`. Kicker is about to stop being the only
// keyword whose cost is "you may pay an additional [cost] as you cast this
// spell": Offspring (CR 702.175a) uses that phrasing verbatim, with Gift
// (CR 702.174) and Casualty queued behind it. The old `{ kickerPaid }` spelling
// must FAIL rather than alias — two accepted names for one value is exactly the
// drift the Mechanics Registry guard exists to prevent, and an author writing
// `{ kickerPaid: "offspring" }` would be taught that offspring is a kicker,
// which is the CR 702.33d conflation the family work exists to prevent.
describe("validateEffectScript — per-cost payment value (ADR 0085 decision 3, issue #2077)", () => {
    const scriptWith = (amount: unknown): EffectOp[] => [
        {
            op: "dealDamage",
            amount: amount as EffectOp extends { amount: infer A } ? A : never,
            to: { target: 0 },
        } as EffectOp,
    ];

    it("accepts the new name", () => {
        expect(
            validateEffectScript(
                host({ effects: scriptWith({ additionalCostPaid: "kicked" }) })
            )
        ).toEqual([]);
    });

    it("REJECTS the old `kickerPaid` name — no alias, no compatibility shim", () => {
        expect(
            validateEffectScript(
                host({ effects: scriptWith({ kickerPaid: "kicked" }) })
            )
        ).not.toEqual([]);
    });

    it("rejects an empty id — it could never match a declared cost", () => {
        expect(
            validateEffectScript(
                host({ effects: scriptWith({ additionalCostPaid: "" }) })
            )
        ).not.toEqual([]);
    });
});

// CR 701.17 (issue #7204) — `mill.repeatWhile` names a `MillRepeatCondition`.
describe("Effect Script Op: mill repeatWhile shape (CR 701.17)", () => {
    const mill = (repeatWhile: unknown): EffectOp =>
        ({
            op: "mill",
            player: "controller",
            count: 2,
            repeatWhile,
        }) as EffectOp;

    it("accepts the sharedColor condition", () => {
        expect(
            validateEffectScript(host({ effects: [mill("sharedColor")] }))
        ).toEqual([]);
    });

    it("rejects an unknown condition", () => {
        expect(
            validateEffectScript(host({ effects: [mill("sharedType")] }))
        ).not.toEqual([]);
    });
});

// CR 122 counting / CR 404 (issue #3243) — the `sum` value member's SHAPE and,
// more importantly, its ref FAMILY: `of` is a picks position even though the
// bare key `of` means an OBJECT everywhere else in the value grammar
// (`counters` / `manaValue`), so the ordered ref pass needs its own case.
describe("Effect Script value: sum shape + ref family (CR 122 / 404)", () => {
    const millAll: EffectOp = {
        op: "mill",
        player: "controller",
        count: 2,
        bindAll: "$milled",
    };
    const drain = (of: unknown): EffectOp =>
        ({
            op: "loseLife",
            player: "opponent",
            amount: {
                sum: {
                    of,
                    read: "manaValue",
                    zone: "graveyard",
                    player: "controller",
                },
            },
        }) as EffectOp;

    it("accepts a well-formed sum over a mill bindAll", () => {
        expect(
            validateEffectScript(
                host({ effects: [millAll, drain({ ref: "$milled" })] })
            )
        ).toEqual([]);
    });

    it("accepts a sum whose `player` is an announced slot", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "mill",
                            player: { target: 0 },
                            count: 2,
                            bindAll: "$m",
                        },
                        {
                            op: "loseLife",
                            player: { target: 0 },
                            amount: {
                                sum: {
                                    of: { ref: "$m" },
                                    read: "manaValue",
                                    zone: "graveyard",
                                    player: { target: 0 },
                                },
                            },
                        },
                    ],
                })
            )
        ).toEqual([]);
    });

    it("rejects a sum naming an UNDEFINED binding", () => {
        expect(
            validateEffectScript(host({ effects: [drain({ ref: "$nope" })] }))
        ).not.toEqual([]);
    });

    it("rejects a sum reading a SNAPSHOT binding (family mismatch)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    { op: "exile", target: { target: 0 }, bind: "$gone" },
                    drain({ ref: "$gone" }),
                ],
            })
        );
        expect(
            errors.some((e) =>
                /names a snapshot binding in a picks position/.test(e)
            )
        ).toBe(true);
    });

    it("rejects a sum whose `of` carries a property path — it is a BARE picks ref", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [millAll, drain({ ref: "$milled.manaValue" })],
                })
            )
        ).not.toEqual([]);
    });

    it("rejects an unknown characteristic and an unknown zone", () => {
        const bad = (spec: Record<string, unknown>): EffectOp =>
            ({
                op: "loseLife",
                player: "opponent",
                amount: { sum: spec },
            }) as EffectOp;
        for (const spec of [
            {
                of: { ref: "$milled" },
                read: "power",
                zone: "graveyard",
                player: "controller",
            },
            {
                of: { ref: "$milled" },
                read: "manaValue",
                zone: "exile",
                player: "controller",
            },
            { of: { ref: "$milled" }, read: "manaValue", player: "controller" },
            { of: { ref: "$milled" }, read: "manaValue", zone: "graveyard" },
        ]) {
            expect(
                validateEffectScript(host({ effects: [millAll, bad(spec)] })),
                JSON.stringify(spec)
            ).not.toEqual([]);
        }
    });
});

// ---------------------------------------------------------------------------
// `$<binding>.name` — the SNAPSHOT half of the `EffectCardFilter.name` ref
// grammar (issue #2711). Sibling of the reserved `$target<N>.name` above: the
// CR 608.2h last-known name of an object an earlier Op bound, which is what
// lets "all cards with the same name as THAT card" name a card the script has
// already moved out of the zone it was selected from (Haunting Echoes). The
// family check is the load-bearing half — only a snapshot carries a name slot,
// so a picks / player / boolean binding read through `.name` would resolve to
// nothing at runtime and silently match no card at all.
// ---------------------------------------------------------------------------

/** A graveyard-set forEach whose body sweeps a zone by its member's own name —
 *  a same-name sweep, parametrized on the `name` ref under test. */
const sweepByBoundName = (ref: string): EffectOp[] => [
    {
        op: "forEach",
        select: { set: "graveyard", controller: { target: 0 } },
        effects: [
            {
                op: "moveZone",
                player: { target: 0 },
                fromZones: ["hand"],
                filter: { name: { ref } },
                to: "exile",
            },
        ],
    },
];

describe("validateEffectScript — $<binding>.name snapshot name ref (issue #2711)", () => {
    it("accepts $each.name inside a graveyard-set forEach body", () => {
        expect(
            validateEffectScript(
                host({ effects: sweepByBoundName("$each.name") })
            )
        ).toEqual([]);
    });

    it("accepts .name on an ordinary snapshot bind (a destroy/exile bind)", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "exile",
                            target: { target: 0 },
                            bind: "$gone",
                        },
                        {
                            op: "moveZone",
                            player: { target: 1 },
                            fromZones: ["hand"],
                            filter: { name: { ref: "$gone.name" } },
                            to: "exile",
                        },
                    ],
                })
            )
        ).toEqual([]);
    });

    it("rejects .name on an undeclared binding", () => {
        const errors = validateEffectScript(
            host({ effects: sweepByBoundName("$nobody.name") })
        );
        expect(errors).not.toEqual([]);
        expect(errors.join("\n")).toMatch(/\$nobody/);
    });

    it("rejects .name on a PICKS binding — picks store ids, not a name slot", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "choice",
                        kind: "search-library",
                        player: "controller",
                        zone: "library",
                        count: 1,
                        prompt: "pick",
                        bind: "$picked",
                    },
                    {
                        op: "moveZone",
                        player: { target: 0 },
                        fromZones: ["hand"],
                        filter: { name: { ref: "$picked.name" } },
                        to: "exile",
                    },
                ],
            })
        );
        expect(errors).not.toEqual([]);
        expect(errors.join("\n")).toMatch(/picks binding in a name position/);
    });

    it("rejects any other property path in a name position", () => {
        const errors = validateEffectScript(
            host({ effects: sweepByBoundName("$each.power") })
        );
        expect(errors).not.toEqual([]);
        expect(errors.join("\n")).toMatch(/unknown property path/);
    });
});

describe("issue #2713 — the three Op parameters' validator rules", () => {
    it("rejects a `discard` carrying BOTH `cards` and `filter` (the chosen set and the rule-chosen set)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "discard",
                        player: "opponent",
                        cards: { ref: "$picked" },
                        filter: { type: "Creature" },
                    } as never,
                ],
            })
        );
        expect(errors.join("\n")).toMatch(/mutually exclusive/i);
    });

    it("accepts each `discard` shape on its own", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "discard",
                            player: "opponent",
                            filter: { type: "Creature" },
                        },
                    ],
                })
            )
        ).toEqual([]);
        expect(
            validateEffectScript(
                host({
                    effects: [{ op: "discard", player: "opponent" }],
                })
            )
        ).toEqual([]);
    });

    it('rejects `to: "library-top"` on a carrier that is neither `cards` nor `target`', () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        player: "controller",
                        from: "graveyard",
                        to: "library-top",
                    } as never,
                ],
            })
        );
        expect(errors.join("\n")).toMatch(
            /only valid with "cards" or "target"/
        );
    });

    it('accepts `to: "library-top"` on an announced-target carrier (Volrath\'s Stronghold)', () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "moveZone",
                            target: { target: 0 },
                            to: "library-top",
                        },
                    ],
                })
            )
        ).toEqual([]);
    });
});

// `choice.allControllers` — "untap up to two lands" picks from EVERY player's
// battlefield (CR 109.2: an unqualified "land" is any land permanent).
describe("validateEffectScript — choice allControllers", () => {
    const untapAnyLands = (over: Record<string, unknown> = {}): EffectOp[] => [
        {
            op: "choice",
            kind: "choose-permanents",
            player: "controller",
            zone: "battlefield",
            allControllers: true,
            filter: { type: "Land" },
            count: { min: 0, max: 2 },
            prompt: "Untap up to two lands",
            bind: "$lands",
            ...over,
        } as EffectOp,
        {
            op: "forEach",
            select: { set: "bound", ref: "$lands" },
            effects: [
                { op: "tapUntap", action: "untap", target: { ref: "$each" } },
            ],
        } as EffectOp,
    ];

    it("accepts it on a battlefield pick", () => {
        expect(
            validateEffectScript(host({ effects: untapAnyLands() }))
        ).toEqual([]);
    });

    it("rejects it off the battlefield", () => {
        const errors = validateEffectScript(
            host({
                effects: untapAnyLands({
                    kind: "choose-hand-card",
                    zone: "hand",
                    filter: undefined,
                }),
            })
        );
        expect(errors.join("\n")).toContain(
            '"allControllers" is valid only with zone: "battlefield"'
        );
    });

    it("rejects it next to zoneOwnerId, which already names whose permanents are in play", () => {
        const errors = validateEffectScript(
            host({ effects: untapAnyLands({ zoneOwnerId: "opponent" }) })
        );
        expect(errors.join("\n")).toContain(
            'never together with "zoneOwnerId" or "candidates"'
        );
    });

    it("rejects it on a sacrifice pick, which may never reach a permanent its chooser does not control (CR 701.21a)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    untapAnyLands({ kind: "sacrifice-permanents" })[0],
                    {
                        op: "sacrifice",
                        permanents: { ref: "$lands" },
                    } as EffectOp,
                ],
            })
        );
        expect(errors.join("\n")).toContain(
            'valid only with kind: "choose-permanents"'
        );
    });

    it("rejects `false`, a second spelling of the default", () => {
        const errors = validateEffectScript(
            host({ effects: untapAnyLands({ allControllers: false }) })
        );
        expect(errors.length).toBeGreaterThan(0);
    });
});

describe("validateEffectScript — chooseNumber bounds (CR 107.1c, issue #1421)", () => {
    it("accepts the open-ended nomination and a non-negative literal range", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "chooseNumber",
                            player: "controller",
                            prompt: "Choose a number",
                            bind: "$n",
                        },
                        {
                            op: "chooseNumber",
                            player: "controller",
                            prompt: "Choose another",
                            min: 0,
                            max: 3,
                            bind: "$m",
                        },
                    ],
                })
            )
        ).toEqual([]);
    });

    it("rejects an inverted LITERAL range — the nominal range would be empty", () => {
        // A computed bound is whatever the board says and `numberChoiceRange`
        // clamps it; a literal inversion is an authoring slip with a silent
        // runtime shape (one answer offered, card looks like it worked).
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "chooseNumber",
                        player: "controller",
                        prompt: "Choose a number",
                        min: 4,
                        max: 2,
                        bind: "$n",
                    },
                ],
            })
        );
        expect(errors).toHaveLength(1);
        expect(errors[0]).toMatch(/"min" \(4\) is greater than "max" \(2\)/);
    });

    it("rejects a negative literal bound — CR 107.1b bars choosing a negative number", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "chooseNumber",
                        player: "controller",
                        prompt: "Choose a number",
                        min: -1,
                        bind: "$n",
                    } as unknown as EffectOp,
                ],
            })
        );
        expect(errors).toHaveLength(1);
        expect(errors[0]).toMatch(/min/);
    });

    it("reads the bound binding as a NUMBER family — a boolean bind in a bare numeric position is refused", () => {
        // The binding-family check is what stops a `mayPay` bind being read as
        // an amount; `chooseNumber` joins `payVariableMana` on the number side
        // of it.
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "mayPay",
                        player: "controller",
                        prompt: "Pay {1}?",
                        cost: { mana: { generic: 1 } },
                        bind: "$b",
                    },
                    {
                        op: "chooseNumber",
                        player: "controller",
                        prompt: "Choose a number",
                        max: { ref: "$b" },
                        bind: "$n",
                    },
                ],
            })
        );
        expect(errors).toHaveLength(1);
        expect(errors[0]).toMatch(
            /only a chooseNumber \/ payVariableMana Op's bind, a whole-zone moveZone's bindCount or a coinFlipSeries count is a number binding/
        );
    });
});

// --- graveyard-card $event family (CR 400.7e, issue #4127) ------------------
//
// `CREATURE_DIED.card` names the card the dying creature became in its owner's
// graveyard. Only `moveZone` can act on a card there, so the family is legal in
// `moveZone.target` and NOWHERE else: in any other object position the
// interpreter resolves it to nothing and the Op silently skips.
describe("validateEffectScript — moveZone bindCount (whole-zone number binding, issue #4302)", () => {
    const redraw: EffectOp[] = [
        {
            op: "moveZone",
            player: "controller",
            from: "hand",
            to: "library",
            bindCount: "$n",
        },
        { op: "libraryLook", action: "shuffle", player: "controller" },
        { op: "draw", player: "controller", count: { ref: "$n" } },
    ];

    it("accepts the whole-zone move that binds its count and a draw that reads it", () => {
        expect(validateEffectScript(host({ effects: redraw }))).toEqual([]);
    });

    it("rejects a draw that reads the count BEFORE the move that binds it", () => {
        const errors = validateEffectScript(
            host({ effects: [redraw[2]!, redraw[0]!] })
        );
        expect(errors.join("\n")).toMatch(/references undefined binding "\$n"/);
    });

    it("rejects `bindCount` on the shapes that move a chosen or filtered subset", () => {
        const filtered = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        player: "controller",
                        fromZones: ["hand"],
                        filter: { type: "Creature" },
                        to: "exile",
                        bindCount: "$n",
                    },
                ],
            })
        );
        expect(filtered.join("\n")).toMatch(
            /"bindCount" is only valid for the whole-zone bulk mode/
        );
        const targeted = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        target: { target: 0 },
                        to: "hand",
                        bindCount: "$n",
                    },
                ],
            })
        );
        expect(targeted.join("\n")).toMatch(
            /"bindCount" is only valid for the whole-zone bulk mode/
        );
    });

    it("accepts `bindCount` on the `cards` shape to a plain zone, refuses it onto the battlefield (CR 608.2c)", () => {
        const picked = (to: string) =>
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "choice",
                            kind: "choose-exile-card",
                            player: "controller",
                            zone: "exile",
                            count: 1,
                            prompt: "Choose.",
                            bind: "$c",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$c" },
                            player: "controller",
                            from: "exile",
                            to,
                            bindCount: "$n",
                        },
                        {
                            op: "draw",
                            player: "controller",
                            count: { ref: "$n" },
                        },
                    ],
                } as never)
            );
        expect(picked("graveyard")).toEqual([]);
        expect(picked("battlefield").join("\n")).toMatch(
            /"bindCount" is only valid for the whole-zone bulk mode/
        );
    });

    it("declares a NUMBER binding: an object position that names it is rejected", () => {
        const errors = validateEffectScript(
            host({
                effects: [redraw[0]!, { op: "destroy", target: { ref: "$n" } }],
            })
        );
        expect(errors.join("\n")).toMatch(
            /ref "\$n" names a number binding in an object position/
        );
    });

    it("rejects a `bindCount` that re-declares an existing binding", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        player: "controller",
                        from: "hand",
                        to: "library",
                        bindCount: "$n",
                    },
                    {
                        op: "moveZone",
                        player: "controller",
                        from: "graveyard",
                        to: "library",
                        bindCount: "$n",
                    },
                ],
            })
        );
        expect(errors.join("\n")).toMatch(/re-declares an existing binding/);
    });

    it("still rejects `bind` on the whole-zone shape — one snapshot family, one number family", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        player: "controller",
                        from: "hand",
                        to: "library",
                        bind: "$x",
                    },
                ],
            })
        );
        expect(errors.join("\n")).toMatch(
            /"bind" is not valid for the whole-zone bulk mode/
        );
    });
});

describe("validateEffectScript — graveyard-card $event family (CR 400.7e, issue #4127)", () => {
    const abilityHost = (effects: EffectOp[]) => ({ id: "trig", effects });

    it("accepts $event.card as moveZone's target at a CREATURE_DIED site", () => {
        const errors = validateAbilityEffectScript(
            abilityHost([
                { op: "moveZone", target: { ref: "$event.card" }, to: "hand" },
            ]),
            "Test (id)",
            "CREATURE_DIED"
        );
        expect(errors).toEqual([]);
    });

    it("rejects $event.card in any other object position", () => {
        const errors = validateAbilityEffectScript(
            abilityHost([{ op: "destroy", target: { ref: "$event.card" } }]),
            "Test (id)",
            "CREATURE_DIED"
        );
        expect(errors.some((e) => /graveyard-card field/.test(e))).toBe(true);
    });

    it("accepts $event.card as a delayedTrigger CAPTURE source read by a from-graveyard moveZone (CR 400.7e)", () => {
        const errors = validateAbilityEffectScript(
            abilityHost([
                {
                    op: "delayedTrigger",
                    timing: "next-end-step",
                    oracleText: "…",
                    capture: { $c: { ref: "$event.card" } },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$c" },
                            from: "graveyard",
                            to: "battlefield",
                        },
                    ],
                },
            ]),
            "Test (id)",
            "CREATURE_DIED"
        );
        expect(errors).toEqual([]);
    });

    it.each([
        [
            "moveZone with no from/to battlefield",
            { op: "moveZone", target: { ref: "$c" }, to: "hand" },
        ],
        ["destroy", { op: "destroy", target: { ref: "$c" } }],
    ])(
        "rejects a delayedTrigger body that reads the captured graveyard card through %s (CR 400.7e)",
        (_label, bodyOp) => {
            const errors = validateAbilityEffectScript(
                abilityHost([
                    {
                        op: "delayedTrigger",
                        timing: "next-end-step",
                        oracleText: "…",
                        capture: { $c: { ref: "$event.card" } },
                        effects: [bodyOp],
                    },
                ] as EffectOp[]),
                "Test (id)",
                "CREATURE_DIED"
            );
            expect(errors.some((e) => /captured graveyard card/.test(e))).toBe(
                true
            );
        }
    );
});

// --- count narrowed by a picks binding (issue #3807) -----------------------
//
// `picks` is the one count field that reads ANOTHER Op's output, so its whole
// contract is what the validator refuses: a zone where the picked cards never
// land, an all-players scope with no single graveyard to look ids up in, a
// `countTypes` composition no card asks for, and a binding no earlier Op
// declares. Untested, each of those is a claim rather than a guarantee.
describe("count narrowed by a picks binding (CR 608.2h / 701.9a, issue #3807)", () => {
    const verdict = (countSpec: Record<string, unknown>): EffectOp[] => [
        {
            op: "choice",
            kind: "discard-hand",
            player: { target: 0 },
            zone: "hand",
            count: 2,
            prompt: "Discard two cards.",
            bind: "$discarded",
        },
        { op: "discard", player: { target: 0 }, cards: { ref: "$discarded" } },
        {
            op: "gainLife",
            player: "controller",
            amount: { count: countSpec },
        } as unknown as EffectOp,
    ];

    const PICKS_GRAVEYARD_COUNT = {
        zone: "graveyard",
        controller: { target: 0 },
        filter: { type: "Land" },
        picks: { ref: "$discarded" },
        times: 3,
    };

    it("accepts a graveyard count narrowed to an earlier choice's picks", () => {
        expect(
            validateEffectScript(
                host({ effects: verdict(PICKS_GRAVEYARD_COUNT) })
            )
        ).toEqual([]);
    });

    // Each case is paired with the SAME spec minus `picks`, which must
    // validate clean: without the control the rejection could come from any
    // other schema rule (a `filter` on a hidden zone, an `undefined`-valued
    // key) and the test would pass with the new rule deleted.
    it("rejects a picks narrowing on any zone but the graveyard", () => {
        const cases: Record<string, unknown>[] = [
            // A filter is legal on the battlefield, so only `picks` can red it.
            {
                zone: "battlefield",
                controller: { target: 0 },
                filter: { type: "Land" },
            },
            // Hidden zones take no filter at all, so the control omits it too.
            { zone: "library", controller: { target: 0 } },
            { zone: "hand", controller: { target: 0 } },
        ];
        for (const base of cases) {
            expect(
                validateEffectScript(host({ effects: verdict(base) }))
            ).toEqual([]);
            expect(
                validateEffectScript(
                    host({
                        effects: verdict({
                            ...base,
                            picks: { ref: "$discarded" },
                        }),
                    })
                ).length
            ).toBeGreaterThan(0);
        }
    });

    it("rejects a picks narrowing under an all-players scope or with countTypes", () => {
        // The all-players scopes exclude `controller`, so drop it.
        const scoped = {
            zone: PICKS_GRAVEYARD_COUNT.zone,
            filter: PICKS_GRAVEYARD_COUNT.filter,
            picks: PICKS_GRAVEYARD_COUNT.picks,
            times: PICKS_GRAVEYARD_COUNT.times,
        };
        expect(
            validateEffectScript(
                host({
                    effects: verdict({ ...scoped, acrossAllPlayers: true }),
                })
            ).length
        ).toBeGreaterThan(0);
        expect(
            validateEffectScript(
                host({
                    effects: verdict({
                        ...scoped,
                        smallestAcrossPlayers: true,
                    }),
                })
            ).length
        ).toBeGreaterThan(0);
        expect(
            validateEffectScript(
                host({
                    effects: verdict({
                        ...PICKS_GRAVEYARD_COUNT,
                        countTypes: true,
                    }),
                })
            ).length
        ).toBeGreaterThan(0);
    });

    it("rejects a picks ref naming no earlier binding, and one of the wrong family", () => {
        expect(
            validateEffectScript(
                host({
                    effects: verdict({
                        ...PICKS_GRAVEYARD_COUNT,
                        picks: { ref: "$never" },
                    }),
                })
            ).length
        ).toBeGreaterThan(0);
        // `bindCount` declares a NUMBER, not a picks set (issue #4302).
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "moveZone",
                            player: "controller",
                            from: "hand",
                            to: "library",
                            bindCount: "$handSize",
                        },
                        {
                            op: "gainLife",
                            player: "controller",
                            amount: {
                                count: {
                                    ...PICKS_GRAVEYARD_COUNT,
                                    controller: "controller",
                                    picks: { ref: "$handSize" },
                                },
                            },
                        },
                    ] as unknown as EffectOp[],
                })
            ).length
        ).toBeGreaterThan(0);
    });
});

describe("validateEffectScript — pairwise-distinct search (CR 701.23a, issue #6475)", () => {
    const search = (overrides: Record<string, unknown> = {}): EffectOp =>
        ({
            op: "choice",
            kind: "search-library",
            player: "controller",
            zone: "library",
            distinctBy: "name",
            count: { min: 0, max: 4 },
            prompt: "Search.",
            bind: "$found",
            ...overrides,
        }) as unknown as EffectOp;
    const refused = (op: EffectOp) =>
        validateEffectScript(host({ effects: [op] })).some((e) =>
            /"distinctBy"/.test(e)
        );

    it("accepts a name or power distinct library search", () => {
        expect(validateEffectScript(host({ effects: [search()] }))).toEqual([]);
        expect(
            validateEffectScript(
                host({ effects: [search({ distinctBy: "power" })] })
            )
        ).toEqual([]);
    });

    it("refuses an unknown key, another zone or kind, and a pairing with categories", () => {
        expect(refused(search({ distinctBy: "color" }))).toBe(true);
        expect(
            refused(
                search({ zone: "graveyard", kind: "choose-graveyard-card" })
            )
        ).toBe(true);
        expect(refused(search({ kind: "choose-library-card" }))).toBe(true);
        expect(
            refused(
                search({
                    categories: [
                        { label: "Land", filter: { type: "Land" as CardType } },
                    ],
                })
            )
        ).toBe(true);
    });
});

// The three gates issue #3808 added, each a FAIL-CLOSED refusal. They are the
// only thing standing between an author and a categorised pick validated under
// the WRONG legality rule — `chooseCategorized`'s COVER rule would let one card
// answer two descriptions, which for a pick whose cards LEAVE the library means
// putting the same card onto the battlefield twice. Nothing else in the suite
// reaches them; a future edit that widened the zone check would be silent.
describe("validateEffectScript — categorised library selection (CR 701.23a / 701.20a, issue #3808)", () => {
    const CATEGORIES = [
        {
            label: "Plains",
            filter: { type: "Land" as CardType, subtype: "Plains" },
        },
        {
            label: "Forest",
            filter: { type: "Land" as CardType, subtype: "Forest" },
        },
    ];

    const search = (overrides: Record<string, unknown> = {}): EffectOp =>
        ({
            op: "choice",
            kind: "search-library",
            player: "controller",
            zone: "library",
            categories: CATEGORIES,
            count: { min: 0, max: 2 },
            prompt: "Search.",
            bind: "$found",
            ...overrides,
        }) as unknown as EffectOp;

    it("accepts the two library kinds and nothing else", () => {
        expect(validateEffectScript(host({ effects: [search()] }))).toEqual([]);
        // `choose-library-card` needs its revealed candidate set, so it is
        // exercised through the whole Guided Passage shape below.
        for (const bad of [
            search({ zone: "hand", kind: "discard-hand" }),
            search({ zone: "graveyard", kind: "choose-graveyard-card" }),
            search({ zone: "battlefield", kind: "choose-permanents" }),
            search({ kind: "draw-look-keep" }),
        ]) {
            const errors = validateEffectScript(host({ effects: [bad] }));
            expect(
                errors.some((e) => /"categories" is valid only/.test(e)),
                JSON.stringify(bad)
            ).toBe(true);
        }
    });

    it("refuses to pair categories with a battlefield-pool construct", () => {
        const errors = validateEffectScript(
            host({ effects: [search({ allControllers: true })] })
        );
        expect(
            errors.some((e) =>
                /never pairs with "superlative" or "allControllers"/.test(e)
            )
        ).toBe(true);
    });

    it("accepts the whole Guided Passage shape — reveal binds, the pick names it", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "reveal",
                            player: "controller",
                            zone: "library",
                            bind: "$revealed",
                        },
                        {
                            op: "choice",
                            kind: "choose-library-card",
                            player: "opponent",
                            zoneOwnerId: "controller",
                            zone: "library",
                            candidates: [{ ref: "$revealed" }],
                            categories: CATEGORIES,
                            count: 2,
                            prompt: "Choose.",
                            bind: "$chosen",
                        },
                    ] as unknown as EffectOp[],
                })
            )
        ).toEqual([]);
    });

    it("refuses a `choose-library-card` whose candidates were never revealed", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "choice",
                        kind: "search-library",
                        player: "controller",
                        zone: "library",
                        count: 1,
                        prompt: "Search.",
                        bind: "$found",
                    },
                    {
                        op: "choice",
                        kind: "choose-library-card",
                        player: "opponent",
                        zoneOwnerId: "controller",
                        zone: "library",
                        candidates: [{ ref: "$found" }],
                        categories: CATEGORIES,
                        count: 1,
                        prompt: "Choose.",
                        bind: "$chosen",
                    },
                ] as unknown as EffectOp[],
            })
        );
        expect(errors.some((e) => /was never revealed/.test(e))).toBe(true);
    });

    it("refuses a whole-library reveal of a DIFFERENT player's zones", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "reveal",
                        player: "opponent",
                        zone: "library",
                        bind: "$revealed",
                    },
                    {
                        op: "choice",
                        kind: "choose-library-card",
                        player: "opponent",
                        zoneOwnerId: "controller",
                        zone: "library",
                        candidates: [{ ref: "$revealed" }],
                        categories: CATEGORIES,
                        count: 1,
                        prompt: "Choose.",
                        bind: "$chosen",
                    },
                ] as unknown as EffectOp[],
            })
        );
        expect(
            errors.some((e) => /revealed to a DIFFERENT player's zones/.test(e))
        ).toBe(true);
    });

    it("refuses `bind` on a reveal that is not the whole-library shape", () => {
        for (const bad of [
            { op: "reveal", player: "controller", zone: "hand", bind: "$r" },
            {
                op: "reveal",
                player: "controller",
                cards: { ref: "$picked" },
                bind: "$r",
            },
        ]) {
            const errors = validateEffectScript(
                host({ effects: [bad] as unknown as EffectOp[] })
            );
            expect(
                errors.some((e) => /"bind" is valid only with zone/.test(e)),
                JSON.stringify(bad)
            ).toBe(true);
        }
    });
});

describe("reveal random hand card (CR 701.20a, issue #4550)", () => {
    const run = (entry: unknown) =>
        validateEffectScript(
            host({ effects: [entry] as unknown as EffectOp[] })
        );
    it("accepts zone hand + random + bind", () => {
        expect(
            run({
                op: "reveal",
                player: "controller",
                zone: "hand",
                random: true,
                bind: "$r",
            })
        ).toEqual([]);
    });
    it("a random reveal does not make the hand public to a filtered count", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "reveal",
                        player: "controller",
                        zone: "hand",
                        random: true,
                        bind: "$r",
                    },
                    {
                        op: "dealDamage",
                        amount: {
                            count: {
                                zone: "hand",
                                controller: "controller",
                                filter: { color: "B" },
                            },
                        },
                        to: { player: "opponent" },
                    },
                ] as unknown as EffectOp[],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
    });
    it("refuses `random` without a bind, or on the library shape", () => {
        for (const bad of [
            { op: "reveal", player: "controller", zone: "hand", random: true },
            {
                op: "reveal",
                player: "controller",
                zone: "library",
                random: true,
                bind: "$r",
            },
        ]) {
            expect(
                run(bad).some((e) => /"random" is valid only with/.test(e)),
                JSON.stringify(bad)
            ).toBe(true);
        }
    });
});

describe("chosen type / colour as an effect parameter (CR 205.3m / 607.2d / 509.3d, issue #3809)", () => {
    const run = (effects: unknown[]) =>
        validateEffectScript(host({ effects: effects as EffectOp[] }));
    const choose = (extra: Record<string, unknown> = {}) => ({
        op: "chooseCreatureType",
        player: "controller",
        prompt: "Choose a creature type.",
        bind: "$type",
        ...extra,
    });
    const reveal = (subtype: unknown) => ({
        op: "lookDistribute",
        player: "controller",
        look: 4,
        take: 4,
        keepTo: "hand",
        filter: { type: "Creature", subtype },
        optional: false,
        reveal: "window",
        prompt: "p",
    });
    const blocked = (extra: Record<string, unknown>) => ({
        op: "delayedTrigger",
        timing: "becomes-blocked-by",
        oracleText: "o",
        // A spell-site script has no `$source`; an announced target watches
        // the same way (the ability-site `$source` form ships on Zombie Boa and
        // is swept by the catalogue test).
        watch: { target: 0 },
        effects: [{ op: "destroy", target: { ref: "$event.blockerId" } }],
        ...extra,
    });

    it("CR 205.3m — `exclude` accepts creature types and refuses anything else", () => {
        expect(run([choose({ exclude: ["Wall"] })])).toEqual([]);
        expect(run([choose({ exclude: ["Swamp"] })]).length).toBeGreaterThan(0);
        expect(run([choose({ exclude: [] })]).length).toBeGreaterThan(0);
    });

    it("CR 607.2d — `$source.chosenSubtype` is legal in a subtype position with no bind", () => {
        expect(run([reveal({ ref: "$source.chosenSubtype" })])).toEqual([]);
        expect(
            run([
                {
                    op: "setSubtype",
                    target: { target: 0 },
                    subtypes: { ref: "$source.chosenSubtype" },
                    family: "creature",
                    duration: { phase: "end-of-turn" },
                },
            ])
        ).toEqual([]);
    });

    it("REJECTS `$source.chosenSubtype` outside a subtype position, and an unknown `$source.` property", () => {
        expect(
            run([
                {
                    op: "moveZone",
                    cards: { ref: "$source.chosenSubtype" },
                    from: "graveyard",
                    to: "hand",
                },
            ]).length
        ).toBeGreaterThan(0);
        expect(
            run([reveal({ ref: "$source.chosenName" })]).length
        ).toBeGreaterThan(0);
    });

    it("`setSubtype.subtypes` reads a chooseCreatureType binding, and refuses an undeclared one", () => {
        const set = {
            op: "setSubtype",
            target: { target: 0 },
            subtypes: { ref: "$type" },
            family: "creature",
            duration: { phase: "end-of-turn" },
        };
        expect(run([choose({ exclude: ["Wall"] }), set])).toEqual([]);
        expect(run([set]).length).toBeGreaterThan(0);
    });

    it('CR 205.1a — a { ref } list must declare family "creature", and the family needs a duration', () => {
        const noFamily = {
            op: "setSubtype",
            target: { target: 0 },
            subtypes: { ref: "$type" },
            duration: { phase: "end-of-turn" },
        };
        expect(run([choose(), noFamily]).length).toBeGreaterThan(0);
        expect(
            run([
                {
                    op: "setSubtype",
                    target: { target: 0 },
                    subtypes: ["Elf"],
                    family: "creature",
                },
            ]).length
        ).toBeGreaterThan(0);
    });

    it("CR 611.2b — `whileSourceRemains` is a duration of its own: accepted alone or with a family, refused beside `duration` (issue #10503)", () => {
        const island = {
            op: "setSubtype",
            target: { target: 0 },
            subtypes: ["Island"],
            whileSourceRemains: true,
        };
        expect(run([island])).toEqual([]);
        expect(run([{ ...island, family: "land" }])).toEqual([]);
        expect(
            run([{ ...island, duration: { phase: "end-of-turn" } }])
        ).toEqual([
            expect.stringContaining(
                'fields "duration" and "whileSourceRemains" are exclusive'
            ),
        ]);
        expect(
            run([{ ...island, whileSourceRemains: false }]).length
        ).toBeGreaterThan(0);
    });

    it('CR 205.3i — `chooseLandType` binds a land type that `setSubtype` reads under family "land"; `basic` has only a `true` form', () => {
        const chooseLand = (extra: Record<string, unknown> = {}) => ({
            op: "chooseLandType",
            player: "controller",
            prompt: "Choose a land type",
            bind: "$type",
            ...extra,
        });
        const set = {
            op: "setSubtype",
            target: { target: 0 },
            subtypes: { ref: "$type" },
            family: "land",
            duration: { phase: "end-of-turn" },
        };
        expect(run([chooseLand(), set])).toEqual([]);
        expect(run([chooseLand({ basic: true }), set])).toEqual([]);
        expect(run([chooseLand({ basic: false }), set]).length).toBeGreaterThan(
            0
        );
        const unbound = { ...chooseLand() } as Record<string, unknown>;
        delete unbound.bind;
        expect(run([unbound]).length).toBeGreaterThan(0);
        expect(
            run([chooseLand(), { ...set, family: "artifact" }]).length
        ).toBeGreaterThan(0);
        // A literal list under a declared family must be of that family
        // (CR 205.3e): filtered to nothing, it would erase the land's types.
        expect(run([{ ...set, subtypes: ["Island"] }])).toEqual([]);
        expect(run([{ ...set, subtypes: ["Goblin"] }]).length).toBeGreaterThan(
            0
        );
        expect(
            run([{ ...set, subtypes: ["Forest"], family: "creature" }]).length
        ).toBeGreaterThan(0);
    });

    it("CR 509.3d — `becomes-blocked-by` requires `watch`, reads `$event`, and alone accepts `blockerColors`", () => {
        expect(run([blocked({ blockerColors: ["G"] })])).toEqual([]);
        expect(run([blocked({})])).toEqual([]);
        const noWatch: Record<string, unknown> = blocked({});
        delete noWatch.watch;
        expect(run([noWatch]).length).toBeGreaterThan(0);
        expect(run([blocked({ blockerColors: ["C"] })]).length).toBeGreaterThan(
            0
        );
        expect(
            run([
                {
                    op: "delayedTrigger",
                    timing: "this-turn-creature-blocks",
                    oracleText: "o",
                    blockerColors: ["G"],
                    effects: [
                        {
                            op: "destroy",
                            target: { ref: "$event.blockerId" },
                        },
                    ],
                },
            ]).length
        ).toBeGreaterThan(0);
    });
});

describe("validateEffectScript — instance attack-the-monarch watch (CR 508.3a / 603.7b, issue #7202)", () => {
    const run = (effects: unknown[]) =>
        validateEffectScript(host({ effects: effects as EffectOp[] }));
    const monarchWatch = (extra: Record<string, unknown> = {}) => ({
        op: "delayedTrigger",
        timing: "this-turn-watched-creature-attacks-monarch",
        oracleText: "o",
        watch: { target: 0 },
        capture: { $c: { target: 0 } },
        effects: [
            {
                op: "grantAbility",
                ability: "trample",
                target: { ref: "$c" },
                duration: { phase: "end-of-turn" },
            },
        ],
        ...extra,
    });

    it("accepts a captured creature; requires `watch`; rejects `targetPlayer`", () => {
        expect(run([monarchWatch()])).toEqual([]);
        const noWatch: Record<string, unknown> = monarchWatch();
        delete noWatch.watch;
        expect(run([noWatch]).length).toBeGreaterThan(0);
        expect(
            run([monarchWatch({ targetPlayer: { target: 0 } })]).length
        ).toBeGreaterThan(0);
    });
});

describe("validateEffectScript — instance combat-damage watch (CR 603.7b / 510.2, issue #2142)", () => {
    const run = (effects: unknown[]) =>
        validateEffectScript(host({ effects: effects as EffectOp[] }));
    const damageWatch = (extra: Record<string, unknown> = {}) => ({
        op: "delayedTrigger",
        timing: "this-turn-watched-creature-deals-combat-damage",
        oracleText: "o",
        watch: { target: 0 },
        effects: [
            {
                op: "gainLife",
                player: "controller",
                amount: { ref: "$event.amount" },
            },
        ],
        ...extra,
    });

    it("requires `watch`, reads the live `$event.amount`, rejects `targetPlayer` / `blockerColors`", () => {
        expect(run([damageWatch()])).toEqual([]);
        const noWatch: Record<string, unknown> = damageWatch();
        delete noWatch.watch;
        expect(run([noWatch]).length).toBeGreaterThan(0);
        expect(
            run([damageWatch({ targetPlayer: { target: 0 } })]).length
        ).toBeGreaterThan(0);
        expect(
            run([damageWatch({ blockerColors: ["G"] })]).length
        ).toBeGreaterThan(0);
    });

    it("`$event` stays illegal in a one-shot instance watch body (only the repeating timings read it)", () => {
        expect(
            run([damageWatch({ timing: "attacks-unblocked" })]).length
        ).toBeGreaterThan(0);
    });
});

describe("validateEffectScript — face-down whole-zone exile + bound list capture + player-next-turn-end-step (CR 406.3 / 603.7, issue #3812)", () => {
    const suppressShape = (
        overrides: {
            exile?: Partial<Extract<EffectOp, { op: "moveZone" }>>;
            capture?: Record<string, unknown>;
            targetPlayer?: unknown;
        } = {}
    ): EffectOp[] =>
        [
            {
                op: "moveZone",
                player: { target: 0 },
                from: "hand",
                to: "exile",
                faceDown: true,
                bindAll: "$exiled",
                ...overrides.exile,
            },
            {
                op: "delayedTrigger",
                timing: "player-next-turn-end-step",
                oracleText: "Return those cards.",
                ...("targetPlayer" in overrides
                    ? overrides.targetPlayer === undefined
                        ? {}
                        : { targetPlayer: overrides.targetPlayer }
                    : { targetPlayer: { target: 0 } }),
                capture: overrides.capture ?? {
                    $player: { target: 0 },
                    $exiled: { select: { set: "bound", ref: "$exiled" } },
                },
                effects: [
                    {
                        op: "moveZone",
                        cards: { ref: "$exiled" },
                        player: { ref: "$player" },
                        from: "exile",
                        to: "hand",
                    },
                ],
            },
        ] as EffectOp[];

    it("accepts the exile → freeze → return script", () => {
        expect(
            validateEffectScript(host({ effects: suppressShape() }))
        ).toEqual([]);
    });

    it("rejects faceDown on anything but an exile from a hidden or graveyard zone", () => {
        const toHand = validateEffectScript(
            host({ effects: suppressShape({ exile: { to: "hand" } }) })
        );
        expect(toHand.join("\n")).toMatch(
            /"faceDown" requires from: "hand" and to: "exile"/
        );
        const fromExile = validateEffectScript(
            host({ effects: suppressShape({ exile: { from: "exile" } }) })
        );
        expect(fromExile.join("\n")).toMatch(
            /"faceDown" requires from: "hand" and to: "exile"/
        );
    });

    it("rejects faceDown / bindAll outside the whole-zone shape", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "moveZone",
                        target: { target: 0 },
                        to: "exile",
                        faceDown: true,
                    } as EffectOp,
                ],
            })
        );
        expect(errors.join("\n")).toMatch(
            /"faceDown" is only valid for the whole-zone bulk mode or the "cards" shape/
        );
    });

    // CR 406.3 — "Search your library for a card, exile it face down": the
    // `cards` shape's face-down exile, of a searched card only.
    it("accepts faceDown on the cards shape from the library to exile, and nowhere else", () => {
        const searched = (from: string, to: string) =>
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: "controller",
                            zone: "library",
                            count: 1,
                            prompt: "Search your library for a card.",
                            bind: "$found",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$found" },
                            player: "controller",
                            from,
                            to,
                            faceDown: true,
                        } as EffectOp,
                    ],
                })
            ).join("\n");
        expect(searched("library", "exile")).toBe("");
        expect(searched("library", "hand")).toMatch(
            /"faceDown" requires from: "library" and to: "exile"/
        );
        expect(searched("graveyard", "exile")).toMatch(
            /"faceDown" requires from: "library" and to: "exile"/
        );
    });

    it("a bound list capture must name an earlier picks/list binding", () => {
        const undefinedRef = validateEffectScript(
            host({
                effects: suppressShape({
                    capture: {
                        $player: { target: 0 },
                        $exiled: { select: { set: "bound", ref: "$nope" } },
                    },
                }),
            })
        );
        expect(undefinedRef.join("\n")).toMatch(
            /select ref "\$nope" references undefined binding/
        );
        const snapshot = validateEffectScript(
            host({
                effects: [
                    { op: "exile", target: { target: 1 }, bind: "$c" },
                    ...suppressShape({
                        capture: {
                            $player: { target: 0 },
                            $exiled: { select: { set: "bound", ref: "$c" } },
                        },
                    }),
                ],
            })
        );
        expect(snapshot.join("\n")).toMatch(
            /names a snapshot binding — a bound list capture freezes a picks or list binding/
        );
    });

    it("the new timing is player-scoped: targetPlayer is required", () => {
        const errors = validateEffectScript(
            host({ effects: suppressShape({ targetPlayer: undefined }) })
        );
        expect(errors.join("\n")).toMatch(
            /timing "player-next-turn-end-step" is player-scoped/
        );
    });

    it("a target-slot capture is a PLAYER binding only when it is also the targetPlayer slot", () => {
        // Slot 1 is not the proven-player slot → it stays a snapshot, and
        // the body's player position refuses it.
        const errors = validateEffectScript(
            host({
                effects: suppressShape({
                    capture: {
                        $player: { target: 1 },
                        $exiled: { select: { set: "bound", ref: "$exiled" } },
                    },
                }),
            })
        );
        expect(errors.join("\n")).toMatch(
            /ref "\$player" names a snapshot binding in a bare player position/
        );
    });
});

// --- EffectCardFilter.excludeSubtype — the negative of `subtype` (issue #4557) --
//
// Honest in every zone (a card shape always carries `subtypes`), so unlike
// `hasAbility` it is NOT gated to battlefield reads. A literal string or a
// non-empty array of them; the `{ ref }` form of `subtype` has no negative twin.
describe("EffectCardFilter.excludeSubtype — shape (issue #4557)", () => {
    const sweep = (excludeSubtype: unknown): EffectOp[] =>
        [
            {
                op: "forEach",
                select: {
                    set: "permanents",
                    zone: "battlefield",
                    filter: { type: "Enchantment", excludeSubtype },
                },
                effects: [{ op: "destroy", target: { ref: "$each" } }],
            },
        ] as unknown as EffectOp[];

    it("accepts a literal subtype on a battlefield sweep", () => {
        expect(validateEffectScript(host({ effects: sweep("Aura") }))).toEqual(
            []
        );
    });

    it("accepts an array of subtypes", () => {
        expect(
            validateEffectScript(host({ effects: sweep(["Aura", "Saga"]) }))
        ).toEqual([]);
    });

    it("rejects a number, an empty string and a ref", () => {
        for (const bad of [3, "", { ref: "$chosen" }]) {
            const errors = validateEffectScript(host({ effects: sweep(bad) }));
            expect(errors.length).toBeGreaterThan(0);
        }
    });
});

// CR 605.1a / 605.3b (issue #5509) — the stackless mana-ability site
// (`ActivatedAbility.manaAbilityEffects`): a mana ability only, the admitted
// Ops only, never an announced target.
describe("manaAbilityEffects — the stackless mana-ability site (CR 605.1a / 605.3b)", () => {
    const paradise = (
        manaAbilityEffects: unknown,
        useStack: boolean | undefined = false,
        cost: unknown = { tap: true }
    ) => ({ id: "paradise-mana", useStack, cost, manaAbilityEffects });
    const ret: EffectOp = {
        op: "returnToHandAtNextUntap",
        target: { ref: "$source" },
    };

    it("accepts the next-untap return of the source on a mana ability", () => {
        expect(
            validateAbilityEffectScript(paradise([ret]), "Test Card")
        ).toEqual([]);
    });

    it("rejects the site on an ability that is not a mana ability", () => {
        const errors = validateAbilityEffectScript(
            paradise([ret], true),
            "Test Card"
        );
        expect(errors.some((e) => /not a mana ability/.test(e))).toBe(true);
    });

    it("rejects an Op the site does not admit", () => {
        const errors = validateAbilityEffectScript(
            paradise([{ op: "draw", player: "controller", count: 1 }]),
            "Test Card"
        );
        expect(errors.some((e) => /not admitted/.test(e))).toBe(true);
    });

    it("rejects an announced target — a mana ability never requires one", () => {
        const errors = validateAbilityEffectScript(
            paradise([
                { op: "returnToHandAtNextUntap", target: { target: 0 } },
            ]),
            "Test Card"
        );
        expect(errors.some((e) => /announced target/.test(e))).toBe(true);
    });

    it("rejects a mana ability with neither a tap nor a sacrifice cost leg — no tap-for-mana path runs it", () => {
        const errors = validateAbilityEffectScript(
            paradise([ret], false, { mana: { X: 1 } }),
            "Test Card"
        );
        expect(errors.some((e) => /tap or sacrifice cost leg/.test(e))).toBe(
            true
        );
    });

    it("rejects an empty script", () => {
        const errors = validateAbilityEffectScript(paradise([]), "Test Card");
        expect(errors.some((e) => /non-empty/.test(e))).toBe(true);
    });
});

describe("colorsSpentToCast — the Converge value's opt-in gates (CR 207.2c, issue #7211)", () => {
    const reads: EffectOp[] = [
        {
            op: "if",
            predicate: {
                left: { manaValue: { of: { target: 0 } } },
                op: "le",
                right: { colorsSpentToCast: true },
            },
            then: [{ op: "exile", target: { target: 0 } }],
        },
    ];

    it("accepts a spell script that declares noteManaSpent", () => {
        expect(
            validateEffectScript(host({ effects: reads, noteManaSpent: true }))
        ).toEqual([]);
    });

    it("rejects a spell script without noteManaSpent — the record would never be taken", () => {
        const errors = validateEffectScript(host({ effects: reads }));
        expect(errors.some((e) => /noteManaSpent: true/.test(e))).toBe(true);
    });

    it("rejects it at an ability site — an ability is not cast", () => {
        const errors = validateAbilityEffectScript(
            { id: "a", effects: reads },
            "Test Card"
        );
        expect(errors.some((e) => /an ability is not cast/.test(e))).toBe(true);
    });

    it("rejects a read inside a delayed trigger's body — it resolves as an ability", () => {
        const errors = validateEffectScript(
            host({
                noteManaSpent: true,
                effects: [
                    {
                        op: "delayedTrigger",
                        timing: "next-end-step",
                        oracleText:
                            "At the beginning of the next end step, gain life.",
                        effects: [
                            {
                                op: "gainLife",
                                player: "controller",
                                amount: { colorsSpentToCast: true },
                            },
                        ],
                    } as unknown as EffectOp,
                ],
            })
        );
        expect(
            errors.some((e) =>
                /resolves as an ability, not as the spell/.test(e)
            )
        ).toBe(true);
    });

    it("rejects a malformed shape (only the literal true is the value)", () => {
        const errors = validateEffectScript(
            host({
                noteManaSpent: true,
                effects: [
                    {
                        op: "gainLife",
                        player: "controller",
                        amount: { colorsSpentToCast: 1 },
                    } as unknown as EffectOp,
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
    });
});

// CR 702.122b (issue #1863) — a `createToken` spec's crew-power rider
// (Shorikai, Genesis Engine's Pilot) is a positive integer; the closed
// allow-list in `isEffectTokenSpec` fails closed on anything else.
describe("validateEffectScript — createToken token.crewPowerBonus (CR 702.122b, issue #1863)", () => {
    const pilotWith = (crewPowerBonus: unknown) =>
        validateEffectScript(
            host({
                effects: [
                    {
                        op: "createToken",
                        token: {
                            name: "Pilot",
                            types: ["Creature"] as CardType[],
                            subtypes: ["Pilot"],
                            power: 1,
                            toughness: 1,
                            crewPowerBonus,
                        },
                        controller: "controller",
                    } as EffectOp,
                ],
            })
        );

    it("accepts a positive integer bonus", () => {
        expect(pilotWith(2)).toEqual([]);
    });

    it.each([0, -1, 1.5, "2", null])("rejects %j", (bad) => {
        expect(pilotWith(bad).length).toBeGreaterThan(0);
    });
});

describe("spellKickerCount — a targeted spell's kicker count (CR 702.33d)", () => {
    const counterIfKicked = (of: unknown): EffectOp[] => [
        {
            op: "if",
            predicate: {
                left: { spellKickerCount: { of } },
                op: "ge",
                right: 1,
            },
            then: [{ op: "counter", target: { target: 0 } }],
        } as unknown as EffectOp,
    ];

    it("accepts an announced target slot", () => {
        expect(
            validateEffectScript(
                host({ effects: counterIfKicked({ target: 0 }) })
            )
        ).toEqual([]);
    });

    it("rejects a bare ref — only a target slot names another spell's stack item", () => {
        // `$each` of a permanents sweep is a legal object ref everywhere else,
        // so the shape check is the only thing that can refuse it here.
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "forEach",
                        select: { set: "permanents", zone: "battlefield" },
                        effects: counterIfKicked({ ref: "$each" }),
                    } as unknown as EffectOp,
                ],
            })
        );
        expect(errors.some((e) => /spellKickerCount/.test(e))).toBe(true);
    });

    it("rejects an extra key beside `of`", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    {
                        op: "if",
                        predicate: {
                            left: {
                                spellKickerCount: {
                                    of: { target: 0 },
                                    kicker: "k",
                                },
                            },
                            op: "ge",
                            right: 1,
                        },
                        then: [{ op: "counter", target: { target: 0 } }],
                    } as unknown as EffectOp,
                ],
            })
        );
        expect(errors.length).toBeGreaterThan(0);
    });
});

// CR 608.2h (issue #2988) — an Op reading information about an announced
// Target an earlier Op of the same script took out of the zone that read
// consults. The interpreter can only skip the read (CR 608.2b), so the clause
// silently never happens; the validator refuses the ordering instead.
describe("reading an announced Target an earlier Op removed (CR 608.2h, issue #2988)", () => {
    const loseLifeItsController: EffectOp = {
        op: "loseLife",
        player: { controllerOf: { target: 0 } },
        amount: 3,
    };
    const destroyT0: EffectOp = { op: "destroy", target: { target: 0 } };
    const removalError =
        /Test Host \(test-host\): effects\[1\]: Op "loseLife" reads \{ controllerOf \} of announced Target 0 after Test Host \(test-host\): effects\[0\] \(Op "destroy"\) removed it from the battlefield/;

    it("refuses remove-then-read at the top level, naming the card, both Ops and the Target", () => {
        const errors = validateEffectScript(
            host({ effects: [destroyT0, loseLifeItsController] })
        );
        expect(errors).toHaveLength(1);
        expect(errors[0]).toMatch(removalError);
        expect(errors[0]).toMatch(/Bind a snapshot .* before the removal/);
        expect(errors[0]).toMatch(/order this Op before the removing one/);
    });

    it("refuses a spell slot read after a counter (Undermine mis-ordered)", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    { op: "counter", target: { target: 0 } },
                    loseLifeItsController,
                ],
            })
        );
        expect(errors).toHaveLength(1);
        expect(errors[0]).toMatch(
            /Op "loseLife" reads \{ controllerOf \} of announced Target 0 .*\(Op "counter"\) removed it from the stack/
        );
    });

    it("refuses the read nested under opponentOf and inside a value member", () => {
        const errors = validateEffectScript(
            host({
                effects: [
                    destroyT0,
                    {
                        op: "draw",
                        player: { opponentOf: { controllerOf: { target: 0 } } },
                        count: 1,
                    },
                    {
                        op: "gainLife",
                        player: "controller",
                        amount: { manaValue: { of: { target: 0 } } },
                    },
                ],
            })
        );
        expect(errors).toHaveLength(2);
        expect(errors[0]).toMatch(
            /effects\[1\]: Op "draw" reads \{ controllerOf \}/
        );
        expect(errors[1]).toMatch(
            /effects\[2\]: Op "gainLife" reads \{ manaValue \}/
        );
    });

    it("refuses the shape inside an if branch, a forEach body and an optionChoice mode", () => {
        const nested = (wrap: (body: EffectOp[]) => EffectOp) =>
            validateEffectScript(
                host({ effects: [wrap([destroyT0, loseLifeItsController])] })
            );
        const inIf = nested((then) => ({
            op: "if",
            predicate: { left: { kickerCount: true }, op: "ge", right: 1 },
            then,
        }));
        const inForEach = nested((effects) => ({
            op: "forEach",
            select: { set: "players" },
            effects,
        }));
        const inMode = nested(
            (effects) =>
                ({
                    op: "optionChoice",
                    player: "controller",
                    prompt: "Pick one.",
                    modes: [{ label: "Do it", effects }],
                }) as unknown as EffectOp
        );
        expect(inIf).toHaveLength(1);
        expect(inIf[0]).toMatch(
            /effects\[0\]: then\[1\]: Op "loseLife" reads \{ controllerOf \} of announced Target 0 after .*effects\[0\]: then\[0\] \(Op "destroy"\)/
        );
        expect(inForEach).toHaveLength(1);
        expect(inForEach[0]).toMatch(
            /effects\[0\]: effects\[1\]: Op "loseLife"/
        );
        expect(inMode).toHaveLength(1);
        expect(inMode[0]).toMatch(/modes\[0\]\.effects\[1\]: Op "loseLife"/);
    });

    it("refuses the shape in a triggered- and an activated-ability script", () => {
        const triggered = validateAbilityEffectScript(
            { id: "etb", effects: [destroyT0, loseLifeItsController] },
            "Test Host",
            "PERMANENT_ENTERED"
        );
        const activated = validateAbilityEffectScript(
            { id: "tap", effects: [destroyT0, loseLifeItsController] },
            "Test Host"
        );
        for (const errors of [triggered, activated]) {
            expect(errors).toHaveLength(1);
            expect(errors[0]).toMatch(
                /Op "loseLife" reads \{ controllerOf \} of announced Target 0 after .*\(Op "destroy"\)/
            );
        }
    });

    // Decision: a removal inside a branch runs on SOME paths, and on those
    // paths a read past the construct silently skips — refused, worded "on
    // some paths". A read on a path where the removal does not run (the
    // sibling branch) is not.
    it("refuses a read past a branch that removed the Target, never one in the sibling branch", () => {
        const branchy = (after: EffectOp[]) =>
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "if",
                            predicate: {
                                left: { kickerCount: true },
                                op: "ge",
                                right: 1,
                            },
                            then: [destroyT0],
                            else: [loseLifeItsController],
                        },
                        ...after,
                    ],
                })
            );
        expect(branchy([])).toEqual([]);
        const past = branchy([loseLifeItsController]);
        expect(past).toHaveLength(1);
        expect(past[0]).toMatch(
            /effects\[1\]: Op "loseLife" reads \{ controllerOf \} of announced Target 0 after .*then\[0\] \(Op "destroy"\) removed it from the battlefield on some paths/
        );
    });

    it("accepts the read ordered before the removal (Undermine)", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        loseLifeItsController,
                        { op: "counter", target: { target: 0 } },
                    ],
                })
            )
        ).toEqual([]);
    });

    it("accepts a snapshot bound before the removal and read afterwards", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        { op: "destroy", target: { target: 0 }, bind: "$d" },
                        {
                            op: "loseLife",
                            player: { ref: "$d.controller" },
                            amount: 3,
                        },
                    ],
                })
            )
        ).toEqual([]);
    });

    it("accepts an Op that merely acts on the already-removed Target", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        destroyT0,
                        { op: "exile", target: { target: 0 } },
                        { op: "dealDamage", amount: 2, to: { target: 0 } },
                    ],
                })
            )
        ).toEqual([]);
    });

    it("accepts the blink pattern: exile with a binding, return the bound object", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        { op: "exile", target: { target: 0 }, bind: "$b" },
                        {
                            op: "moveZone",
                            target: { ref: "$b" },
                            to: "battlefield",
                        },
                        {
                            op: "draw",
                            player: { ref: "$b.controller" },
                            count: 1,
                        },
                    ],
                })
            )
        ).toEqual([]);
    });

    it("accepts a read whose zone the removal did not leave (a moveZone onto the battlefield)", () => {
        expect(
            validateEffectScript(
                host({
                    effects: [
                        {
                            op: "moveZone",
                            target: { target: 0 },
                            to: "battlefield",
                        },
                        loseLifeItsController,
                    ],
                })
            )
        ).toEqual([]);
    });

    it("derives the removing Ops and the reading references from the Mechanics Registry", () => {
        const removing = EFFECT_OP_REGISTRY.filter((r) => r.removesTarget);
        expect(removing.map((r) => r.op).sort()).toEqual(
            [
                "airbend",
                "counter",
                "destroy",
                "exile",
                "exileWithAttachments",
                "moveSpellFromStack",
                "moveZone",
                "sacrifice",
            ].sort()
        );
        // Each row's field is a real field of its Op's schema.
        for (const row of removing) {
            expect(schemaFieldNamesOf(row.op), row.op).toContain(
                row.removesTarget!.field
            );
        }
        expect(TARGET_INFORMATION_READS.map((r) => r.member).sort()).toEqual(
            [
                "controllerOf",
                "counters",
                "escaped",
                "manaValue",
                "ownerOf",
                "spellKickerCount",
            ].sort()
        );
    });
});

describe("validateEffectScript — attach.attachment reads an object position (CR 701.3a, issue #3248)", () => {
    const attachEach: EffectOp[] = [
        {
            op: "forEach",
            select: { set: "targets" },
            effects: [
                {
                    op: "attach",
                    target: { target: 0 },
                    attachment: { ref: "$each" },
                },
            ],
        },
    ];

    it("accepts a forEach-bound $each as the attached object, not a bare number", () => {
        expect(
            validateEffectScript(
                host({
                    effects: attachEach,
                    targetRequirement: { type: "Creature", count: 1 },
                })
            )
        ).toEqual([]);
    });
});

// CR 702.5d — an Aura enchants an object OR a player, so the ability site's
// `$host` reads as a player in a player position ("enchanted player loses 1
// life") as well as an object; any other snapshot binding does not.
describe("$host in a player position (CR 702.5d)", () => {
    it("a bare $host player ref validates at an ability site", () => {
        expect(
            validateAbilityEffectScript(
                host({
                    effects: [
                        {
                            op: "loseLife",
                            player: { ref: "$host" },
                            amount: 1,
                        },
                    ],
                }),
                "Test Card"
            )
        ).toEqual([]);
    });

    it("a bare $source player ref still does not", () => {
        expect(
            validateAbilityEffectScript(
                host({
                    effects: [
                        {
                            op: "loseLife",
                            player: { ref: "$source" },
                            amount: 1,
                        },
                    ],
                }),
                "Test Card"
            )
        ).not.toEqual([]);
    });
});
