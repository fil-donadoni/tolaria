// Per-Op value model unit tests (PRD #1423, issue #1426). One block per
// charter valuer, asserting its `{ points, tags }` under context-free grounding
// (the card-in-hand mode `cardValue` consumes) and — where the two modes
// diverge — context-aware grounding (the decision-node prior mode).

import { describe, it, expect } from "vitest";
import type {
    EffectOp,
    EffectPlayerRef,
    EffectValue,
    PlayerCounterKind,
} from "../../../cards/types";
import {
    valueOp,
    valueEffectScript,
    OP_VALUERS,
    STRUCTURAL_CONSTRUCTS,
    contextFreeGrounding,
    contextAwareGrounding,
} from "../index";
import { DEFAULT_EVAL_WEIGHTS } from "../evalWeights";
import { CF_ASSUMED_REF } from "../grounding";

const cf = contextFreeGrounding();

// The fitted per-dimension unit prices, read off the committed vector rather
// than copied as literals (issue #3401): they are FITTED data now, so a test
// that spells `22` out reds on every refit while asserting nothing the valuer
// does. What is still asserted — and what actually matters here — is the
// arithmetic: which dimension the valuer loads, and by how many units.
const LATENT = DEFAULT_EVAL_WEIGHTS.latent;
// An edict takes 3/4 of a victim (`REMOVAL_COMPLETENESS`), written the same
// way the valuer writes it — multiply before dividing — so the product is
// exact in binary on both sides.
const EDICT = (LATENT.boardRemoval * 3) / 4;

describe("OP_VALUERS — charter valuers (PRD #1423, issue #1426)", () => {
    it("gainControl until end of turn is worth less than half the steal that lasts (CR 611.2a, issue #14048)", () => {
        const steal: EffectOp = {
            op: "gainControl",
            target: { target: 0 },
            controller: "controller",
        };
        const lasting = valueOp(steal, cf).points;
        const borrowed = valueOp(
            { ...steal, duration: "until-end-of-turn" },
            cf
        ).points;
        expect(borrowed).toBeGreaterThan(0);
        expect(borrowed).toBeLessThan(lasting / 2);
    });

    describe("animate — a base P/T read off the game (issue #10555)", () => {
        it("grounds a mana-value body like any amount: priced as the representative body, never as a 0/0", () => {
            const read: EffectValue = { manaValue: { of: { target: 0 } } };
            const dynamic = valueOp(
                {
                    op: "animate",
                    target: { target: 0 },
                    power: read,
                    toughness: read,
                },
                cf
            );
            const literal = valueOp(
                {
                    op: "animate",
                    target: { target: 0 },
                    power: CF_ASSUMED_REF,
                    toughness: CF_ASSUMED_REF,
                },
                cf
            );
            expect(dynamic.points).toBeGreaterThan(0);
            expect(dynamic.points).toBe(literal.points);
        });
    });

    describe("dealDamage (CR 120)", () => {
        it("scores damage to a player positively, scaled by amount", () => {
            const op: EffectOp = {
                op: "dealDamage",
                amount: 3,
                to: { player: "opponent" },
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(3 * LATENT.lifeSwing);
            expect(v.tags).toContain("lifeSwing");
            expect(v.tags).not.toContain("targeted");
        });

        it("tags an announced-target damage `targeted`", () => {
            const op: EffectOp = {
                op: "dealDamage",
                amount: 2,
                to: { target: 0 },
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(2 * LATENT.damage);
            expect(v.tags).toEqual(
                expect.arrayContaining(["damage", "targeted"])
            );
        });

        it("flags a variable (X) amount board-scaling with a floor value", () => {
            const op: EffectOp = {
                op: "dealDamage",
                amount: { X: true },
                to: { player: "opponent" },
            };
            const v = valueOp(op, cf);
            expect(v.tags).toContain("board-scaling");
            expect(v.points).toBeGreaterThan(0);
        });

        it("context-aware reads the real X amount (no board-scaling tag)", () => {
            const op: EffectOp = {
                op: "dealDamage",
                amount: { X: true },
                to: { player: "opponent" },
            };
            const ctx = contextAwareGrounding({
                resolveValue: () => 7,
                resolveIsSelf: () => false,
                resolveForEachCount: () => 1,
            });
            const v = valueOp(op, ctx);
            expect(v.points).toBe(7 * LATENT.lifeSwing);
            expect(v.tags).not.toContain("board-scaling");
        });

        // Issue #1521 — a player-directed damage Op is not always aimed at
        // the opponent: a recoil/symmetric rider names the caster's own side.
        it("a self-directed damage rider is a cost (negative, self-cost)", () => {
            const op: EffectOp = {
                op: "dealDamage",
                amount: 4,
                to: { player: "controller" },
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(-4 * LATENT.lifeSwing);
            expect(v.tags).toContain("self-cost");
        });

        // Damage to a player is that much life lost: priced per
        // life point, never at the removal-grade `damage` price, or the card
        // in hand outweighs the life its cast takes and is never cast.
        it("an opponent-only burn (via a player ref) stays positive, priced as life", () => {
            const op: EffectOp = {
                op: "dealDamage",
                amount: 4,
                to: { player: "opponent" },
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(4 * LATENT.lifeSwing);
            expect(v.tags).not.toContain("self-cost");
        });

        it("a symmetric each-player damage script values near neutral", () => {
            // Earthquake/Flame Rift/Fissure-style: `forEach { set: "players" }`
            // over `dealDamage` to the `$each` iteration variable hits every
            // player, including the caster — net contribution ≈ 0, not the
            // pure-gain value a blanket "damage always helps the caster"
            // assumption would produce.
            const script: EffectOp[] = [
                {
                    op: "forEach",
                    select: { set: "players" },
                    effects: [
                        {
                            op: "dealDamage",
                            amount: 4,
                            to: { player: { ref: "$each" } },
                        },
                    ],
                },
            ];
            const v = valueEffectScript(script, cf);
            expect(v.points).toBe(0);
        });

        it("a two-sided recoil script (target + self rider) nets near zero", () => {
            // Fire and Brimstone-shaped: N damage to an opponent-resolving
            // target, N damage to the caster — the two legs cancel.
            const script: EffectOp[] = [
                { op: "dealDamage", amount: 4, to: { player: "opponent" } },
                { op: "dealDamage", amount: 4, to: { player: "controller" } },
            ];
            expect(valueEffectScript(script, cf).points).toBe(0);
        });

        // Issue #1548 (regression from #1521) — grounding's CONTEXT-FREE
        // `isSelf` treats EVERY `{ ref }` object as self (the "$source etc."
        // branch), so `dealDamage` naively calling `ctx.isSelf(playerRef,
        // "opponent")` on a BOUND player ref flipped Agonizing Demise's
        // kicked "deals damage equal to that creature's power to the
        // creature's controller" (`{ ref: "$slain.controller" }`) from a
        // positive removal-adjacent burn to a scored self-harm. A bound ref
        // is an opaque/arbitrary player determined at resolution, not
        // literally the caster — it must get the same harmful-by-default
        // sign as `loseLife`/`discard`/`mill` (opponent-directed unless the
        // ref is the literal `"controller"` string).
        it("a bound-ref player (e.g. $slain.controller) burn stays positive, not self-cost", () => {
            const op: EffectOp = {
                op: "dealDamage",
                amount: { ref: "$slain.power" },
                to: { player: { ref: "$slain.controller" } },
            };
            const v = valueOp(op, cf);
            expect(v.points).toBeGreaterThan(0);
            expect(v.tags).not.toContain("self-cost");
        });

        it("the literal controller string still scores as a self-cost (negative)", () => {
            const op: EffectOp = {
                op: "dealDamage",
                amount: 4,
                to: { player: "controller" },
            };
            const v = valueOp(op, cf);
            expect(v.points).toBeLessThan(0);
            expect(v.tags).toContain("self-cost");
        });

        it("the $each iteration ref stays neutral (not routed through the bound-ref harmful default)", () => {
            const op: EffectOp = {
                op: "dealDamage",
                amount: 4,
                to: { player: { ref: "$each" } },
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(0);
        });
    });

    describe("draw (CR 121.1)", () => {
        it("scores a self-draw as card advantage (positive)", () => {
            const op: EffectOp = { op: "draw", player: "controller", count: 2 };
            const v = valueOp(op, cf);
            expect(v.points).toBe(2 * LATENT.cardAdvantage);
            expect(v.tags).toContain("cardAdvantage");
        });

        it("scores an opponent-draw (a downside) negatively", () => {
            const op: EffectOp = { op: "draw", player: "opponent", count: 1 };
            expect(valueOp(op, cf).points).toBe(-LATENT.cardAdvantage);
        });
    });

    describe("gainLife / loseLife (CR 119.3)", () => {
        it("gainLife to self is a positive life swing", () => {
            const op: EffectOp = {
                op: "gainLife",
                player: "controller",
                amount: 3,
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(3 * DEFAULT_EVAL_WEIGHTS.latent.lifeSwing);
            expect(v.tags).toContain("lifeSwing");
        });

        it("loseLife aimed at the opponent is positive (a drain)", () => {
            const op: EffectOp = {
                op: "loseLife",
                player: "opponent",
                amount: 4,
            };
            expect(valueOp(op, cf).points).toBe(
                4 * DEFAULT_EVAL_WEIGHTS.latent.lifeSwing
            );
        });

        it("loseLife the caster pays is a self-cost (negative)", () => {
            const op: EffectOp = {
                op: "loseLife",
                player: "controller",
                amount: 2,
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(-2 * DEFAULT_EVAL_WEIGHTS.latent.lifeSwing);
            expect(v.tags).toContain("self-cost");
        });
    });

    describe("destroy / exile (CR 701.8 / 701.13)", () => {
        it("destroy scores board removal, targeted", () => {
            const op: EffectOp = { op: "destroy", target: { target: 0 } };
            const v = valueOp(op, cf);
            expect(v.points).toBe(LATENT.boardRemoval);
            expect(v.tags).toEqual(
                expect.arrayContaining(["boardRemoval", "targeted"])
            );
        });

        it("exile scores a hair above destroy (no regen/recursion)", () => {
            const exileV = valueOp(
                { op: "exile", target: { target: 0 } },
                cf
            ).points;
            const destroyV = valueOp(
                { op: "destroy", target: { target: 0 } },
                cf
            ).points;
            expect(exileV).toBeGreaterThan(destroyV);
        });
    });

    describe("temporary exile — a delayed return to the battlefield (CR 603.7a)", () => {
        // "Exile another target permanent. Return that card to the battlefield
        // under its owner's control at the beginning of the next end step."
        const flicker: EffectOp[] = [
            { op: "exile", target: { target: 0 }, bind: "$c" },
            {
                op: "delayedTrigger",
                timing: "next-end-step",
                oracleText: "Return that card to the battlefield.",
                capture: { $c: { ref: "$c" } },
                effects: [
                    {
                        op: "moveZone",
                        target: { ref: "$c" },
                        from: "exile",
                        to: "battlefield",
                    },
                ],
            },
        ];

        it("prices the exile as a bounce's tempo, never as removal plus a reanimation", () => {
            const v = valueEffectScript(flicker, cf);
            expect(v.points).toBe(LATENT.tempo);
            expect(v.tags).not.toContain("boardRemoval");
            expect(v.tags).not.toContain("recursion");
        });

        it("keeps the removal price when the delayed trigger returns nothing", () => {
            const exileThenDraw: EffectOp[] = [
                flicker[0]!,
                {
                    op: "delayedTrigger",
                    timing: "next-end-step",
                    oracleText: "Draw a card.",
                    effects: [{ op: "draw", player: "controller", count: 1 }],
                },
            ];
            const exileOnly = valueOp(flicker[0]!, cf).points;
            const draw = valueOp(
                { op: "draw", player: "controller", count: 1 },
                cf
            ).points;
            expect(valueEffectScript(exileThenDraw, cf).points).toBe(
                exileOnly + draw
            );
        });
    });

    describe("a blink of the controller's own chosen permanents (CR 603.7a)", () => {
        // "Exile any number of other nonland permanents you own and control.
        // Return those cards to the battlefield at the beginning of the next
        // end step."
        const pick: EffectOp = {
            op: "choice",
            kind: "choose-permanents",
            player: "controller",
            zone: "battlefield",
            filter: { excludeType: "Land", excludeSource: true },
            count: { min: 0, max: Number.MAX_SAFE_INTEGER },
            prompt: "Exile any number of other nonland permanents.",
            bind: "$picked",
        };
        const exileEach: EffectOp = {
            op: "forEach",
            select: { set: "bound", ref: "$picked" },
            effects: [{ op: "exile", target: { ref: "$each" } }],
        };
        const returnAll: EffectOp = {
            op: "delayedTrigger",
            timing: "next-end-step",
            oracleText: "Return those cards to the battlefield.",
            capture: { $c: { select: { set: "bound", ref: "$picked" } } },
            effects: [
                {
                    op: "forEach",
                    select: { set: "bound", ref: "$c" },
                    simultaneous: true,
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            from: "exile",
                            to: "battlefield",
                        },
                    ],
                },
            ],
        };

        it("reads nothing: the board it exiles comes back, neither removal nor reanimation", () => {
            const v = valueEffectScript([pick, exileEach, returnAll], cf);
            expect(v.points).toBe(0);
            expect(v.tags).not.toContain("boardRemoval");
            expect(v.tags).not.toContain("recursion");
        });

        it("keeps the exile's price when the delayed trigger returns nothing", () => {
            const drawLater: EffectOp = {
                op: "delayedTrigger",
                timing: "next-end-step",
                oracleText: "Draw a card.",
                effects: [{ op: "draw", player: "controller", count: 1 }],
            };
            const exileOnly = valueEffectScript([pick, exileEach], cf).points;
            expect(exileOnly).toBeGreaterThan(0);
            const draw = valueOp(
                { op: "draw", player: "controller", count: 1 },
                cf
            ).points;
            expect(
                valueEffectScript([pick, exileEach, drawLater], cf).points
            ).toBe(exileOnly + draw);
        });
    });

    describe("counter (CR 701.6a)", () => {
        it("scores disruption, targeted", () => {
            const v = valueOp({ op: "counter", target: { target: 0 } }, cf);
            expect(v.points).toBe(LATENT.disruption);
            expect(v.tags).toEqual(
                expect.arrayContaining(["disruption", "targeted"])
            );
        });
    });

    describe("mayPay (CR 117.3a)", () => {
        it("is neutral — its consequence lives in the following `if`", () => {
            const op: EffectOp = {
                op: "mayPay",
                player: "controller",
                cost: { life: 2 },
                prompt: "Pay 2 life?",
                bind: "$paid",
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(0);
            expect(v.tags).toEqual([]);
        });
    });

    describe("sacrifice (CR 701.21)", () => {
        // Issue #3292 — the bare-picks case is SPLIT by chooser rather than
        // pinned at one value: which sign it carries depends on who picks the
        // permanents, and the walk-local `ScriptScope` is what tells the
        // valuer. Both halves assert; the unattributed case below is the
        // fail-open floor that keeps this from ever going silently negative.
        const choose = (player: EffectPlayerRef, bind: string): EffectOp => ({
            op: "choice",
            kind: "choose-permanents",
            player,
            zone: "battlefield",
            filter: { type: "Creature" },
            count: 1,
            prompt: "Choose a creature to sacrifice.",
            bind,
        });
        const sacPicks = (ref: string): EffectOp => ({
            op: "sacrifice",
            permanents: { ref },
        });

        it("a picks-set sacrifice the CONTROLLER chose is a cost (self-cost)", () => {
            const v = valueEffectScript(
                [choose("controller", "$picked"), sacPicks("$picked")],
                cf
            );
            expect(v.points).toBe(-40);
            expect(v.tags).toEqual(
                expect.arrayContaining(["boardRemoval", "self-cost"])
            );
        });

        it("a picks-set sacrifice an OPPONENT chose stays an edict", () => {
            const v = valueEffectScript(
                [choose("opponent", "$sac"), sacPicks("$sac")],
                cf
            );
            expect(v.points).toBe(EDICT);
            expect(v.tags).toContain("boardRemoval");
            expect(v.tags).not.toContain("self-cost");
        });

        // The chooser shapes the walk cannot attribute BY NAME to the
        // controller — an announced player slot, `{ controllerOf }`, and the
        // symmetric `{ ref: "$each" }` / `{ ref: "$event.…" }` forms — all keep
        // the edict value. `ctx.isSelf` would answer "self" for the two `{ ref }`
        // shapes context-free, which is exactly why the attribution is a literal
        // `"controller"` test instead.
        it.each<[string, EffectPlayerRef]>([
            ["an announced target player", { target: 0 }],
            ["`{ controllerOf }`", { controllerOf: { target: 0 } }],
            ["the `$each` symmetric shape", { ref: "$each" }],
            ["an event-derived player", { ref: "$event.activePlayerId" }],
        ])(
            "a picks-set sacrifice chosen by %s stays an edict",
            (_label, player) => {
                const v = valueEffectScript(
                    [choose(player, "$sac"), sacPicks("$sac")],
                    cf
                );
                expect(v.points).toBe(EDICT);
                expect(v.tags).not.toContain("self-cost");
            }
        );

        it("an UNATTRIBUTED bare picks ref keeps the edict value", () => {
            // No binding Op in the walk at all — the fail-open floor. A slice
            // that made this negative would price every un-walked edict as the
            // caster's own cost.
            const v = valueOp(sacPicks("$picked"), cf);
            expect(v.points).toBe(EDICT);
            expect(v.tags).toContain("boardRemoval");
            expect(v.tags).not.toContain("self-cost");
        });

        it("the attribution survives an `if` branch (Flash's shape)", () => {
            // `choice` at the top level, `sacrifice` inside `if.then` — the
            // SHAPE Flash ships (its own pick is a `choose-hand-card` over
            // `zone: "hand"`, which the walker reads no differently: it keys
            // on the chooser and the binding name, never on the kind or the
            // zone), and the one the bot was casting for nothing.
            const v = valueEffectScript(
                [
                    choose("controller", "$picked"),
                    {
                        op: "if",
                        predicate: { not: { binding: "$paid" } },
                        then: [sacPicks("$picked")],
                    },
                ],
                cf
            );
            expect(v.points).toBe(-40);
            expect(v.tags).toContain("self-cost");
        });

        it("the attribution holds inside a delayed-trigger body", () => {
            const v = valueEffectScript(
                [
                    {
                        op: "delayedTrigger",
                        timing: "next-end-step",
                        oracleText:
                            "At the beginning of the next end step, sacrifice it.",
                        effects: [
                            choose("controller", "$picked"),
                            sacPicks("$picked"),
                        ],
                    },
                ],
                cf
            );
            expect(v.points).toBe(-40);
            expect(v.tags).toContain("self-cost");
        });

        it("the attribution holds inside a reflexive-trigger body", () => {
            const v = valueEffectScript(
                [
                    {
                        op: "reflexiveTrigger",
                        oracleText: "When you do, sacrifice a creature.",
                        effects: [
                            choose("controller", "$picked"),
                            sacPicks("$picked"),
                        ],
                    },
                ],
                cf
            );
            expect(v.points).toBe(-40);
            expect(v.tags).toContain("self-cost");
        });

        // PR #3298 review — the picks twin of issue #1964's `$source` aliasing:
        // a capture whose SOURCE is an attributed picks ref carries the
        // attribution into the body under its new name. Without it the same
        // mis-sign survives one level down.
        it("a capture that ALIASES an attributed pick carries it into the body", () => {
            const v = valueEffectScript(
                [
                    choose("controller", "$picked"),
                    {
                        op: "reflexiveTrigger",
                        oracleText: "When you do, sacrifice it.",
                        capture: { $s: { ref: "$picked" } },
                        effects: [sacPicks("$s")],
                    },
                ],
                cf
            );
            expect(v.points).toBe(-40);
            expect(v.tags).toContain("self-cost");
        });

        it("a capture aliasing an UNATTRIBUTED name carries nothing", () => {
            const v = valueEffectScript(
                [
                    choose("opponent", "$picked"),
                    {
                        op: "reflexiveTrigger",
                        oracleText: "When you do, sacrifice it.",
                        capture: { $s: { ref: "$picked" } },
                        effects: [sacPicks("$s")],
                    },
                ],
                cf
            );
            expect(v.points).toBe(EDICT);
            expect(v.tags).not.toContain("self-cost");
        });

        // PR #3298 review — the chooser alone does not say WHOSE permanents
        // the pick ranges over. Both fields keep the edict value rather than
        // guessing; no shipped card sets either on a controller-chosen
        // sacrifice, so these are latent guards.
        it("a controller-chosen pick over ANOTHER player's zone stays an edict", () => {
            const pick = choose("controller", "$sac") as Extract<
                EffectOp,
                { op: "choice" }
            >;
            const v = valueEffectScript(
                [{ ...pick, zoneOwnerId: "opponent" }, sacPicks("$sac")],
                cf
            );
            expect(v.points).toBe(EDICT);
            expect(v.tags).not.toContain("self-cost");
        });

        it("a controller-chosen pick over a NAMED candidate set stays an edict", () => {
            const pick = choose("controller", "$sac") as Extract<
                EffectOp,
                { op: "choice" }
            >;
            const v = valueEffectScript(
                [{ ...pick, candidates: [{ target: 0 }] }, sacPicks("$sac")],
                cf
            );
            expect(v.points).toBe(EDICT);
            expect(v.tags).not.toContain("self-cost");
        });

        it("a delayed body does NOT inherit an outer same-named binding", () => {
            // CR 603.7 / `cards/types.ts` — `capture` keys are the body's ONLY
            // initial bindings, so an outer `$picked` says nothing about the
            // body's. Inheriting it would sign an unrelated edict as a cost.
            const v = valueEffectScript(
                [
                    choose("controller", "$picked"),
                    {
                        op: "delayedTrigger",
                        timing: "next-end-step",
                        oracleText:
                            "At the beginning of the next end step, sacrifice.",
                        effects: [sacPicks("$picked")],
                    },
                ],
                cf
            );
            expect(v.points).toBe(EDICT);
            expect(v.tags).not.toContain("self-cost");
        });

        it("a self/target sacrifice is a cost (negative, self-cost)", () => {
            const op: EffectOp = {
                op: "sacrifice",
                target: { ref: "$source" },
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(-40);
            expect(v.tags).toContain("self-cost");
        });

        // Issue #1521 — an ANNOUNCED target slot (as opposed to a `$source`/
        // snapshot-bound ref) is a legal target chosen at cast/activation
        // time — the target requirement may allow an opponent's permanent —
        // so it reads as removal, not the caster's own cost.
        it("an announced-target sacrifice is positive removal, not a cost", () => {
            const op: EffectOp = {
                op: "sacrifice",
                target: { target: 0 },
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(EDICT);
            expect(v.tags).toEqual(
                expect.arrayContaining(["boardRemoval", "targeted"])
            );
            expect(v.tags).not.toContain("self-cost");
        });
    });

    describe("divideIntoPiles (ADR 0053)", () => {
        const pileScript = (): {
            chosenEffect: EffectOp[];
            otherEffect: EffectOp[];
        } => ({
            chosenEffect: [
                { op: "gainLife", player: "controller", amount: 10 },
            ],
            otherEffect: [{ op: "gainLife", player: "controller", amount: 2 }],
        });

        it("values the BEST pile when the chooser is the caster (self)", () => {
            const { chosenEffect, otherEffect } = pileScript();
            const op: EffectOp = {
                op: "divideIntoPiles",
                objects: { set: "library-top", player: "controller", count: 4 },
                divider: "opponent",
                chooser: "controller",
                dividePrompt: "Divide",
                pickPrompt: "Pick",
                chosenBind: "$chosen",
                otherBind: "$other",
                chosenEffect,
                otherEffect,
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(10 * DEFAULT_EVAL_WEIGHTS.latent.lifeSwing); // max(10, 2) units
        });

        it("values the WORST pile (≈ min) when the chooser is the opponent", () => {
            const { chosenEffect, otherEffect } = pileScript();
            const op: EffectOp = {
                op: "divideIntoPiles",
                objects: {
                    set: "permanents",
                    zone: "battlefield",
                    controller: "controller",
                },
                divider: "controller",
                chooser: "opponent",
                dividePrompt: "Divide",
                pickPrompt: "Pick",
                chosenBind: "$chosen",
                otherBind: "$other",
                chosenEffect,
                otherEffect,
            };
            const v = valueOp(op, cf);
            const chosen = valueEffectScript(chosenEffect, cf).points;
            const other = valueEffectScript(otherEffect, cf).points;
            expect(v.points).toBe(Math.min(chosen, other));
            expect(v.points).toBe(2 * DEFAULT_EVAL_WEIGHTS.latent.lifeSwing); // min(10, 2) units
            expect(v.points).toBeLessThanOrEqual((chosen + other) / 2);
        });
    });

    describe("moveZone (CR 400.7)", () => {
        it("reanimation (→ battlefield) is high-value recursion", () => {
            const op: EffectOp = {
                op: "moveZone",
                target: { target: 0 },
                to: "battlefield",
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(LATENT.recursion);
            expect(v.tags).toContain("recursion");
        });

        it("bounce/regrowth (→ hand) is a positive tempo/advantage swing", () => {
            const op: EffectOp = {
                op: "moveZone",
                target: { target: 0 },
                to: "hand",
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(LATENT.tempo);
            expect(v.tags).toEqual(
                expect.arrayContaining(["tempo", "targeted"])
            );
        });

        // Issue #1964 — a BARE ref selector naming the ability's own
        // BATTLEFIELD source (`$source`) is a self-bounce: a COST, the exact
        // mirror of the `HAND_RETURN_VALUE` bounce/regrowth benefit, not that
        // benefit itself. Narrower than "not an announced target" (compare
        // the case immediately above, which IS an announced target and stays
        // positive) — see the two guard cases right after this one.
        it("a $source-targeted hand-return is a self-bounce COST, not a benefit", () => {
            const op: EffectOp = {
                op: "moveZone",
                target: { ref: "$source" },
                to: "hand",
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(-LATENT.tempo);
            expect(v.tags).toContain("self-cost");
            expect(v.tags).not.toContain("targeted");
        });

        // A `delayedTrigger` capture that aliases a bound name FROM `$source`
        // (Dash's own shape: `capture: { $self: { ref: "$source" } }`, then a
        // nested `{ ref: "$self" }`) must be seen through by the self-cost
        // check inside the recursion — a valuer that only recognized the
        // literal string `"$source"` would never fire on this, which is
        // exactly how the bug survived undetected.
        it("sees through a delayedTrigger capture alias to $source (Dash's shape)", () => {
            const op: EffectOp = {
                op: "delayedTrigger",
                timing: "next-end-step",
                oracleText: "Return this creature to its owner's hand.",
                capture: { $self: { ref: "$source" } },
                effects: [
                    { op: "moveZone", target: { ref: "$self" }, to: "hand" },
                ],
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(-LATENT.tempo);
            expect(v.tags).toContain("self-cost");
        });

        // CR 603.7a / 603.10a (issue #10821) — a leave-watch whose body only
        // returns the object it watches puts back the board the evaluation
        // already scores as standing: worth nothing, however many zones it
        // returns from. The same return at a phase boundary is certain and
        // keeps its price.
        it("prices a leave-watch that only returns the watched object at nothing", () => {
            const returnIt = (
                timing: "leaves-battlefield-indefinite" | "next-end-step"
            ): EffectOp => ({
                op: "delayedTrigger",
                timing,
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
                        controller: "controller",
                    },
                    {
                        op: "moveZone",
                        target: { ref: "$land" },
                        from: "exile",
                        to: "battlefield",
                        tapped: true,
                        controller: "controller",
                    },
                ],
            });
            expect(
                valueOp(returnIt("leaves-battlefield-indefinite"), cf).points
            ).toBe(0);
            expect(
                valueOp(returnIt("next-end-step"), cf).points
            ).toBeGreaterThan(0);
        });

        // CR 603.7a — "Sacrifice it when you lose control of this creature":
        // the watch fires only on a steal or the source leaving, an event no
        // static reading can foresee, so the linked sacrifice is not charged
        // to the return it rides on. The same sacrifice at a phase boundary is
        // certain and keeps its cost.
        it("prices a control-lost watch at nothing", () => {
            const sacrificeOnLoss = (
                timing: "control-lost" | "next-end-step"
            ): EffectOp =>
                ({
                    op: "delayedTrigger",
                    timing,
                    oracleText:
                        "Sacrifice it when you lose control of this creature.",
                    ...(timing === "control-lost"
                        ? { watch: { ref: "$self" } }
                        : {}),
                    capture: { $returned: { ref: "$returned" } },
                    effects: [
                        { op: "sacrifice", target: { ref: "$returned" } },
                    ],
                }) as EffectOp;
            expect(valueOp(sacrificeOnLoss("control-lost"), cf).points).toBe(0);
            expect(
                valueOp(sacrificeOnLoss("next-end-step"), cf).points
            ).not.toBe(0);
        });

        // The coarse-catch-all failure mode this fix must NOT reproduce: a
        // ref that is NOT the ability's own source (here, a `choice`-bound
        // picks ref) stays priced as the ordinary bounce/regrowth benefit.
        it("does NOT charge a self-cost for a ref that is not the ability's own source", () => {
            const op: EffectOp = {
                op: "moveZone",
                target: { ref: "$picked" },
                to: "hand",
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(LATENT.tempo);
            expect(v.tags).not.toContain("self-cost");
        });

        // CR 404.3 (issue #1967) — the positional graveyard shape. It carries
        // a `target`, but not an ANNOUNCED one: without explicit handling the
        // guard `!("target" in op)` would still let it through, while a
        // future tightening of that guard would silently valuate Shallow
        // Grave / Corpse Dance at 0 and make the bot never cast them.
        it("the positional graveyard shape valuates as reanimation, and is NOT tagged targeted", () => {
            const op: EffectOp = {
                op: "moveZone",
                target: {
                    zone: "graveyard",
                    position: "top",
                    player: "controller",
                    filter: { type: "Creature" },
                },
                to: "battlefield",
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(LATENT.recursion);
            expect(v.tags).toContain("recursion");
            expect(v.tags).not.toContain("targeted");
        });
    });

    describe("createToken (CR 111 / 707.2)", () => {
        it("values a creature token by its (discounted) body × count", () => {
            const op: EffectOp = {
                op: "createToken",
                token: {
                    name: "Bear",
                    types: ["Creature"],
                    power: 2,
                    toughness: 2,
                },
                controller: "controller",
            };
            const v = valueOp(op, cf);
            // 0.85 × creatureValueRaw(2,2,[]) = 0.85 × (100+30+28) = 134.3
            expect(v.points).toBeCloseTo(
                158 * DEFAULT_EVAL_WEIGHTS.latent.tokens,
                1
            );
            expect(v.tags).toContain("tokens");
        });

        it("scales with count and flags board-scaling on a variable count", () => {
            const op: EffectOp = {
                op: "createToken",
                token: {
                    name: "Goblin",
                    types: ["Creature"],
                    power: 1,
                    toughness: 1,
                },
                controller: "controller",
                count: { X: true },
            };
            const v = valueOp(op, cf);
            expect(v.tags).toContain("board-scaling");
            expect(v.points).toBeGreaterThan(0);
        });

        // CR 111.2 — the token is its creator's board: one made by the
        // controller of the object the script answers (Strix Serenade's
        // "Its controller creates a 2/2 Bird") or by an opponent prices as
        // the caster's loss, the exact negative of the caster's own token.
        it("signs a token created under another player as the caster's loss (CR 111.2)", () => {
            const token = {
                name: "Bird",
                types: ["Creature" as const],
                power: 2,
                toughness: 2,
                staticAbilities: ["flying"],
            };
            const own = valueOp(
                { op: "createToken", token, controller: "controller" },
                cf
            ).points;
            expect(own).toBeGreaterThan(0);
            for (const controller of [
                { controllerOf: { target: 0 } },
                "opponent" as const,
            ]) {
                const theirs = valueOp(
                    { op: "createToken", token, controller },
                    cf
                ).points;
                expect(theirs).toBeCloseTo(-own, 6);
            }
        });
    });

    describe("addMana (CR 106.1)", () => {
        it("prices fixed pips as ramp, one unit per mana", () => {
            const v = valueOp({ op: "addMana", mana: { B: 3 } }, cf);
            expect(v.points).toBe(3 * LATENT.ramp);
            expect(v.tags).toEqual(["ramp"]);
        });

        it("reads a computed amount through the grounding, not as zero", () => {
            const op: EffectOp = {
                op: "addMana",
                mana: { U: { X: true } },
            };
            const ctx = contextAwareGrounding({
                resolveValue: () => 4,
                resolveIsSelf: () => true,
                resolveForEachCount: () => 1,
            });
            const v = valueOp(op, ctx);
            expect(v.points).toBe(4 * LATENT.ramp);
            expect(v.tags).not.toContain("board-scaling");
        });

        it("flags a computed amount board-scaling with a floor value (card in hand)", () => {
            const v = valueOp(
                {
                    op: "addMana",
                    mana: {
                        U: {
                            count: {
                                zone: "battlefield",
                                controller: "opponent",
                                filter: { subtype: "Island" },
                            },
                        },
                    },
                },
                cf
            );
            expect(v.tags).toEqual(
                expect.arrayContaining(["ramp", "board-scaling"])
            );
            expect(v.points).toBeGreaterThan(0);
        });
    });

    describe("pump (CR 613.4c)", () => {
        it("a positive pump loads the `pump` feature", () => {
            const op: EffectOp = {
                op: "pump",
                target: { target: 0 },
                power: 3,
                toughness: 3,
                duration: { phase: "end-of-turn" },
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(6 * DEFAULT_EVAL_WEIGHTS.latent.pump); // (3+3) units
            expect(v.tags).toContain("pump");
        });

        it("a negative pump (shrink) loads `boardRemoval`, magnitude positive", () => {
            const op: EffectOp = {
                op: "pump",
                target: { target: 0 },
                power: -2,
                toughness: -2,
                duration: { phase: "end-of-turn" },
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(4 * DEFAULT_EVAL_WEIGHTS.latent.pump); // |−4| units
            expect(v.tags).toContain("boardRemoval");
        });
    });

    describe("counters (CR 122)", () => {
        it("adding +1/+1 counters loads `pump`", () => {
            const op: EffectOp = {
                op: "counters",
                action: "add",
                counter: "+1/+1",
                target: { target: 0 },
                count: 2,
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(4 * DEFAULT_EVAL_WEIGHTS.latent.pump); // (1+1) × 2 units
            expect(v.tags).toContain("pump");
        });

        it("adding -1/-1 counters loads `boardRemoval`", () => {
            const op: EffectOp = {
                op: "counters",
                action: "add",
                counter: "-1/-1",
                target: { target: 0 },
                count: 1,
            };
            const v = valueOp(op, cf);
            expect(v.tags).toContain("boardRemoval");
            expect(v.points).toBeGreaterThan(0);
        });
    });
});

describe("OP_VALUERS — representative backfilled valuers (issue #1430)", () => {
    describe("extraTurn (CR 500.7) — high value", () => {
        it("scores a large flat tempo swing", () => {
            const op: EffectOp = { op: "extraTurn", player: "controller" };
            const v = valueOp(op, cf);
            expect(v.points).toBe(300);
            expect(v.tags).toContain("tempo");
            // An extra turn must out-score ordinary removal/burn by a wide
            // margin — it is the biggest single-Op swing in the basis.
            expect(v.points).toBeGreaterThan(
                valueOp({ op: "destroy", target: { target: 0 } }, cf).points
            );
        });
    });

    describe("winGame (CR 104.2a) — effectively infinite value", () => {
        it("scores far above every other Op", () => {
            const op: EffectOp = { op: "winGame", player: "controller" };
            const v = valueOp(op, cf);
            expect(v.points).toBe(100000);
            expect(v.points).toBeGreaterThan(
                valueOp({ op: "extraTurn", player: "controller" }, cf).points
            );
        });

        // CR 104.2b — a win gated on a board predicate is left to the search,
        // which resolves the real `if`; the latent reading omits it.
        const gatedWin = (then: EffectOp[]): EffectOp => ({
            op: "if",
            predicate: {
                left: { devotion: { of: "controller", color: "U" } },
                op: "ge",
                right: { count: { zone: "library", controller: "controller" } },
            },
            then,
        });

        it("values a conditional win at nothing", () => {
            const v = valueOp(
                gatedWin([{ op: "winGame", player: "controller" }]),
                cf
            );
            expect(v.points).toBe(0);
        });

        it("keeps the rest of a conditional win's branch", () => {
            const draw: EffectOp = {
                op: "draw",
                player: "controller",
                count: 1,
            };
            const v = valueOp(
                gatedWin([draw, { op: "winGame", player: "controller" }]),
                cf
            );
            expect(v.points).toBe(valueOp(draw, cf).points);
        });
    });

    describe("loseGame (CR 104.3e) — the win sentinel, signed by the loser", () => {
        it("prices the controller's own loss at minus the sentinel, an opponent's at plus", () => {
            expect(
                valueOp({ op: "loseGame", player: "controller" }, cf).points
            ).toBe(-100000);
            expect(
                valueOp({ op: "loseGame", player: "opponent" }, cf).points
            ).toBe(100000);
        });

        // CR 118.12 — the Pact's "If you don't, you lose the game": the loss
        // happens only if the payment is declined, which the search reads off
        // the real `gameOver`; the latent reading must not price the card at
        // minus the sentinel (it would never be cast).
        it("values a loss gated on a declined payment at nothing", () => {
            const pact: EffectOp = {
                op: "delayedTrigger",
                timing: "next-upkeep",
                targetPlayer: "controller",
                oracleText:
                    "At the beginning of your next upkeep, pay {2}{B}. If you don't, you lose the game.",
                effects: [
                    {
                        op: "mayPay",
                        player: "controller",
                        cost: { X: 2, B: 1 },
                        prompt: "Pay {2}{B}?",
                        bind: "$paid",
                    },
                    {
                        op: "if",
                        predicate: { not: { binding: "$paid" } },
                        then: [{ op: "loseGame", player: "controller" }],
                    },
                ],
            };
            expect(valueOp(pact, cf).points).toBe(0);
        });
    });

    describe("mill (CR 701.17) — card-selection/denial", () => {
        it("scores milling the opponent as a small positive denial, scaled by count", () => {
            const op: EffectOp = { op: "mill", player: "opponent", count: 3 };
            const v = valueOp(op, cf);
            expect(v.points).toBe(18); // 3 × 6
            expect(v.tags).toContain("cardAdvantage");
        });

        it("scores self-mill as a small negative (a library-resource cost)", () => {
            const op: EffectOp = { op: "mill", player: "controller", count: 2 };
            expect(valueOp(op, cf).points).toBe(-12); // -(2 × 6)
        });

        it("prices a repeatWhile mill at its expected two passes (issue #7204)", () => {
            const op: EffectOp = {
                op: "mill",
                player: "opponent",
                count: 2,
                repeatWhile: "sharedColor",
            };
            expect(valueOp(op, cf).points).toBe(24); // 2 × 2 passes × 6
        });
    });

    describe("lookDistribute (CR 401.4) — card selection", () => {
        it("scores an impulse-style dig by how many cards land in hand", () => {
            const op: EffectOp = {
                op: "lookDistribute",
                keepTo: "hand",
                player: "controller",
                look: 3,
                take: 2,
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(60); // 2 × 30
            expect(v.tags).toContain("cardAdvantage");
        });

        it("defaults `take` to 1 when omitted", () => {
            const op: EffectOp = {
                op: "lookDistribute",
                keepTo: "hand",
                player: "controller",
                look: 4,
            };
            expect(valueOp(op, cf).points).toBe(30);
        });
    });

    // CR 701.22a scry / CR 701.29a fateseal — the selection is worth what it
    // is to whoever DECIDES the order, so an opponent reordering the caster's
    // library takes away exactly what the caster reordering theirs gives.
    describe("scryReorder (scry CR 701.22a / fateseal CR 701.29a) — signed by who decides", () => {
        const scry: EffectOp = {
            op: "scryReorder",
            player: "controller",
            count: 3,
            destination: "none",
        };
        const fatesealOpp: EffectOp = {
            op: "scryReorder",
            player: { target: 0 },
            chooser: "controller",
            count: 3,
            destination: "none",
        };
        const fatesealedByOpp: EffectOp = {
            op: "scryReorder",
            player: "controller",
            chooser: { target: 0 },
            count: 3,
            destination: "none",
        };

        it("credits the caster's own scry and its fateseal of the opponent", () => {
            expect(valueOp(scry, cf).points).toBeGreaterThan(0);
            expect(valueOp(fatesealOpp, cf).points).toBe(
                valueOp(scry, cf).points
            );
        });

        it("debits the opponent deciding the caster's library, in both grounding modes", () => {
            const aware = contextAwareGrounding({
                resolveValue: () => 3,
                resolveIsSelf: (ref) => ref !== "opponent",
                resolveForEachCount: () => 0,
            });
            for (const ctx of [cf, aware]) {
                expect(valueOp(fatesealedByOpp, ctx).points).toBe(
                    -valueOp(scry, ctx).points
                );
                // A literal opponent chooser names the decider outright,
                // whoever the announced library owner turns out to be.
                const namedOpp: EffectOp = {
                    ...fatesealedByOpp,
                    player: { target: 0 },
                    chooser: "opponent",
                };
                expect(valueOp(namedOpp, ctx).points).toBe(
                    -valueOp(scry, ctx).points
                );
            }
        });

        it("nets a mirrored look-and-reorder of both libraries to nothing", () => {
            expect(
                valueEffectScript([fatesealOpp, fatesealedByOpp], cf).points
            ).toBe(0);
        });
    });

    describe("setColor / nameCard — near-zero enablers", () => {
        it("setColor carries no intrinsic material", () => {
            const op: EffectOp = {
                op: "setColor",
                target: { target: 0 },
                colors: ["U"],
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(0);
            expect(v.tags).toEqual([]);
        });

        it("nameCard carries no intrinsic material", () => {
            const op: EffectOp = {
                op: "nameCard",
                player: "controller",
                prompt: "Name a card",
                bind: "$named",
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(0);
            expect(v.tags).toEqual([]);
        });
    });

    describe("regenerate (CR 701.19) — defensive", () => {
        it("scores a destroy-proof shield, targeted", () => {
            const op: EffectOp = {
                op: "regenerate",
                target: { target: 0 },
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(DEFAULT_EVAL_WEIGHTS.latent.protection);
            expect(v.tags).toEqual(
                expect.arrayContaining(["protection", "targeted"])
            );
        });
    });

    describe("preventDamage (CR 615) — defensive", () => {
        it("`next-n` scales with the prevented amount", () => {
            const op: EffectOp = {
                op: "preventDamage",
                mode: "next-n",
                to: { player: "controller" },
                amount: 3,
                duration: { phase: "end-of-turn" },
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(3 * DEFAULT_EVAL_WEIGHTS.latent.lifeSwing);
            expect(v.tags).toContain("protection");
        });

        it("`all-combat` (Fog) is a flat defensive shield with no amount", () => {
            const op: EffectOp = { op: "preventDamage", mode: "all-combat" };
            const v = valueOp(op, cf);
            // `PROTECTION_COMPLETENESS.flatPrevent` — 7/6 of one unit.
            expect(v.points).toBe(
                (DEFAULT_EVAL_WEIGHTS.latent.protection * 7) / 6
            );
            expect(v.tags).toContain("protection");
        });

        it("`next-from-source` with a CR 615.5 rider is the shield plus the same damage dealt back", () => {
            const bare: EffectOp = {
                op: "preventDamage",
                mode: "next-from-source",
                source: { ref: "$chosen" },
                to: { player: "controller" },
                duration: { phase: "end-of-turn" },
            };
            const rider: EffectOp = {
                ...bare,
                then: { dealPreventedAmountTo: "source-controller" },
            };
            const shield = valueOp(bare, cf).points;
            expect(valueOp(rider, cf).points).toBe(
                shield + (DEFAULT_EVAL_WEIGHTS.latent.damage * 7) / 6
            );
            expect(valueOp(rider, cf).tags).toContain("protection");
        });
    });

    describe("castDuringResolution (CR 608.2f) — issue #1515 backfill", () => {
        it("values a free (Cascade-style) mini-cast above a plain drawn card", () => {
            const op: EffectOp = {
                op: "castDuringResolution",
                card: { ref: "$discarded" },
                player: "controller",
                source: "graveyard",
                free: true,
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(55);
            expect(v.points).toBeGreaterThan(
                valueOp({ op: "draw", player: "controller", count: 1 }, cf)
                    .points // 45 — CARD_VALUE
            );
            expect(v.tags).toEqual(
                expect.arrayContaining(["cardAdvantage", "board-scaling"])
            );
        });

        it("values a pay-the-cost mini-cast lower (the mana cost offsets the card)", () => {
            const op: EffectOp = {
                op: "castDuringResolution",
                player: "controller",
                fromTopOfLibrary: true,
            };
            const v = valueOp(op, cf);
            expect(v.points).toBe(20);
            expect(v.tags).toContain("cardAdvantage");
        });
    });

    describe("createTokenCopy (CR 707.2 + CR 111.1) — issue #1515 backfill", () => {
        it("values a token copy by a representative (discounted) body", () => {
            const op: EffectOp = {
                op: "createTokenCopy",
                source: { target: 0 },
                controller: "controller",
            };
            const v = valueOp(op, cf);
            // 0.85 × creatureValueRaw(2,2,[]) = 0.85 × (100+30+28) = 134.3 —
            // the SAME representative magnitude as createToken's 2/2 example,
            // since the copied body is unknown until runtime.
            expect(v.points).toBeCloseTo(
                158 * DEFAULT_EVAL_WEIGHTS.latent.tokens,
                1
            );
            expect(v.tags).toEqual(
                expect.arrayContaining(["tokens", "board-scaling", "targeted"])
            );
        });

        it("scales with count and stays board-scaling even at a fixed count", () => {
            const op: EffectOp = {
                op: "createTokenCopy",
                source: { ref: "$token" },
                controller: "controller",
                count: 2,
            };
            const v = valueOp(op, cf);
            expect(v.points).toBeCloseTo(
                2 * 158 * DEFAULT_EVAL_WEIGHTS.latent.tokens,
                1
            );
            expect(v.tags).toContain("board-scaling");
            expect(v.tags).not.toContain("targeted"); // a `ref` source, not an announced target
        });

        // CR 707.2's "except its base power and toughness are N/N" (issue
        // #2076) makes the copied BODY known at authoring time, so the
        // representative 2/2 stand-in — which exists only because a runtime
        // source's P/T is unknowable — must not be used. Both directions are
        // pinned: the clause has to be able to move the number DOWN as well as
        // up, which is the whole point for a 1/1 offspring token.
        it("prices a declared `except` body exactly, not through the representative stat", () => {
            const big: EffectOp = {
                op: "createTokenCopy",
                source: { ref: "$source" },
                controller: "controller",
                except: { basePower: 4, baseToughness: 4 },
            };
            // 0.85 × creatureValueRaw(4,4,[]) = 0.85 × (100+60+56) = 183.6.
            expect(valueOp(big, cf).points).toBeCloseTo(
                216 * DEFAULT_EVAL_WEIGHTS.latent.tokens,
                1
            );

            const small: EffectOp = {
                op: "createTokenCopy",
                source: { ref: "$source" },
                controller: "controller",
                except: { basePower: 1, baseToughness: 1 },
            };
            // `tokens` × (100+15+14) — BELOW what the representative 2/2
            // (its body is 158) would have scored, so the bot stops
            // overvaluing a small copy token by roughly a quarter.
            expect(valueOp(small, cf).points).toBeCloseTo(
                129 * DEFAULT_EVAL_WEIGHTS.latent.tokens,
                1
            );
            expect(valueOp(small, cf).points).toBeLessThan(
                158 * DEFAULT_EVAL_WEIGHTS.latent.tokens
            );
        });

        it("falls back to the representative stat when the clause names no body", () => {
            const op: EffectOp = {
                op: "createTokenCopy",
                source: { ref: "$source" },
                controller: "controller",
                // A colour-only exception (Embalm keeps the printed body).
                except: { colors: ["W"] },
            };
            expect(valueOp(op, cf).points).toBeCloseTo(
                158 * DEFAULT_EVAL_WEIGHTS.latent.tokens,
                1
            );
        });
    });

    // Issue #1945 — the SAME `$each` / bound-ref trap `dealDamage` guards
    // against (#1521 / #1548). Both shipped `chooseCategorized` cards are
    // symmetric "each player …" sweepers wrapped in `forEach { set:
    // "players" }` and name the iteration variable `{ ref: "$each" }`. The
    // context-free `isSelf` maps EVERY `{ ref }` object to self, and the
    // walker evaluates a `forEach` body ONCE — so without the guard the
    // caster's own symmetric sweeper scores as pure self-harm and the bot
    // never casts it.
    describe("chooseCategorized (CR 601.2b / 701.9) — issue #1945", () => {
        const eachPlayerSweep: EffectOp = {
            op: "chooseCategorized",
            player: { ref: "$each" },
            zone: "hand",
            categories: [{ label: "White", filter: { color: "W" } }],
            onPicked: "keep",
            sweep: { filter: { excludeType: "Land" }, action: "discard" },
        };
        const eachPlayerBounce: EffectOp = {
            op: "chooseCategorized",
            player: { ref: "$each" },
            zone: "battlefield",
            categories: [{ label: "Plains", filter: { subtype: "Plains" } }],
            onPicked: "returnToHand",
        };

        it("scores an each-player hand sweep NEUTRAL, never a self-cost", () => {
            const v = valueOp(eachPlayerSweep, cf);
            expect(v.points).toBe(0);
            expect(v.tags).not.toContain("self-cost");
        });

        it("scores an each-player battlefield bounce NEUTRAL, never a self-cost", () => {
            const v = valueOp(eachPlayerBounce, cf);
            expect(v.points).toBe(0);
            expect(v.tags).not.toContain("self-cost");
        });

        it("a symmetric each-player script does not net negative (the bot would never cast it)", () => {
            const script: EffectOp[] = [
                {
                    op: "forEach",
                    select: { set: "players" },
                    effects: [eachPlayerSweep],
                },
            ];
            expect(valueEffectScript(script, cf).points).toBe(0);
        });

        it("an opponent-directed sweep stays positive", () => {
            const v = valueOp(
                { ...eachPlayerSweep, player: "opponent" } as EffectOp,
                cf
            );
            expect(v.points).toBeGreaterThan(0);
            expect(v.tags).not.toContain("self-cost");
        });

        it("the LITERAL controller string is the only genuine self-cost", () => {
            const v = valueOp(
                { ...eachPlayerSweep, player: "controller" } as EffectOp,
                cf
            );
            expect(v.points).toBeLessThan(0);
            expect(v.tags).toContain("self-cost");
        });

        it("a BOUND player ref is harmful-by-default (opponent-directed), not self", () => {
            const v = valueOp(
                {
                    ...eachPlayerSweep,
                    player: { ref: "$slain.controller" },
                } as EffectOp,
                cf
            );
            expect(v.points).toBeGreaterThan(0);
            expect(v.tags).not.toContain("self-cost");
        });
    });

    // CR 122.1 — "A counter is a marker placed on an object or player". The
    // `addPlayerCounter` valuer is the ONE place the bot prices a player
    // counter, and both halves of it are silent when wrong: a flipped sign
    // makes the bot hand the opponent a resource (or refuse to poison them),
    // and a zeroed weight makes every player-counter card invisible to trigger
    // ordering and the target priors. `addPlayerCounter` also has no
    // `OP_BENEFICENCE` row (that table is a flat Op -> sign map and the sign
    // here is the KIND's), so a regression falls through to the fail-open
    // `?? "neutral"` default with nothing else to catch it (issue #1969).
    describe("addPlayerCounter (CR 122.1) — kind-dependent sign and weight", () => {
        const counterOp = (
            counter: PlayerCounterKind,
            player: EffectPlayerRef,
            amount: EffectValue
        ): EffectOp => ({ op: "addPlayerCounter", counter, player, amount });

        it("prices each kind at its own non-zero weight per counter", () => {
            // Exact weights, so zeroing PLAYER_COUNTER_WEIGHT.points reds this.
            expect(
                valueOp(counterOp("energy", "controller", 2), cf).points
            ).toBe(12); // 2 x 6
            expect(
                valueOp(counterOp("experience", "controller", 1), cf).points
            ).toBe(14); // 1 x 14
            expect(valueOp(counterOp("poison", "opponent", 3), cf).points).toBe(
                48
            ); // 3 x 16
        });

        it("ranks the kinds: poison > experience > energy, all strictly positive", () => {
            const per = (c: PlayerCounterKind, p: EffectPlayerRef) =>
                valueOp(counterOp(c, p, 1), cf).points;
            expect(per("energy", "controller")).toBeGreaterThan(0);
            expect(per("experience", "controller")).toBeGreaterThan(
                per("energy", "controller")
            );
            expect(per("poison", "opponent")).toBeGreaterThan(
                per("experience", "controller")
            );
        });

        it("tags a gift `ramp` and an attack `lifeSwing`", () => {
            expect(
                valueOp(counterOp("energy", "controller", 1), cf).tags
            ).toContain("ramp");
            expect(
                valueOp(counterOp("experience", "controller", 1), cf).tags
            ).toContain("ramp");
            expect(
                valueOp(counterOp("poison", "opponent", 1), cf).tags
            ).toContain("lifeSwing");
        });

        it("inverts the sign when a gift lands on the opponent (a self-cost)", () => {
            const v = valueOp(counterOp("energy", "opponent", 2), cf);
            expect(v.points).toBe(-12);
            expect(v.tags).toContain("self-cost");
            const x = valueOp(counterOp("experience", "opponent", 1), cf);
            expect(x.points).toBe(-14);
            expect(x.tags).toContain("self-cost");
        });

        it("inverts the sign when poison lands on the CASTER, and never calls it a gift", () => {
            const v = valueOp(counterOp("poison", "controller", 3), cf);
            expect(v.points).toBe(-48);
            // `self-cost` is the gift-on-the-wrong-player tag; a self-inflicted
            // poison counter is priced negative but is not a squandered gift.
            expect(v.tags).not.toContain("self-cost");
        });

        it("defaults an unresolved player slot per kind: gift to the caster, attack to the opponent", () => {
            // Context-free, `{ target }` is unresolved: `gainLife`/`loseLife`
            // mirror — "you get {E}" assumes self, "target player gets N poison
            // counters" assumes the opponent. Both therefore read POSITIVE.
            expect(
                valueOp(counterOp("energy", { target: 0 }, 1), cf).points
            ).toBeGreaterThan(0);
            expect(
                valueOp(counterOp("experience", { target: 0 }, 1), cf).points
            ).toBeGreaterThan(0);
            expect(
                valueOp(counterOp("poison", { target: 0 }, 1), cf).points
            ).toBeGreaterThan(0);
        });

        it("scales with a context-aware X amount and keeps the kind's sign", () => {
            const ctx = contextAwareGrounding({
                resolveValue: () => 4,
                resolveIsSelf: () => true,
                resolveForEachCount: () => 1,
            });
            const gift = valueOp(
                counterOp("experience", { target: 0 }, 1),
                ctx
            );
            expect(gift.points).toBe(56); // 4 x 14, resolved to the caster
            expect(gift.tags).not.toContain("board-scaling");
            // Same resolution, poison: it landed on the CASTER, so it is bad.
            expect(
                valueOp(counterOp("poison", { target: 0 }, 1), ctx).points
            ).toBe(-64); // -(4 x 16)
        });
    });

    // CR 119.7 — the life-gain lock is priced by how long it lasts: the
    // game-long lock (CR 611.2a) denies every later gain, the "this turn" one
    // (CR 514.2, issue #11229) only the gains of one turn — less, never
    // neutral.
    describe("restrictLifeGain — duration-dependent weight (issue #11229)", () => {
        it("prices a this-turn lock below the game-long one, and above zero", () => {
            const gameLong = valueOp(
                { op: "restrictLifeGain", player: "opponent" },
                cf
            );
            const thisTurn = valueOp(
                {
                    op: "restrictLifeGain",
                    player: "opponent",
                    duration: "turn",
                },
                cf
            );
            expect(thisTurn.points).toBeGreaterThan(0);
            expect(thisTurn.points).toBeLessThan(gameLong.points);
            expect(thisTurn.tags).toEqual(["disruption"]);
        });
    });
});

describe("walker — structural constructs (PRD #1423)", () => {
    it("sums a flat script's Op values", () => {
        const script: EffectOp[] = [
            { op: "dealDamage", amount: 2, to: { player: "opponent" } },
            { op: "draw", player: "controller", count: 1 },
        ];
        expect(valueEffectScript(script, cf).points).toBe(
            2 * LATENT.lifeSwing + LATENT.cardAdvantage
        );
    });

    it("`if` takes the effect-happens (`then`) branch", () => {
        const op: EffectOp = {
            op: "if",
            predicate: { left: { X: true }, op: "ge", right: 1 },
            then: [{ op: "destroy", target: { target: 0 } }],
        };
        expect(valueOp(op, cf).points).toBe(LATENT.boardRemoval);
    });

    // issue #4470 — Bot Gap: Squee's Revenge (`chooseNumber` + `coinFlipSeries`
    // + `if you win all the flips` + `draw`) priced its `then` branch as
    // CERTAIN, which put its static hand-value at 2.4x Lightning Bolt's and
    // made the search prefer NEVER casting it over any real line of play.
    describe("coinFlipSeries win-check discount (CR 705.1 / 705.2, issue #4470)", () => {
        // Squee's Revenge's own shape: choose a number, flip that many times
        // (stopping at the first loss), and draw two cards per flip ONLY if
        // every flip was won.
        const squeesRevengeShape: EffectOp[] = [
            {
                op: "chooseNumber",
                player: "controller",
                prompt: "Choose a number.",
                bind: "$n",
            },
            {
                op: "coinFlipSeries",
                count: { ref: "$n" },
                untilLoss: true,
                bindFlips: "$flips",
                bindLosses: "$losses",
            },
            {
                op: "if",
                predicate: { left: { ref: "$losses" }, op: "lt", right: 1 },
                then: [
                    {
                        op: "draw",
                        player: "controller",
                        count: {
                            scaled: { value: { ref: "$flips" }, times: 2 },
                        },
                    },
                ],
            },
        ];

        it("chooseNumber and coinFlipSeries are themselves zero — the consequence is the reader's", () => {
            expect(
                valueOp(
                    {
                        op: "chooseNumber",
                        player: "controller",
                        prompt: "Choose a number.",
                        bind: "$n",
                    },
                    cf
                ).points
            ).toBe(0);
            expect(
                valueOp(
                    {
                        op: "coinFlipSeries",
                        count: { ref: "$n" },
                        untilLoss: true,
                        bindLosses: "$losses",
                    },
                    cf
                ).points
            ).toBe(0);
        });

        it("discounts the win branch by 0.5 ** the representative flip count (context-free)", () => {
            // CF_ASSUMED_REF (2) is the representative magnitude a bare `ref`
            // grounds to context-free, for BOTH `$n` (coinFlipSeries' own
            // `count`) and `$flips` (draw's `count`) — so this reproduces
            // "chose 2, drew 2*2 = 4 cards, at a 0.5**2 = 25% chance".
            const drawnIfWon = 4 * LATENT.cardAdvantage;
            expect(
                valueEffectScript(squeesRevengeShape, cf).points
            ).toBeCloseTo(drawnIfWon * 0.25);
        });

        it("discounts by the grounded flip count (context-aware)", () => {
            // Context-aware resolvers settle a whole `EffectValue` in one call
            // (unlike the context-free closure, which recurses into `scaled`
            // itself) — so this resolves `$n`/`$flips` to the chosen 3 AND
            // the draw's `{ scaled: { value: { ref: "$flips" }, times: 2 } }`
            // in the one shape a real caller's resolver would.
            const ctx = contextAwareGrounding({
                resolveValue: (v) => {
                    if (typeof v === "number") return v;
                    if (typeof v === "object" && v !== null && "scaled" in v) {
                        const inner =
                            typeof v.scaled.value === "object" &&
                            "ref" in v.scaled.value
                                ? 3
                                : (v.scaled.value as number);
                        return inner * v.scaled.times;
                    }
                    if (typeof v === "object" && v !== null && "ref" in v) {
                        return 3; // both $n and $flips resolve to the chosen 3
                    }
                    return 1;
                },
                resolveIsSelf: () => true,
                resolveForEachCount: () => 1,
            });
            const drawnIfWon = 3 * 2 * LATENT.cardAdvantage;
            expect(
                valueEffectScript(squeesRevengeShape, ctx).points
            ).toBeCloseTo(drawnIfWon * 0.5 ** 3);
        });

        it("matches the mirrored comparand order (`1 gt losses`)", () => {
            const script: EffectOp[] = [
                {
                    op: "coinFlipSeries",
                    count: 2,
                    untilLoss: true,
                    bindLosses: "$losses",
                },
                {
                    op: "if",
                    predicate: { left: 1, op: "gt", right: { ref: "$losses" } },
                    then: [
                        {
                            op: "dealDamage",
                            amount: 3,
                            to: { player: "opponent" },
                        },
                    ],
                },
            ];
            expect(valueEffectScript(script, cf).points).toBeCloseTo(
                3 * LATENT.lifeSwing * 0.25
            );
        });

        it("a losses check that ISN'T a zero-losses shape keeps the then branch uncertain-discount-free", () => {
            // `losses < 2` does not mean "won every flip" (`untilLoss` caps
            // losses at 1 anyway) — the matcher must not fire on a comparand
            // it does not recognize as the CR 705.2 all-wins shape.
            const script: EffectOp[] = [
                {
                    op: "coinFlipSeries",
                    count: 2,
                    untilLoss: true,
                    bindLosses: "$losses",
                },
                {
                    op: "if",
                    predicate: { left: { ref: "$losses" }, op: "lt", right: 2 },
                    then: [
                        {
                            op: "dealDamage",
                            amount: 3,
                            to: { player: "opponent" },
                        },
                    ],
                },
            ];
            expect(valueEffectScript(script, cf).points).toBe(
                3 * LATENT.lifeSwing
            );
        });
    });

    it("`forEach` values the body once and flags board-scaling (context-free)", () => {
        const op: EffectOp = {
            op: "forEach",
            select: { set: "permanents", zone: "battlefield" },
            effects: [{ op: "dealDamage", amount: 1, to: { ref: "$each" } }],
        };
        const v = valueOp(op, cf);
        expect(v.points).toBe(LATENT.damage); // 1 member × 1 damage
        expect(v.tags).toContain("board-scaling");
    });

    it("`forEach` multiplies by the real member count (context-aware)", () => {
        const op: EffectOp = {
            op: "forEach",
            select: { set: "permanents", zone: "battlefield" },
            effects: [{ op: "dealDamage", amount: 1, to: { ref: "$each" } }],
        };
        const ctx = contextAwareGrounding({
            resolveValue: (v) => (typeof v === "number" ? v : 1),
            resolveIsSelf: () => false,
            resolveForEachCount: () => 4,
        });
        expect(valueOp(op, ctx).points).toBe(4 * LATENT.damage);
    });

    it("`optionChoice` is worth its best mode", () => {
        const op: EffectOp = {
            op: "optionChoice",
            prompt: "Choose one",
            modes: [
                {
                    label: "gain",
                    effects: [
                        { op: "gainLife", player: "controller", amount: 2 },
                    ],
                },
                {
                    label: "kill",
                    effects: [{ op: "destroy", target: { target: 0 } }],
                },
            ],
        };
        expect(valueOp(op, cf).points).toBe(LATENT.boardRemoval);
    });

    it("`coinFlip` is the expected value of its branches", () => {
        const op: EffectOp = {
            op: "coinFlip",
            player: "controller",
            win: {
                consequence: "deal 4",
                effects: [
                    { op: "dealDamage", amount: 4, to: { player: "opponent" } },
                ],
            },
            loss: { consequence: "nothing", effects: [] },
        };
        expect(valueOp(op, cf).points).toBe((4 * LATENT.lifeSwing + 0) / 2);
    });

    it("an Op with no valuer contributes nothing (defensive default)", () => {
        // The backfill allowlist is empty (issue #1430) — every implemented
        // Op now has a valuer. This asserts the walker's own fallback for a
        // (hypothetical) Op name absent from `OP_VALUERS` never throws or
        // fabricates a value; it's a not-yet-registered name, never a real
        // catalogue Op.
        const op = {
            op: "notARealOp",
            player: "opponent",
        } as unknown as EffectOp;
        expect(valueOp(op, cf).points).toBe(0);
    });
});

describe("a watch that only blinks the creature it watches (CR 603.7b, issue #14043)", () => {
    const RETURN: EffectOp = {
        op: "moveZone",
        target: { ref: "$exiled" },
        from: "exile",
        to: "battlefield",
    };
    const EXILE: EffectOp = {
        op: "exile",
        target: { ref: "$event.damageSource" },
        bind: "$exiled",
    };
    const watch = (...then: EffectOp[]): EffectOp => ({
        op: "delayedTrigger",
        timing: "this-turn-watched-creature-deals-combat-damage",
        oracleText: "",
        watch: { target: 0 },
        effects: [
            { op: "mayPay", player: "controller", prompt: "", bind: "$may" },
            { op: "if", predicate: { binding: "$may" }, then },
        ],
    });

    it("is worth nothing: the board it leaves is the one already scored", () => {
        expect(valueEffectScript([watch(EXILE, RETURN)]).points).toBe(0);
    });

    it("a body that does anything else keeps its value", () => {
        const draw: EffectOp = { op: "draw", player: "controller", count: 1 };
        expect(valueEffectScript([watch(draw)]).points).toBeGreaterThan(0);
        expect(
            valueEffectScript([watch(EXILE, RETURN, draw)]).points
        ).toBeGreaterThan(0);
        expect(
            valueEffectScript([
                watch(EXILE, {
                    ...RETURN,
                    target: { ref: "$other" },
                } as EffectOp),
            ]).points
        ).not.toBe(0);
    });
});

describe("counter bindSource rider (CR 701.6a / 113.7a, issue #5044)", () => {
    // Teferi's Response's shape: a counter that binds the countered ability's
    // source, a destroy of that binding, and an unconditional draw. The
    // binding is written only when the countered object is a permanent's
    // ability, so a card in hand cannot promise the destroy.
    const counterOp: EffectOp = {
        op: "counter",
        target: { target: "spell" },
        bindSource: "$source",
    } as unknown as EffectOp;
    const destroyBound: EffectOp = {
        op: "destroy",
        target: { ref: "$source" },
    } as unknown as EffectOp;
    const destroyUnbound: EffectOp = {
        op: "destroy",
        target: { ref: "$other" },
    } as unknown as EffectOp;

    it("halves a destroy that reads the bound source", () => {
        const full = valueOp(destroyBound, cf).points;
        const walked = valueEffectScript([counterOp, destroyBound], cf).points;
        const counterAlone = valueOp(counterOp, cf).points;
        expect(walked).toBeCloseTo(counterAlone + full / 2, 9);
    });

    it("leaves a destroy on any other binding at full price", () => {
        const walked = valueEffectScript(
            [counterOp, destroyUnbound],
            cf
        ).points;
        const counterAlone = valueOp(counterOp, cf).points;
        expect(walked).toBeCloseTo(
            counterAlone + valueOp(destroyUnbound, cf).points,
            9
        );
    });

    it("leaves the same destroy at full price when no counter binds the name", () => {
        expect(valueEffectScript([destroyBound], cf).points).toBe(
            valueOp(destroyBound, cf).points
        );
    });
});

describe("dispatch-table invariants", () => {
    it("every charter Op has a valuer and no structural construct does", () => {
        for (const s of STRUCTURAL_CONSTRUCTS) {
            expect(OP_VALUERS[s as keyof typeof OP_VALUERS]).toBeUndefined();
        }
        const charter = [
            "dealDamage",
            "draw",
            "gainLife",
            "loseLife",
            "destroy",
            "exile",
            "counter",
            "mayPay",
            "sacrifice",
            "moveZone",
            "createToken",
            "pump",
            "counters",
        ] as const;
        for (const op of charter) {
            expect(OP_VALUERS[op]).toBeTypeOf("function");
        }
    });
});
