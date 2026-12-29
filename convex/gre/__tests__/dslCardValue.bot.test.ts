// cardValue DSL-precedence + wire-format tests (PRD #1423, issue #1426; the
// `aiEffects` shadow-script precedence, issue #1431; the creature/non-creature
// precedence unification, issue #1512). The semantic layer wires the per-Op
// value model into `cardValue`. ONE precedence rule now applies identically to
// BOTH card classes (issue #1512 — PRD #1423's order, previously only honored
// by the CREATURE branch):
//
//     `aiValue`  >  real `effects[]` / `aiEffects` shadow script  >  `base + MV`
//
// An explicit `aiValue` override wins outright — the correction-on-divergence
// knob PRD #1423 exists to preserve for a card whose script `OP_VALUERS`
// misvalues — over the derived script value (folded together into the
// caller-computed `dslSpellValue`/`dslAbilityValue`), which in turn beats the
// blind `base + MV` fallback. See `latentValue`'s doc comment for the full
// precedence. A burn / removal spell — whose Effect Script the value model
// reads — scores far above a do-nothing spell of the same mana value. The
// valuation is read CLIENT-SIDE (`src/lib/ai/bot-view.ts` →
// `cardValueById(card.card.id)`), so the change must survive the wire
// projection: the DSL value is derived from the REGISTRY definition keyed by
// the id that survives `projectPublicState`, never off the fat `card.card`
// blob the projection strips.

import { describe, it, expect } from "vitest";
import {
    makePlayer,
    makeState,
    makeInstance,
} from "../../cards/__tests__/setup.helper";
import {
    cardValueById,
    dslLatentPieces,
    latentValue,
    standingAbilityValueById,
} from "../cardValue";
import {
    getAllCatalogueCards,
    catalogueDefinitions,
    tryGetDefinition,
} from "../../cards";
import { isManaAbilityDefinition, manaValue } from "../constants";
import { projectPublicState } from "../../gameProjections";
import {
    completeScriptBlockers,
    dslSpellScriptValue,
    dslStandingAbilityScriptValue,
    isCompleteScript,
} from "../ai/cardScriptValue";
import { contextFreeGrounding } from "../ai/grounding";
import { DEFAULT_EVAL_WEIGHTS } from "../ai/evalWeights";
import { permanentRealisedValue } from "../evaluate";
import { buildPositionFromSpec } from "../ai/blade/build";
import { forcedChoiceAnswer } from "../ai/choiceCandidates";
import type {
    CardDefinition,
    ExpandedCardDefinition,
    EffectOp,
} from "../../cards/types";

// Real, registered cards of equal mana value (probed from the catalogue):
//   Lightning Bolt — DSL `dealDamage 3` burn, MV 1.
//   Black Ward      — a do-nothing-for-the-evaluator aura shell, MV 1.
const LIGHTNING_BOLT = "d573ef03-4730-45aa-93dd-e45ac1dbaf4a";
const BLACK_WARD = "15967a39-303f-457d-bcde-51837c8d63e1";
// Ashes to Ashes — DSL exile-two-creatures removal, MV 3.
const ASHES_TO_ASHES = "825496e5-19c7-4f50-8070-0265a58608dc";

describe("cardValue DSL precedence (PRD #1423, issue #1426)", () => {
    it("a burn spell scores far above a do-nothing spell of equal mana value", () => {
        const burn = cardValueById(LIGHTNING_BOLT);
        const doNothing = cardValueById(BLACK_WARD);
        expect(burn).toBeGreaterThan(doNothing * 3);
    });

    it("a removal spell scores far above a do-nothing spell", () => {
        expect(cardValueById(ASHES_TO_ASHES)).toBeGreaterThan(
            cardValueById(BLACK_WARD) * 3
        );
    });

    describe("latentValue precedence order", () => {
        const base = {
            isCreature: false,
            power: 0,
            toughness: 0,
            manaValue: 3,
            staticAbilities: [] as string[],
        };

        it("an explicit aiValue wins outright over a DSL-derived script value (PRD #1423 order, issue #1512)", () => {
            // The correction-on-divergence knob: an explicit aiValue always
            // wins, even when the script value would otherwise be higher.
            expect(
                latentValue({ ...base, aiValue: 7, dslSpellValue: 250 })
            ).toBe(7);
        });

        it("DSL-derived value beats the base+MV fallback when higher (no aiValue override)", () => {
            // base+MV fallback for MV3 = 8 + 3×10 = 38.
            expect(latentValue({ ...base, dslSpellValue: 200 })).toBe(200);
        });

        it("DSL value is FLOORED at base+MV — it never lowers a card below its MV worth", () => {
            // A script the current Op vocabulary can't value fully (a backfilled
            // Op, #1430) must not drop the card below its mana-value floor.
            expect(latentValue({ ...base, dslSpellValue: 5 })).toBe(38);
        });

        it("no DSL script → the aiValue scalar override (issue #1431, the 'no honest shadow script' escape hatch)", () => {
            expect(latentValue({ ...base, aiValue: 99 })).toBe(99);
        });

        it("no DSL script and no aiValue → the base+MV fallback (unchanged behavior)", () => {
            expect(latentValue(base)).toBe(38);
        });

        // Issue #5145 — a non-creature permanent's standing ability scripts.
        describe("non-creature standing ability value (issue #5145)", () => {
            it("an ability script above the base+MV floor lifts the card above it", () => {
                expect(
                    latentValue({ ...base, dslStandingAbilityValue: 85 })
                ).toBe(85);
            });

            it("an ability script below the floor, or a negative one, stays AT the floor", () => {
                expect(
                    latentValue({ ...base, dslStandingAbilityValue: 12 })
                ).toBe(38);
                expect(
                    latentValue({ ...base, dslStandingAbilityValue: -40 })
                ).toBe(38);
            });

            it("composes additively with the spell script, and a negative ability nets against it", () => {
                expect(
                    latentValue({
                        ...base,
                        dslSpellValue: 100,
                        dslStandingAbilityValue: 30,
                    })
                ).toBe(130);
                expect(
                    latentValue({
                        ...base,
                        dslSpellValue: 100,
                        dslStandingAbilityValue: -30,
                    })
                ).toBe(70);
            });

            it("is bounded by the latent-script clamp and still beaten by aiValue", () => {
                expect(
                    latentValue({ ...base, dslStandingAbilityValue: 100_000 })
                ).toBe(300);
                expect(
                    latentValue({
                        ...base,
                        aiValue: 7,
                        dslStandingAbilityValue: 85,
                    })
                ).toBe(7);
            });

            it("never reads the field on a creature (its abilities ride in dslAbilityValue)", () => {
                const creature = {
                    ...base,
                    isCreature: true,
                    power: 2,
                    toughness: 2,
                };
                expect(
                    latentValue({ ...creature, dslStandingAbilityValue: 85 })
                ).toBe(latentValue(creature));
            });

            it("an ability that sacrifices its own source is not standing worth (Seal of Cleansing stays at its floor)", () => {
                const seal = [...catalogueDefinitions()].find(
                    (d) => d.name === "Seal of Cleansing"
                );
                expect(seal).toBeDefined();
                expect(dslStandingAbilityScriptValue(seal!)).toBeUndefined();
                expect(cardValueById(seal!.id)).toBe(
                    latentValue({
                        ...base,
                        manaValue: manaValue(seal!.manaCost),
                    })
                );
            });

            it("an ability that exiles its own source is not standing worth (Brittle Effigy)", () => {
                const effigy = [...catalogueDefinitions()].find(
                    (d) => d.name === "Brittle Effigy"
                );
                expect(effigy).toBeDefined();
                expect(dslStandingAbilityScriptValue(effigy!)).toBeUndefined();
            });

            it("a planeswalker carries no standing ability value (the loyalty model prices it)", () => {
                const walkers = getAllCatalogueCards().filter((d) =>
                    d.types.includes("Planeswalker")
                );
                expect(walkers.length).toBeGreaterThan(0);
                for (const w of walkers) {
                    expect(dslLatentPieces(w).dslStandingAbilityValue).toBe(
                        undefined
                    );
                }
            });

            // Issue #5151 — a standing trigger on a per-turn step is worth
            // every firing its permanent lives to see.
            describe("recurrence multiplier for per-turn standing triggers (issue #5151)", () => {
                const byName = (name: string) => {
                    const def = [...catalogueDefinitions()].find(
                        (d) => d.name === name
                    );
                    expect(def, name).toBeDefined();
                    return def!;
                };
                const floorOf = (def: CardDefinition) =>
                    latentValue({
                        ...base,
                        manaValue: manaValue(def.manaCost),
                    });

                it("Black Vise, Ivory Tower and Essence Flare read ABOVE their base+MV floor", () => {
                    // Before the multiplier each sat exactly AT its floor
                    // (12.7, 3.8 and 5.1 against 18 — issue #5150's inert
                    // census), so Disenchant picked its target by mana value.
                    for (const name of [
                        "Black Vise",
                        "Ivory Tower",
                        "Essence Flare",
                    ]) {
                        const def = byName(name);
                        expect(cardValueById(def.id), name).toBeGreaterThan(
                            floorOf(def)
                        );
                    }
                });

                it("a one-shot trigger of the same script keeps weight 1; a per-turn one is scaled by latent.recurrence", () => {
                    const script: EffectOp[] = [
                        {
                            op: "dealDamage",
                            amount: 3,
                            to: { player: "opponent" },
                        },
                    ];
                    const artifact = (
                        id: string,
                        event: "PHASE_BEGIN" | "PERMANENT_ENTERED"
                    ) =>
                        ({
                            id,
                            name: id,
                            rarity: "common",
                            types: ["Artifact"],
                            manaCost: { X: 1 },
                            triggeredAbilities: [
                                {
                                    id: `${id}-trigger`,
                                    oracleText: "",
                                    event,
                                    matches: () => true,
                                    effects: script,
                                },
                            ],
                        }) as unknown as ExpandedCardDefinition;
                    const oneShot = dslStandingAbilityScriptValue(
                        artifact("one-shot", "PERMANENT_ENTERED")
                    );
                    const perTurn = dslStandingAbilityScriptValue(
                        artifact("per-turn", "PHASE_BEGIN")
                    );
                    expect(oneShot).toBeDefined();
                    expect(perTurn).toBeCloseTo(
                        oneShot! * DEFAULT_EVAL_WEIGHTS.latent.recurrence,
                        9
                    );
                    expect(
                        DEFAULT_EVAL_WEIGHTS.latent.recurrence
                    ).toBeGreaterThan(1);
                });

                const flatGrounding = () =>
                    contextFreeGrounding({
                        ...DEFAULT_EVAL_WEIGHTS.latent,
                        recurrence: 1,
                    });
                const upkeepArtifact = (
                    id: string,
                    effects: EffectOp[],
                    zone?: "graveyard"
                ) =>
                    ({
                        id,
                        name: id,
                        rarity: "common",
                        types: ["Artifact"],
                        manaCost: { X: 1 },
                        triggeredAbilities: [
                            {
                                id: `${id}-upkeep`,
                                oracleText: "",
                                event: "PHASE_BEGIN",
                                ...(zone ? { zone } : {}),
                                matches: () => true,
                                effects,
                            },
                        ],
                    }) as unknown as ExpandedCardDefinition;
                const ping: EffectOp = {
                    op: "dealDamage",
                    amount: 3,
                    to: { player: "opponent" },
                };

                it("a per-turn trigger that can remove its own source fires once (weight 1): sacrifice, guarded sacrifice, self-bounce, graveyard-zoned", () => {
                    const shapes: [string, ExpandedCardDefinition][] = [
                        [
                            "unguarded sacrifice",
                            upkeepArtifact("self-sac", [
                                ping,
                                { op: "sacrifice", target: { ref: "$source" } },
                            ]),
                        ],
                        [
                            // Cumulative upkeep's shape (PR #5333 review): the
                            // sacrifice happens at most once, so the charge
                            // for losing the permanent must not compound.
                            "sacrifice unless you pay",
                            upkeepArtifact("cumulative", [
                                ping,
                                {
                                    op: "mayPay",
                                    player: "controller",
                                    cost: { X: 1 },
                                    bind: "$paid",
                                },
                                {
                                    op: "if",
                                    predicate: { not: { binding: "$paid" } },
                                    then: [
                                        {
                                            op: "sacrifice",
                                            target: { ref: "$source" },
                                        },
                                    ],
                                },
                            ] as EffectOp[]),
                        ],
                        [
                            "return this to hand",
                            upkeepArtifact("self-bounce", [
                                ping,
                                {
                                    op: "moveZone",
                                    target: { ref: "$source" },
                                    to: "hand",
                                } as EffectOp,
                            ]),
                        ],
                        [
                            "graveyard-zoned",
                            upkeepArtifact(
                                "from-graveyard",
                                [ping],
                                "graveyard"
                            ),
                        ],
                    ];
                    for (const [label, def] of shapes) {
                        const read = dslStandingAbilityScriptValue(def);
                        const unscaled = dslStandingAbilityScriptValue(
                            def,
                            flatGrounding()
                        );
                        expect(read, label).toBeDefined();
                        expect(read, label).toBe(unscaled);
                    }
                    // …and the same ping with nothing removing the source IS
                    // scaled, so the four above are weight 1 on purpose.
                    const plain = upkeepArtifact("plain", [ping]);
                    expect(dslStandingAbilityScriptValue(plain)).toBeCloseTo(
                        dslStandingAbilityScriptValue(plain, flatGrounding())! *
                            DEFAULT_EVAL_WEIGHTS.latent.recurrence,
                        9
                    );
                });

                it("the hand face and the board face of a recurring-trigger permanent are one number", () => {
                    // `nonCreatureBodyValue` (evaluate.ts) scores a permanent in
                    // play through `cardValue` → the same `latentValue`
                    // composition the hand reads, so the multiplier reaches
                    // both faces and casting the permanent is never a loss
                    // the multiplier causes (issue #5145's one-number rule).
                    const vise = byName("Black Vise");
                    const perm = makeInstance(vise.id, {
                        controllerId: "p1",
                        ownerId: "p1",
                    });
                    const state = makeState({
                        players: [
                            makePlayer("p1", { battlefield: [perm] }),
                            makePlayer("p2"),
                        ],
                    });
                    const onBoard =
                        permanentRealisedValue(state, perm) -
                        DEFAULT_EVAL_WEIGHTS.permanentWeight;
                    expect(onBoard).toBeCloseTo(cardValueById(vise.id), 9);
                    expect(onBoard).toBeGreaterThan(floorOf(vise));
                });

                it("a non-creature card ANIMATED on the battlefield keeps the multiplier (Opalescence): its board face is at least its hand face", () => {
                    // Under Opalescence an enchantment is a creature on the
                    // board, scored by `evaluateCreature` through the REALIZED
                    // reader — undiscounted and unclamped, so the board face
                    // is ABOVE the hand face, as it is for every creature
                    // with an ability (issue #149). Without the multiplier
                    // there, Sylvan Library read 282 in hand against a 2/2
                    // plus one firing in play, and casting it was a loss.
                    const library = byName("Sylvan Library");
                    const opalescence = byName("Opalescence");
                    const perm = makeInstance(library.id, {
                        controllerId: "p1",
                        ownerId: "p1",
                    });
                    const anim = makeInstance(opalescence.id, {
                        controllerId: "p1",
                        ownerId: "p1",
                    });
                    const state = makeState({
                        players: [
                            makePlayer("p1", { battlefield: [anim, perm] }),
                            makePlayer("p2"),
                        ],
                    });
                    const onBoard =
                        permanentRealisedValue(state, perm) -
                        DEFAULT_EVAL_WEIGHTS.permanentWeight;
                    const inHand = cardValueById(library.id);
                    expect(inHand).toBeGreaterThan(floorOf(library));
                    expect(onBoard).toBeGreaterThanOrEqual(inHand);
                });

                it("the multiplier is what lifts them: at recurrence 1 all three sit back at the floor", () => {
                    const flat = contextFreeGrounding({
                        ...DEFAULT_EVAL_WEIGHTS.latent,
                        recurrence: 1,
                    });
                    for (const name of [
                        "Black Vise",
                        "Ivory Tower",
                        "Essence Flare",
                    ]) {
                        const def = byName(name);
                        const standing = dslStandingAbilityScriptValue(
                            def,
                            flat
                        );
                        expect(standing, name).toBeDefined();
                        expect(standing!, name).toBeLessThan(floorOf(def));
                    }
                });
            });

            it("a real card: Nevinyrral's Disk outranks a script-less artifact of equal mana value", () => {
                const disk = cardValueById(
                    "12926dc8-8e6f-4a47-a12b-4d674189615a"
                );
                const weakstone = cardValueById(
                    "46adf48f-99d2-440e-9129-794584c1ea21"
                );
                expect(disk).toBeGreaterThan(weakstone);
            });

            // Issue #5155 — a LAND's non-mana standing abilities are read the
            // same way; its mana abilities are the `mana` term's and never
            // script worth.
            describe("utility lands read their non-mana standing scripts (issue #5155)", () => {
                const byName = (name: string) => {
                    const def = [...catalogueDefinitions()].find(
                        (d) => d.name === name
                    );
                    expect(def, name).toBeDefined();
                    return def!;
                };
                const UTILITY = [
                    "Library of Alexandria",
                    "Maze of Ith",
                    "Mishra's Factory",
                ];
                const PLAIN = ["Island", "Tundra"];
                const landFloor = latentValue({ ...base, manaValue: 0 });

                it("Library of Alexandria, Maze of Ith and Mishra's Factory value above an Island in hand; an Island and a dual sit exactly at the land floor", () => {
                    const island = cardValueById(byName("Island").id);
                    expect(island).toBe(landFloor);
                    for (const name of PLAIN) {
                        expect(cardValueById(byName(name).id), name).toBe(
                            landFloor
                        );
                        expect(
                            dslStandingAbilityScriptValue(byName(name)),
                            name
                        ).toBeUndefined();
                    }
                    for (const name of UTILITY) {
                        expect(
                            cardValueById(byName(name).id),
                            name
                        ).toBeGreaterThan(island);
                    }
                });

                it("on the battlefield the three price above an Island through permanentRealisedValue; an Island and a dual are exactly the presence and mana weights", () => {
                    const perms = [...UTILITY, ...PLAIN].map((name) =>
                        makeInstance(byName(name).id, {
                            controllerId: "p1",
                            ownerId: "p1",
                        })
                    );
                    const state = makeState({
                        players: [
                            makePlayer("p1", { battlefield: perms }),
                            makePlayer("p2"),
                        ],
                    });
                    const plainWorth =
                        DEFAULT_EVAL_WEIGHTS.permanentWeight +
                        DEFAULT_EVAL_WEIGHTS.manaWeight;
                    const worth = new Map(
                        [...UTILITY, ...PLAIN].map((name, i) => [
                            name,
                            permanentRealisedValue(state, perms[i]!),
                        ])
                    );
                    for (const name of PLAIN) {
                        expect(worth.get(name), name).toBe(plainWorth);
                    }
                    for (const name of UTILITY) {
                        expect(worth.get(name), name).toBeGreaterThan(
                            worth.get("Island")!
                        );
                    }
                    // Maze of Ith has no mana ability: its worth is the
                    // presence weight plus its script alone, so the script is
                    // read BESIDE the mana term, never as a substitute.
                    expect(worth.get("Maze of Ith")).toBeCloseTo(
                        DEFAULT_EVAL_WEIGHTS.permanentWeight +
                            standingAbilityValueById(byName("Maze of Ith").id),
                        9
                    );
                });

                it("the hand face and the board face of a utility land are one number above the land's floor and the mana term", () => {
                    for (const name of UTILITY) {
                        const def = byName(name);
                        expect(cardValueById(def.id), name).toBe(
                            Math.max(
                                landFloor,
                                standingAbilityValueById(def.id)
                            )
                        );
                    }
                });

                it("a sacrifice-cost land ability stays out of standing worth on both faces (Strip Mine, issue #5145 by design)", () => {
                    const strip = byName("Strip Mine");
                    expect(
                        dslStandingAbilityScriptValue(strip)
                    ).toBeUndefined();
                    expect(cardValueById(strip.id)).toBe(landFloor);
                    expect(standingAbilityValueById(strip.id)).toBe(0);
                });

                it("a mana ability is never read as script worth, even one carrying a shadow script", () => {
                    const land = (manaScript: EffectOp[] | undefined) =>
                        ({
                            id: "synthetic-utility-land",
                            name: "synthetic-utility-land",
                            rarity: "common",
                            types: ["Land"],
                            manaCost: {},
                            activatedAbilities: [
                                {
                                    id: "mana",
                                    oracleText: "{T}: Add {C}.",
                                    cost: { tap: true },
                                    useStack: false,
                                    manaProduced: { C: 1 },
                                    effect: () => {},
                                    ...(manaScript
                                        ? { aiEffects: manaScript }
                                        : {}),
                                },
                                {
                                    id: "draw",
                                    oracleText: "{T}: Draw a card.",
                                    cost: { tap: true },
                                    useStack: true,
                                    effects: [
                                        {
                                            op: "draw",
                                            player: "controller",
                                            count: 1,
                                        },
                                    ],
                                },
                            ],
                        }) as unknown as ExpandedCardDefinition;
                    const bare = dslStandingAbilityScriptValue(land(undefined));
                    expect(bare).toBeDefined();
                    expect(bare!).toBeGreaterThan(0);
                    expect(
                        dslStandingAbilityScriptValue(
                            land([
                                { op: "draw", player: "controller", count: 3 },
                            ])
                        )
                    ).toBe(bare);
                });

                it("a cycling land's hand-only ability is never battlefield worth (review #5155): Triome and channel lands sit at the floor on both faces", () => {
                    const offBoard = getAllCatalogueCards().filter(
                        (d) =>
                            d.types.includes("Land") &&
                            !d.types.includes("Creature") &&
                            (d.activatedAbilities ?? []).some(
                                (a) =>
                                    a.activateFromHand === true ||
                                    a.cost?.discardThis === true
                            )
                    );
                    expect(offBoard.length).toBeGreaterThan(10);
                    for (const d of offBoard) {
                        const rest = [
                            ...(d.activatedAbilities ?? []).filter(
                                (a) =>
                                    !isManaAbilityDefinition(a) &&
                                    a.activateFromHand !== true &&
                                    a.cost?.discardThis !== true
                            ),
                            ...(d.triggeredAbilities ?? []),
                        ];
                        // Only a land whose EVERY non-mana ability is the
                        // hand-only one is pinned at the floor: a cycling
                        // land with a standing ability besides keeps that.
                        if (rest.length > 0) continue;
                        expect(
                            dslStandingAbilityScriptValue(d),
                            d.name
                        ).toBeUndefined();
                        expect(standingAbilityValueById(d.id), d.name).toBe(0);
                        expect(cardValueById(d.id), d.name).toBe(landFloor);
                    }
                });

                it("census: every catalogue land whose abilities are all mana abilities has no standing worth", () => {
                    const lands = getAllCatalogueCards().filter(
                        (d) =>
                            d.types.includes("Land") &&
                            !d.types.includes("Creature")
                    );
                    const manaOnly = lands.filter(
                        (d) =>
                            (d.activatedAbilities ?? []).every((a) =>
                                isManaAbilityDefinition(a)
                            ) &&
                            (d.triggeredAbilities ?? []).every(
                                (t) => t.manaAbility === true
                            )
                    );
                    // The class is the bulk of the catalogue (basics, duals,
                    // fetch-free taplands): a thin census would prove nothing.
                    expect(manaOnly.length).toBeGreaterThan(100);
                    for (const d of manaOnly) {
                        expect(
                            dslStandingAbilityScriptValue(d),
                            d.name
                        ).toBeUndefined();
                        expect(cardValueById(d.id), d.name).toBe(landFloor);
                    }
                });
            });
        });

        // Issue #1508 — a latent (in-hand) script value is clamped so no single
        // card can saturate the material signal. The `winGame` valuer returns
        // 100 000 and context-free grounding always assumes the `then` branch,
        // so a conditional alternate-win card (Coalition Victory) would report a
        // latent hand value of 100 000; unclamped, that pins the reward band
        // (MATERIAL_FULL = 500, `search.ts`) at its edge for any leaf while the
        // card sits in a hand, blinding the search to material.
        describe("latent-script clamp (issue #1508 — saturation impossible)", () => {
            const MATERIAL_FULL = 500; // mirror of `search.ts` band constant

            it("clamps an alternate-win-condition latent value far below the material band", () => {
                // A winGame-style script grounds to ~100 000 context-free.
                const clamped = latentValue({
                    ...base,
                    dslSpellValue: 100_000,
                });
                // The clamped worth must leave enough headroom below the band
                // edge that a creature dying (a ~170-200 pt swing) still moves
                // the reward — i.e. a single hand card cannot saturate it.
                expect(clamped).toBeLessThan(MATERIAL_FULL);
                expect(clamped).toBeLessThanOrEqual(300);
            });

            it("is exactly zero-impact for an ordinary hand (values below the clamp unchanged)", () => {
                // Ashes to Ashes tops out around 460 context-free? No — ordinary
                // scripts sit well under the cap; a 200-pt script is untouched.
                expect(latentValue({ ...base, dslSpellValue: 200 })).toBe(200);
                // And the floored small-script case is unchanged too.
                expect(latentValue({ ...base, dslSpellValue: 5 })).toBe(38);
            });

            it("even the most valuable known card in hand still leaves the reward responsive to a creature dying", () => {
                // The clamped hand value must leave more headroom below the band
                // edge than a realistic creature-death swing, so that material
                // swing still moves the reward rather than being swamped.
                const handCard = latentValue({
                    ...base,
                    dslSpellValue: 100_000,
                });
                const creatureSwing = 170; // a modest creature dying
                expect(MATERIAL_FULL - handCard).toBeGreaterThanOrEqual(
                    creatureSwing
                );
            });
        });

        it("a creature adds its ability-script value on top of its body", () => {
            const body = latentValue({
                isCreature: true,
                power: 2,
                toughness: 2,
                manaValue: 2,
                staticAbilities: [],
            });
            const withAbility = latentValue({
                isCreature: true,
                power: 2,
                toughness: 2,
                manaValue: 2,
                staticAbilities: [],
                dslAbilityValue: 50,
            });
            expect(withAbility).toBe(body + 50);
        });

        it("a creature's aiValue still overrides its WHOLE computed worth outright (unchanged; unified with the non-creature fix, issue #1512)", () => {
            expect(
                latentValue({
                    isCreature: true,
                    power: 2,
                    toughness: 2,
                    manaValue: 2,
                    staticAbilities: [],
                    dslAbilityValue: 500,
                    aiValue: 7,
                })
            ).toBe(7);
        });

        it("creature and non-creature branches apply IDENTICAL aiValue-over-script precedence (issue #1512)", () => {
            // Both branches: an explicit aiValue wins outright over a large
            // DSL-derived script value, regardless of card type.
            const creature = latentValue({
                isCreature: true,
                power: 2,
                toughness: 2,
                manaValue: 2,
                staticAbilities: [],
                dslAbilityValue: 500,
                aiValue: 42,
            });
            const nonCreature = latentValue({
                ...base,
                dslSpellValue: 500,
                aiValue: 42,
            });
            expect(creature).toBe(42);
            expect(nonCreature).toBe(42);
        });
    });
});

// --- aiEffects shadow-script mechanism (issue #1431) ------------------------
// A `resolve()` card given an `aiEffects` sketch gets a sensible derived
// cardValue: the SAME `OP_VALUERS` walker values the sketch identically to
// how it would value an equivalent real `effects[]` script, and that value
// flows through `dslSpellScriptValue` → `latentValue` exactly like a real
// script would (never executed — `resolve` still runs at resolution time).
describe("aiEffects shadow-script mechanism (issue #1431)", () => {
    it("a resolve()-only card's aiEffects sketch yields the same value a real effects[] script would", () => {
        const sketch: EffectOp[] = [
            { op: "dealDamage", amount: 3, to: { player: "opponent" } },
        ];
        const real: EffectOp[] = [
            { op: "dealDamage", amount: 3, to: { player: "opponent" } },
        ];
        const shadowValue = dslSpellScriptValue({
            id: "shadow-test",
            name: "Shadow Test",
            rarity: "common",
            types: ["Instant"],
            resolve: () => {},
            aiEffects: sketch,
        } as CardDefinition);
        const realValue = dslSpellScriptValue({
            id: "real-test",
            name: "Real Test",
            rarity: "common",
            types: ["Instant"],
            effects: real,
        } as CardDefinition);
        expect(shadowValue).toBeDefined();
        expect(shadowValue).toBe(realValue);
    });

    it("a resolve()-only card with a burn aiEffects sketch scores far above a do-nothing base+MV fallback", () => {
        const sketchValue = dslSpellScriptValue({
            id: "shadow-burn-test",
            name: "Shadow Burn Test",
            rarity: "common",
            types: ["Instant"],
            manaCost: { generic: 1 },
            resolve: () => {},
            // Player damage prices per life point (`lifeSwing`).
            aiEffects: [
                { op: "dealDamage", amount: 9, to: { player: "opponent" } },
            ],
        } as CardDefinition);
        expect(sketchValue).toBeDefined();
        const cardValue = latentValue({
            isCreature: false,
            power: 0,
            toughness: 0,
            manaValue: 1,
            staticAbilities: [],
            dslSpellValue: sketchValue,
        });
        // base+MV fallback for MV1 = 8 + 1×10 = 18.
        expect(cardValue).toBeGreaterThan(18 * 2);
    });

    it("real effects[] wins over aiEffects when a card carries both (defensive precedence check)", () => {
        const value = dslSpellScriptValue({
            id: "both-test",
            name: "Both Test",
            rarity: "common",
            types: ["Instant"],
            effects: [{ op: "gainLife", amount: 1, player: "controller" }],
            aiEffects: [
                { op: "dealDamage", amount: 20, to: { player: "opponent" } },
            ],
        } as CardDefinition);
        const realOnly = dslSpellScriptValue({
            id: "real-only-test",
            name: "Real Only Test",
            rarity: "common",
            types: ["Instant"],
            effects: [{ op: "gainLife", amount: 1, player: "controller" }],
        } as CardDefinition);
        expect(value).toBe(realOnly);
    });
});

describe("cardValue wire-format (issue #1426, client-read via bot-view)", () => {
    it("the DSL-derived value survives projectPublicState (id-keyed, projection-safe)", () => {
        const bolt = makeInstance(LIGHTNING_BOLT, {
            controllerId: "p1",
            ownerId: "p1",
            zone: "hand",
        });
        const state = makeState({
            players: [makePlayer("p1", { hand: [bolt] }), makePlayer("p2")],
        });

        // Server-side (fat state): the burn is worth its DSL value.
        const fatId = String(state.players[0].hand[0].card.id);
        const fatValue = cardValueById(fatId);
        expect(fatValue).toBeGreaterThan(cardValueById(BLACK_WARD) * 3);

        // The same assertion after the wire projection — the client reads
        // `cardValueById(card.card.id)`, and `card.card` is stripped to `{ id }`.
        const projected = projectPublicState(state, 1, "p1");
        const slim = projected.players[0].hand[0];
        const slimId = String((slim as { card: { id: string } }).card.id);
        expect(slimId).toBe(fatId); // the id survives the wire
        expect(cardValueById(slimId)).toBe(fatValue); // identical valuation
    });
});

// ADR 0151 (issue #5161) — the Latent Floor holds only for a script both
// UNMEASURED and INCOMPLETE. A Complete Script (every Op's beneficence
// declared, no "each player" reference, no clause the reader cannot see)
// reads its own context-free number, floored at 0 like a measured one; one
// unpriced Op or one unread clause keeps the floor exactly as before.
describe("Complete Script and the two-way Latent Floor (issue #5161)", () => {
    const base = {
        isCreature: false,
        power: 0,
        toughness: 0,
        manaValue: 3,
        staticAbilities: [] as string[],
    };
    const byName = (name: string): ExpandedCardDefinition => {
        const def = [...catalogueDefinitions()].find((d) => d.name === name);
        expect(def).toBeDefined();
        return def!;
    };
    /** An upkeep enchantment whose one triggered ability runs `effects`. */
    const upkeepEnchantment = (effects: EffectOp[]): ExpandedCardDefinition =>
        ({
            id: "complete-script-probe",
            name: "Complete Script Probe",
            rarity: "common",
            types: ["Enchantment"],
            manaCost: { G: 1 },
            triggeredAbilities: [
                {
                    id: "probe-upkeep",
                    event: "PHASE_BEGIN",
                    phase: "UPKEEP",
                    scope: "your",
                    oracleText: "At the beginning of your upkeep, …",
                    effects,
                },
            ],
        }) as unknown as ExpandedCardDefinition;
    const payOrSacrifice: EffectOp[] = [
        {
            op: "mayPay",
            player: "controller",
            cost: { X: 1 },
            prompt: "Pay?",
            bind: "$paid",
        },
        {
            op: "if",
            predicate: { not: { binding: "$paid" } },
            then: [{ op: "sacrifice", target: { ref: "$source" } }],
        },
    ];
    const valueOf = (def: ExpandedCardDefinition) =>
        latentValue({
            ...base,
            manaValue: manaValue(def.manaCost),
            ...dslLatentPieces(def),
        });
    const floorOf = (def: ExpandedCardDefinition) =>
        latentValue({ ...base, manaValue: manaValue(def.manaCost) });

    describe("latentValue", () => {
        it("a complete script below the floor reads its own number", () => {
            expect(
                latentValue({
                    ...base,
                    dslStandingAbilityValue: 12,
                    dslScriptComplete: true,
                })
            ).toBe(12);
            expect(
                latentValue({
                    ...base,
                    dslSpellValue: 5,
                    dslScriptComplete: true,
                })
            ).toBe(5);
        });

        it("a complete negative reading stops at 0 — a card in hand is never cast at a loss, so it is never worth less than nothing", () => {
            expect(
                latentValue({
                    ...base,
                    dslStandingAbilityValue: -40,
                    dslScriptComplete: true,
                })
            ).toBe(0);
        });

        it("an incomplete, unmeasured script keeps the base+MV floor", () => {
            expect(
                latentValue({
                    ...base,
                    dslStandingAbilityValue: 12,
                    dslScriptComplete: false,
                })
            ).toBe(38);
        });

        it("the measured branch is unchanged: floored at 0, complete or not", () => {
            for (const dslScriptComplete of [false, true]) {
                expect(
                    latentValue({
                        ...base,
                        dslSpellValue: -10,
                        dslSpellValueMeasured: true,
                        dslScriptComplete,
                    })
                ).toBe(0);
            }
        });

        it("a card with no spell and no standing reading keeps the plain floor unless its script is complete", () => {
            expect(latentValue(base)).toBe(38);
            // Complete with nothing standing: every clause is read elsewhere
            // (a self-consuming option, issue #12188) — its own number, 0.
            expect(latentValue({ ...base, dslScriptComplete: true })).toBe(0);
        });
    });

    describe("isCompleteScript", () => {
        it("a pay-or-lose upkeep (binder + self-sacrifice) is complete", () => {
            expect(isCompleteScript(upkeepEnchantment(payOrSacrifice))).toBe(
                true
            );
        });

        it("a source-of-your-choice shield is complete: its pick-source binder is looked through (Circle of Protection: Red, CR 609.7a)", () => {
            expect(isCompleteScript(byName("Circle of Protection: Red"))).toBe(
                true
            );
        });

        // CR 701.20a — a reveal shows a card to all players and moves
        // nothing: its valuer prices it at zero, and the hidden-hand count it
        // makes readable carries the value. It is priced, not unread, so it
        // never holds the reading at the Latent Floor.
        it("a reveal that makes a filtered hand count public is complete (CR 701.20a)", () => {
            const revealThenCount = {
                id: "reveal-count-probe",
                name: "Reveal Count Probe",
                rarity: "common",
                types: ["Sorcery"],
                manaCost: { X: 2, B: 1 },
                targetRequirement: { type: "player", count: 1 },
                aiEffects: [
                    { op: "reveal", player: { target: 0 }, zone: "hand" },
                    {
                        op: "dealDamage",
                        amount: {
                            count: {
                                zone: "hand",
                                controller: { target: 0 },
                                filter: { color: "W" },
                            },
                        },
                        to: { target: 0 },
                    },
                ],
            } as unknown as ExpandedCardDefinition;
            expect(completeScriptBlockers(revealThenCount)).toEqual([]);
            expect(valueOf(revealThenCount)).toBeLessThan(
                floorOf(revealThenCount)
            );
        });

        it("a sacrifice over picks (neutral beneficence) leaves the script incomplete", () => {
            expect(
                isCompleteScript(
                    upkeepEnchantment([
                        { op: "loseLife", player: "controller", amount: 3 },
                        { op: "sacrifice", permanents: { ref: "$picked" } },
                    ])
                )
            ).toBe(false);
        });

        it("an each-player reference leaves the script incomplete (a Symmetric Effect)", () => {
            expect(
                isCompleteScript(
                    upkeepEnchantment([
                        {
                            op: "forEach",
                            select: { set: "players" },
                            effects: [
                                {
                                    op: "loseLife",
                                    player: { ref: "$each" },
                                    amount: 1,
                                },
                            ],
                        },
                    ])
                )
            ).toBe(false);
        });

        it("an event-bound player reference is symmetric too (Howling Mine's each-upkeep draw)", () => {
            expect(
                isCompleteScript(
                    upkeepEnchantment([
                        {
                            op: "draw",
                            player: { ref: "$event.activePlayerId" },
                            count: 1,
                        },
                    ])
                )
            ).toBe(false);
            expect(isCompleteScript(byName("Howling Mine"))).toBe(false);
        });

        it("a sweep over every player's permanents is symmetric (no controller narrowing)", () => {
            const sweep = (controller?: "controller"): ExpandedCardDefinition =>
                ({
                    id: "complete-script-sweep",
                    name: "Complete Script Sweep",
                    rarity: "common",
                    types: ["Sorcery"],
                    manaCost: { W: 1 },
                    effects: [
                        {
                            op: "forEach",
                            select: {
                                set: "permanents",
                                zone: "battlefield",
                                filter: { type: "Land" },
                                ...(controller ? { controller } : {}),
                            },
                            effects: [
                                { op: "destroy", target: { ref: "$each" } },
                            ],
                        },
                    ],
                }) as unknown as ExpandedCardDefinition;
            expect(isCompleteScript(sweep())).toBe(false);
            expect(isCompleteScript(sweep("controller"))).toBe(true);
        });

        it("an imperative clause with no shadow leaves the card incomplete", () => {
            const def = upkeepEnchantment([
                { op: "loseLife", player: "controller", amount: 1 },
            ]);
            expect(isCompleteScript(def)).toBe(true);
            expect(
                isCompleteScript({
                    ...def,
                    activatedAbilities: [
                        {
                            id: "probe-imperative",
                            cost: { mana: { generic: 1 } },
                            effect: () => {},
                        },
                    ],
                } as unknown as ExpandedCardDefinition)
            ).toBe(false);
        });

        it("any definition field the latent reader does not read is an unread clause (static effects, keywords, …)", () => {
            const def = upkeepEnchantment(payOrSacrifice);
            for (const extra of [
                { staticAbilities: ["flash"] },
                { staticEffects: [{ kind: "anthem", id: "probe" }] },
                { entersTapped: true },
            ]) {
                expect(
                    isCompleteScript({
                        ...def,
                        ...extra,
                    } as unknown as ExpandedCardDefinition)
                ).toBe(false);
            }
            // An empty array is no clause.
            expect(
                isCompleteScript({
                    ...def,
                    staticEffects: [],
                } as unknown as ExpandedCardDefinition)
            ).toBe(true);
        });

        it("a mana ability is an unread clause (Mana Crypt is not read as its drawback alone)", () => {
            const crypt = byName("Mana Crypt");
            expect(isCompleteScript(crypt)).toBe(false);
            expect(cardValueById(crypt.id)).toBe(floorOf(crypt));
        });

        it("Elephant Grass keeps its floor: its attack restrictions are static effects the hand face never reads", () => {
            const grass = byName("Elephant Grass");
            expect(isCompleteScript(grass)).toBe(false);
            expect(cardValueById(grass.id)).toBe(floorOf(grass));
        });

        it("a card with no Op at all is not complete (a blank card IS the floor)", () => {
            expect(isCompleteScript(byName("Black Ward"))).toBe(false);
        });
    });

    describe("cardValueById", () => {
        it("a complete, weak script reads below its base+MV (Urza's Chalice, context-free)", () => {
            const chalice = byName("Urza's Chalice");
            expect(isCompleteScript(chalice)).toBe(true);
            expect(cardValueById(chalice.id)).toBeLessThan(floorOf(chalice));
        });

        it("a complete, positive script below the floor reads its own number (Jayemdae Tome)", () => {
            const tome = byName("Jayemdae Tome");
            expect(isCompleteScript(tome)).toBe(true);
            expect(cardValueById(tome.id)).toBe(
                dslLatentPieces(tome).dslStandingAbilityValue
            );
            expect(cardValueById(tome.id)).toBeLessThan(floorOf(tome));
        });

        it("a definition with a sacrifice Op over picks stays at the floor", () => {
            const def = upkeepEnchantment([
                { op: "loseLife", player: "controller", amount: 20 },
                { op: "sacrifice", permanents: { ref: "$picked" } },
            ]);
            expect(dslLatentPieces(def).dslStandingAbilityValue).toBeLessThan(
                floorOf(def)
            );
            expect(valueOf(def)).toBe(floorOf(def));
        });

        it("the same tax, complete, reads below the floor", () => {
            const def = upkeepEnchantment([
                { op: "loseLife", player: "controller", amount: 3 },
            ]);
            expect(valueOf(def)).toBeLessThan(floorOf(def));
        });

        it("a complete, positive script above the floor is unchanged (Lightning Bolt reads its own script)", () => {
            const bolt = byName("Lightning Bolt");
            expect(isCompleteScript(bolt)).toBe(true);
            expect(cardValueById(bolt.id)).toBe(dslSpellScriptValue(bolt));
            expect(cardValueById(bolt.id)).toBeGreaterThan(floorOf(bolt));
        });
    });
});

// CR 602.1a / 118.3 — an activated ability whose whole cost is removing
// counters from its source is activated as many times as the counters it
// enters with pay for, all in one priority window: a Fading permanent
// (Fading 5, CR 702.32a) pays five "remove a fade counter" activations. The
// standing reading counts that budget; a co-cost (tap, mana) or a non-fixed
// count keeps weight 1.
describe("counter budget on a standing activated ability (issue #9744)", () => {
    const script: EffectOp[] = [
        { op: "dealDamage", amount: 3, to: { player: "opponent" } },
    ];
    const enchantment = (count: number | "X", cost: Record<string, unknown>) =>
        ({
            id: `budget-${count}-${Object.keys(cost).join("-")}`,
            name: "Budget Fixture",
            rarity: "common",
            types: ["Enchantment"],
            manaCost: { X: 2 },
            entersWith: { counters: [{ type: "fade", count }] },
            activatedAbilities: [
                {
                    id: "budget-ability",
                    oracleText: "",
                    cost: {
                        removeCounter: { type: "fade", count: 1 },
                        ...cost,
                    },
                    useStack: true,
                    effects: script,
                },
            ],
        }) as unknown as ExpandedCardDefinition;

    it("five counters paying a one-counter cost read five activations", () => {
        const one = dslStandingAbilityScriptValue(enchantment(1, {}));
        const five = dslStandingAbilityScriptValue(enchantment(5, {}));
        expect(one).toBeGreaterThan(0);
        expect(five).toBeCloseTo(one! * 5, 9);
    });

    it("a tap co-cost paces the budget: one activation", () => {
        const one = dslStandingAbilityScriptValue(enchantment(1, {}));
        expect(
            dslStandingAbilityScriptValue(enchantment(5, { tap: true }))
        ).toBeCloseTo(one!, 9);
    });

    it("a count that is not a fixed number (X) reads one activation", () => {
        const one = dslStandingAbilityScriptValue(enchantment(1, {}));
        expect(dslStandingAbilityScriptValue(enchantment("X", {}))).toBeCloseTo(
            one!,
            9
        );
    });
});

// CR 701.9b — the discarding player chooses the card. The Bot sheds its least
// valuable one, each priced on its own board, so a card whose script no valuer
// reads sits at its blind `base + MV` floor and is kept or shed for the wrong
// reason. One Mountain: neither hand card is castable, the worth alone decides.
describe("a mandatory discard sheds by what the cards' scripts read (CR 701.9b)", () => {
    function shedFrom(hand: string[], opposing?: string): string | undefined {
        const state = buildPositionFromSpec({
            cards: [
                { name: "Dwarven Armorer", owner: "me", zone: "battlefield" },
                { name: "Mountain", owner: "me", zone: "battlefield" },
                ...hand.map((name) => ({
                    name,
                    owner: "me" as const,
                    zone: "hand" as const,
                })),
                ...(opposing
                    ? [
                          {
                              name: opposing,
                              owner: "opp" as const,
                              zone: "battlefield" as const,
                          },
                      ]
                    : []),
            ],
            phase: "END_STEP",
            activePlayer: "opp",
            priority: "me",
            turn: 4,
            landCount: 0,
            libraryCount: 20,
        });
        const me = state.players[0];
        const answer = forcedChoiceAnswer(state, {
            stackItemId: "discard",
            step: 0,
            choiceId: "discard",
            playerId: me.id,
            kind: "discard-hand",
            zone: "hand",
            count: 1,
            prompt: "Discard a card.",
        });
        if (answer?.kind !== "resolution-choice") return undefined;
        expect(answer.cardInstanceIds).toHaveLength(1);
        const shed = me.hand.find((c) => c.id === answer.cardInstanceIds[0]);
        return tryGetDefinition(String(shed?.card.id))?.name;
    }

    it.each([
        {
            reads: "a removal closure's sketch: the one answer to the opposing creature stays",
            kept: "Path to Exile",
            shed: "Grizzly Bears",
            opposing: "Serra Angel",
        },
        {
            reads: "a damage trigger's sketch: worth more than an equal-cost card at the floor",
            kept: "Curse Artifact",
            shed: "Haunting Wind",
            opposing: "Ornithopter",
        },
        {
            reads: "a counted mana amount: facing an empty graveyard it adds nothing",
            kept: "Dark Ritual",
            shed: "Spoils of Evil",
            opposing: undefined,
        },
        {
            reads: "a mana amount read off the sacrificed creature",
            kept: "Sacrifice",
            shed: "Twiddle",
            opposing: undefined,
        },
    ])(
        "$reads ($kept kept, $shed shed, in either hand order)",
        ({ kept, shed, opposing }) => {
            expect(shedFrom([kept, shed], opposing)).toBe(shed);
            expect(shedFrom([shed, kept], opposing)).toBe(shed);
        }
    );
});
