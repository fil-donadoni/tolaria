// Layer 6 derived from the Continuous Effects Registry (CR 613.1f / 613.7,
// ADR 0082, PRD #2064 S3).
//
// What this file guards is the SHAPE of the migration, not one card's rules
// text: that every ability grant, keyword removal and ability-loss effect is a
// registry entry differing only in EXPIRY, that ordering goes through the S1
// query rather than a per-site `staticSeq` comparison, that a grant's PARAMETER
// is recomputed per read instead of frozen into a string at materialisation
// time, and that the one channel none of the pre-registry channels could be —
// source-independent AND condition-gated at once — now exists.
//
// The CR 613.7 timestamp regressions of #1715 (Gravity Sphere -> Flight,
// Humility -> Fire Whip) stay where they were written, unedited:
// `staticEffectRefresh.test.ts` and `identitySwap.test.ts`.
import { describe, it, expect } from "vitest";
import {
    beginApplyingStaticEffects,
    buildSpellContext,
    recomputeContinuousEffects,
    payRemoveCounterCost,
    removePermanentTo,
    stopApplyingStaticEffects,
    type CardInstanceState,
    type GameState,
} from "../state";
import {
    LAYER_6_STATIC_EFFECT_KINDS,
    deriveLayer6,
    ensureLayer6Base,
    deriveLayer6Board,
    recomposeLayer6ForInstance,
    syncLayer6,
} from "../layer6";
import { declaresLayer6StaticEffect } from "../../cards/registry";
import { getDefinition } from "../../cards";
import {
    continuousEffectsInLayer,
    outrankedBy,
    renderKeyword,
    type ContinuousEffect,
} from "../continuousEffects";
import { getEffectiveActivatedAbilities } from "../activatedAbilities";
import { finalizeCleanup, untapStep } from "../phases";
import { compactState, expandState } from "../serialize";
import { withTemporaryDefinition } from "../../cards";
import { withTemporaryEmblemDefinition } from "../../cards/emblems";
import type {
    CardDefinition,
    PermanentView,
    StaticEffect,
    StaticEffectContext,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { gravitySphere } from "../../cards/sets/leg/red.cards";
import { titaniasSong } from "../../cards/sets/atq/green.cards";
import { ashnodsBattleGear } from "../../cards/sets/atq/colorless.cards";
import { dreadWight } from "../../cards/sets/ice/black.cards";
import {
    PHASE_EVENT_EOC,
    resolveTrigger,
} from "../../cards/sets/ice/__tests__/set.helper";

// Registry seam (ADR 0114): the hand-written modules are retired.
const flight = () => getDefinition("67c7784b-6b79-4268-a714-895c82809aff");

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

// Registry seam (ADR 0114): the hand-written module is retired.
const airElemental = () =>
    getDefinition("69c3b2a3-0daa-4d42-832d-fcdfda6555ea");
const UNTIL_EOT = { phase: "end-of-turn" } as const;

function boardOf(...cards: CardInstanceState[]): GameState {
    return makeState({
        players: [makePlayer("p1", { battlefield: cards }), makePlayer("p2")],
    });
}

function ctxFor(state: GameState) {
    return buildSpellContext(state, pushSpell(state, grizzlyBears().id, "p1"));
}

function count(card: CardInstanceState, keyword: string): number {
    return card.staticAbilities.filter((a) => a === keyword).length;
}

/** The layer-6 entries the derivation builds for `card`, read back through the
 *  same walk production uses. Asserting on EXPIRY here is the point: the three
 *  provenances that used to be three different record shapes on the instance
 *  are one entry type that differs only by this. */
function expiriesOn(
    state: GameState,
    card: CardInstanceState
): ContinuousEffect["expiry"]["kind"][] {
    // `deriveLayer6` returns the composed result, not the entries; the expiry
    // census is taken from what actually applied, which is what a consumer can
    // observe. Kept as a helper so each test below reads one line.
    const seen: ContinuousEffect["expiry"]["kind"][] = [];
    for (const entry of state.continuousEffects ?? []) {
        if (entry.layer !== 6) continue;
        if (
            entry.affected.kind === "instances" &&
            !entry.affected.instanceIds.includes(card.id)
        ) {
            continue;
        }
        seen.push(entry.expiry.kind);
    }
    return seen;
}

describe("layer 6 derives from the registry (CR 613.1f, PRD #2064 S3)", () => {
    describe("the three grant provenances differ only in EXPIRY (CR 611.2)", () => {
        it("a SOURCE grant ends when its source leaves, and nothing revokes it", () => {
            const bear = makeInstance(grizzlyBears().id, { id: "bear" });
            const aura = makeInstance(flight().id, {
                id: "aura",
                attachedTo: "bear",
            });
            const state = boardOf(bear, aura);
            beginApplyingStaticEffects(state, aura);
            expect(count(bear, "flying")).toBe(1);

            removePermanentTo(state, "aura", "graveyard");
            recomputeContinuousEffects(state);
            expect(count(bear, "flying")).toBe(0);
        });

        it("a DURATION grant survives its source leaving and ends at its boundary", () => {
            const bear = makeInstance(grizzlyBears().id, { id: "bear" });
            const state = boardOf(bear);
            const ctx = ctxFor(state);
            ctx.grantStaticAbility(
                { type: "permanent", id: "bear" },
                "flying",
                UNTIL_EOT
            );
            expect(count(bear, "flying")).toBe(1);

            // The spell that granted it has LEFT — the provenance a board walk
            // cannot reproduce, and the reason the registry exists at all.
            // PRD #2064 S6b: that provenance IS the entry now, not a row the
            // derivation had to synthesise an entry around at every read.
            expect(expiriesOn(state, bear)).toEqual(["duration"]);
            recomputeContinuousEffects(state);
            expect(count(bear, "flying")).toBe(1);
        });

        it("a COUNTER grant is gated on the counter and needs no unapply", () => {
            const bear = makeInstance(grizzlyBears().id, { id: "bear" });
            const state = boardOf(bear);
            const ctx = ctxFor(state);
            ctx.addCounter({ type: "permanent", id: "bear" }, "flying", 1);
            expect(count(bear, "flying")).toBe(1);

            // Take the counter off WITHOUT going through any teardown — the
            // gate is the counter, so the derivation simply stops producing
            // the entry (CR 122.1b). "Revocation is not an operation."
            bear.counters = undefined;
            recomputeContinuousEffects(state);
            expect(count(bear, "flying")).toBe(0);
        });

        it("a keyword REMOVAL splits the same way — source-keyed and duration-keyed", () => {
            const elemental = makeInstance(airElemental().id, { id: "ae" });
            const sphere = makeInstance(gravitySphere().id, { id: "sphere" });
            const state = boardOf(elemental, sphere);

            // Source-keyed: Gravity Sphere, live on the battlefield.
            beginApplyingStaticEffects(state, sphere);
            expect(count(elemental, "flying")).toBe(0);
            removePermanentTo(state, "sphere", "graveyard");
            recomputeContinuousEffects(state);
            expect(count(elemental, "flying")).toBe(1);

            // Duration-keyed: the same removal from a resolved spell.
            const ctx = ctxFor(state);
            ctx.removeStaticAbilities(
                { type: "permanent", id: "ae" },
                (kw) => kw === "flying",
                UNTIL_EOT
            );
            expect(count(elemental, "flying")).toBe(0);
        });
    });

    describe("one continuous effect is one entry-set with one controller (CR 611.2a / 611.2c)", () => {
        it("a multi-keyword strip shares ONE CR 613.7 timestamp", () => {
            // CR 611.2a — `removeStaticAbilities` is ONE continuous effect
            // however many keywords its predicate matched, so its entries share
            // one stamp. Minting per entry spreads them over a range and
            // silently defeats `compareLayer6Entries`' equal-timestamp
            // tie-break, which exists so a grant sharing a stripper's stamp
            // survives it (CR 613.1f, issue #1715).
            const bear = makeInstance(grizzlyBears().id, { id: "multi" });
            bear.staticAbilities = ["flying", "trample", "vigilance"];
            bear.baseStaticAbilities = ["flying", "trample", "vigilance"];
            const state = boardOf(bear);
            ctxFor(state).removeStaticAbilities(
                { type: "permanent", id: "multi" },
                (kw) => kw === "flying" || kw === "trample",
                { phase: "end-of-turn" }
            );

            const stamps = continuousEffectsInLayer(state, 6)
                .filter((e) => e.payload.kind === "keyword-remove")
                .map((e) => e.timestamp);
            expect(stamps).toHaveLength(2);
            expect(new Set(stamps).size).toBe(1);
            expect(count(bear, "flying")).toBe(0);
            expect(count(bear, "trample")).toBe(0);
            expect(count(bear, "vigilance")).toBe(1);
        });

        it("an entry records the ABILITY's controller, not the target's (CR 611.2c)", () => {
            // CR 611.2c fixes the controller of a resolving ability's
            // continuous effect to the ability's controller, at creation. The
            // affected permanent's controller is a different fact and can
            // change afterwards, so a grant aimed at an OPPONENT's creature is
            // where the two come apart. Nothing reads `expiry.controllerId`
            // yet; it is stored provenance, and storing the wrong player is a
            // bug the first duration or end-step that reads it inherits.
            const mine = makeInstance(grizzlyBears().id, { id: "mine" });
            const theirs = makeInstance(grizzlyBears().id, {
                id: "theirs",
                controllerId: "p2",
                ownerId: "p2",
            });
            const state = boardOf(mine, theirs);
            state.players[1].battlefield = [theirs];
            state.players[0].battlefield = [mine];
            const ctx = ctxFor(state); // cast by p1
            ctx.grantStaticAbility(
                { type: "permanent", id: "theirs" },
                "flying",
                { phase: "end-of-turn" }
            );
            ctx.grantStaticAbilityPermanent(
                { type: "permanent", id: "theirs" },
                "trample"
            );

            for (const entry of continuousEffectsInLayer(state, 6)) {
                expect(entry.expiry).toEqual(
                    expect.objectContaining({ controllerId: "p1" })
                );
            }
        });
    });

    describe("ordering goes through the S1 query (CR 613.7)", () => {
        it("`outrankedBy` is STRICT, so an equal timestamp survives", () => {
            // The single comparison every layer-6 site now defers to. #1715 had
            // to harden four sites that each wrote `(a ?? 0) < b` inline.
            expect(outrankedBy(5, 5)).toBe(false);
            expect(outrankedBy(4, 5)).toBe(true);
            expect(outrankedBy(undefined, 5)).toBe(true);
            expect(outrankedBy(5, null)).toBe(false);
        });

        it("a resolving ability's grant carries a real timestamp, so it survives an earlier strip", () => {
            const bear = makeInstance(grizzlyBears().id, { id: "bear" });
            const state = boardOf(bear);
            const ctx = ctxFor(state);
            // Oko's `+1` shape: strip everything, indefinitely.
            ctx.loseAllAbilities({ type: "permanent", id: "bear" });
            // …then a LATER grant (CR 613.7 — Humility, then Fire Whip).
            ctx.grantStaticAbilityPermanent(
                { type: "permanent", id: "bear" },
                "flying"
            );
            expect(count(bear, "flying")).toBe(1);

            // …and a strip AFTER the grant takes it back.
            ctx.loseAllAbilities({ type: "permanent", id: "bear" });
            expect(count(bear, "flying")).toBe(0);
        });
    });

    describe("a grant's PARAMETER is recomputed per read (CR 702.16a)", () => {
        /** A Bear variant whose static ability grants protection from the
         *  colour of the FIRST creature its controller's opponent controls —
         *  a parameter that only a live board read can produce. Under the
         *  pre-registry model the string was rendered once, at materialisation
         *  time, and nothing ever recomputed it. */
        const ADAPTIVE: CardDefinition = {
            ...grizzlyBears(),
            staticEffects: [
                {
                    kind: "keyword-grant",
                    applies: (target: PermanentView, source: PermanentView) =>
                        target.id === source.id,
                    keyword: "protection from red",
                    keywordFor: (
                        _target: PermanentView,
                        source: PermanentView,
                        ctx: StaticEffectContext
                    ) => {
                        void ctx;
                        return source.subtypes.includes("Wizard")
                            ? "protection from blue"
                            : "protection from red";
                    },
                },
            ],
        };

        it("tracks a board change made AFTER the grant, with no re-application", () => {
            withTemporaryDefinition(ADAPTIVE, () => {
                const bear = makeInstance(ADAPTIVE.id, { id: "bear" });
                const state = boardOf(bear);
                beginApplyingStaticEffects(state, bear);
                expect(bear.staticAbilities).toContain("protection from red");

                // A layer-4 subtype change flips what the parameter computes
                // to. NOTHING re-applies the grant — the only thing that runs
                // is the recompute tick, exactly as it would after any board
                // change.
                // PRD #2064 S4 — `subtypes` is layer 4's DERIVED OUTPUT now, so
                // a hand-written change to the object's OWN line goes in the
                // base beside it; a bare assignment is overwritten by the very
                // recompute this test then triggers. Same shape as the
                // `baseStaticAbilities` half S3 introduced.
                bear.subtypes = [...bear.subtypes, "Wizard"];
                bear.baseSubtypes = [...bear.subtypes];
                recomputeContinuousEffects(state);

                expect(bear.staticAbilities).toContain("protection from blue");
                expect(bear.staticAbilities).not.toContain(
                    "protection from red"
                );
            });
        });

        it("renders a STRUCTURED parameter rather than carrying a pre-rendered string", () => {
            // The inline payload half of the same property: an entry created by
            // a resolving ability carries the parameter, and the string every
            // consult site reads is produced from it at read time.
            expect(
                renderKeyword({
                    keyword: "protection",
                    parameter: { kind: "protection", qualities: ["red"] },
                })
            ).toBe("protection from red");
            expect(
                renderKeyword({
                    keyword: "protection",
                    parameter: {
                        kind: "protection",
                        qualities: ["red", "black"],
                    },
                })
            ).toBe("protection from red and from black");
            expect(
                renderKeyword({
                    keyword: "landwalk",
                    parameter: { kind: "landwalk", subtype: "Island" },
                })
            ).toBe("islandwalk");
            expect(
                renderKeyword({
                    keyword: "rampage",
                    parameter: { kind: "count", count: 2 },
                })
            ).toBe("rampage 2");
            // Total: no parameter means the keyword is already the whole thing.
            expect(renderKeyword({ keyword: "flying" })).toBe("flying");
        });
    });

    describe("Dread Wight — source-independent AND condition-gated (CR 611.2c)", () => {
        /** Dread Wight blocks a 5/5 and its end-of-combat trigger resolves, so
         *  the partner carries a paralyzation counter and the two continuous
         *  effects the trigger created. */
        function paralyzed(): {
            state: GameState;
            wight: CardInstanceState;
            victim: CardInstanceState;
        } {
            const wight = makeInstance(dreadWight().id, {
                id: "wight",
                controllerId: "p1",
                ownerId: "p1",
            });
            const victim = makeInstance(grizzlyBears().id, {
                id: "victim",
                controllerId: "p2",
                ownerId: "p2",
            });
            const state = makeState({
                players: [
                    makePlayer("p1", { battlefield: [wight] }),
                    makePlayer("p2", { battlefield: [victim] }),
                ],
                combat: {
                    attackerIds: ["victim"],
                    confirmed: true,
                    blockerAssignments: { victim: ["wight"] },
                    blockedAttackerIds: ["victim"],
                    blockersConfirmed: true,
                },
            });
            beginApplyingStaticEffects(state, wight);
            // The REAL trigger path (`resolveTrigger` pushes the ability onto
            // the stack with its firing event and resolves it), not a hand call
            // into `resolve`: the entries this slice adds are created by the
            // resolution, so a shortcut around it would prove nothing.
            resolveTrigger(
                state,
                wight,
                "dread-wight-end-of-combat",
                PHASE_EVENT_EOC("p1")
            );
            recomputeContinuousEffects(state);
            return { state, wight, victim };
        }

        it("both clauses apply while the counter is there", () => {
            const { victim } = paralyzed();
            expect(victim.counters?.paralyzation).toBe(1);
            expect(victim.staticAbilities).toContain("does-not-untap");
            expect(
                getEffectiveActivatedAbilities(victim).map((g) => g.ability.id)
            ).toContain("dread-wight-remove-paralyzation");
        });

        it("BOTH persist when Dread Wight leaves while the counters remain", () => {
            const { state, victim } = paralyzed();

            removePermanentTo(state, "wight", "graveyard");
            recomputeContinuousEffects(state);

            // The clause the DIVERGENCE marker confessed: the effects were
            // sourced from Dread Wight's own `staticEffects[]`, so both ended
            // with it. CR 611.2c — a continuous effect from a RESOLVING ability
            // does not depend on its source.
            expect(victim.counters?.paralyzation).toBe(1);
            expect(victim.staticAbilities).toContain("does-not-untap");
            expect(
                getEffectiveActivatedAbilities(victim).map((g) => g.ability.id)
            ).toContain("dread-wight-remove-paralyzation");

            // …and the untap lock is honoured by the real untap step, not just
            // present as a string.
            victim.isTapped = true;
            state.activePlayerId = "p2";
            state.priorityPlayerId = "p2";
            untapStep(state);
            expect(victim.isTapped).toBe(true);
        });

        it("BOTH stop the moment the last counter is removed, with Dread Wight gone", () => {
            const { state, victim } = paralyzed();
            removePermanentTo(state, "wight", "graveyard");
            recomputeContinuousEffects(state);

            const ctx = ctxFor(state);
            ctx.removeCounter(
                { type: "permanent", id: "victim" },
                "paralyzation",
                1
            );

            expect(victim.staticAbilities).not.toContain("does-not-untap");
            expect(getEffectiveActivatedAbilities(victim)).toEqual([]);
            // No revoke primitive was called for the untap lock or the granted
            // activation — both are still on the registry and simply no longer
            // apply. The keyword counter's own grant IS taken back
            // (`unapplyKeywordCounterGrant`, PRD #2064 S6b), because CR 613.7c
            // orders it at the moment the counter went on and a re-added
            // counter must sort at ITS moment — so one `counter` entry, not two.
            expect(expiriesOn(state, victim)).toEqual(["counter"]);

            victim.isTapped = true;
            state.activePlayerId = "p2";
            state.priorityPlayerId = "p2";
            untapStep(state);
            expect(victim.isTapped).toBe(false);
        });

        it("wire format: the client sees the lock and the granted ability", () => {
            // The projection strips fat fields, so a GRE-only assertion passes
            // while the client breaks silently. `continuousEffects` is not on
            // the wire until PRD #2064 S5 — which is exactly why the DERIVED
            // `staticAbilities` must still carry the answer.
            const { state, victim } = paralyzed();
            removePermanentTo(state, "wight", "graveyard");
            recomputeContinuousEffects(state);

            const projected = projectPublicState(state, 1, "p2");
            const slim = projected.players[1].battlefield.find(
                (c) => c.id === victim.id
            )!;
            expect(slim.staticAbilities).toContain("does-not-untap");
            expect(
                getEffectiveActivatedAbilities(
                    slim as unknown as CardInstanceState
                ).map((g) => g.ability.id)
            ).toContain("dread-wight-remove-paralyzation");
        });
    });

    describe("no consumer treats a materialised staticAbilities[] as input", () => {
        it("a hand-poisoned staticAbilities is overwritten by the next derivation", () => {
            // The property the whole slice rests on: the field is OUTPUT. A
            // value nothing in the registry accounts for cannot survive a
            // recompute, so no consumer can be reading an authority.
            const bear = makeInstance(grizzlyBears().id, { id: "bear" });
            const state = boardOf(bear);
            recomputeContinuousEffects(state);
            bear.staticAbilities = [...bear.staticAbilities, "flying"];

            recomputeContinuousEffects(state);
            expect(bear.staticAbilities).not.toContain("flying");
        });

        it("the derivation reads the BASE, never its own previous output", () => {
            const elemental = makeInstance(airElemental().id, { id: "ae" });
            const state = boardOf(elemental);
            recomputeContinuousEffects(state);
            expect(elemental.baseStaticAbilities).toEqual(["flying"]);

            // Idempotent over any number of recomputes — a derivation that fed
            // its own output back in would accumulate.
            for (let i = 0; i < 5; i++) recomputeContinuousEffects(state);
            expect(count(elemental, "flying")).toBe(1);
        });

        it("unapplying a source is visible immediately, before the array catches up", () => {
            // `stopApplyingStaticEffects` runs BEFORE the permanent is spliced
            // out of the battlefield, so board presence and "is applying"
            // disagree for exactly that instant.
            const elemental = makeInstance(airElemental().id, { id: "ae" });
            const sphere = makeInstance(gravitySphere().id, { id: "sphere" });
            const state = boardOf(elemental, sphere);
            beginApplyingStaticEffects(state, sphere);
            expect(count(elemental, "flying")).toBe(0);

            stopApplyingStaticEffects(state, sphere);
            expect(count(elemental, "flying")).toBe(1);
        });
    });
});

describe("review round 1 — the holes the derivation opened (PR #3032)", () => {
    describe("the base capture is layer 6's INVERSE, not half of it", () => {
        it("gives back a keyword a SOURCE-derived strip had taken (pre-S3 load)", () => {
            // base = staticAbilities + removals - grants. Subtracting the
            // grants alone captured this Elemental's base as [] and it never
            // flew again, however long after the Sphere died.
            //
            // PRD #2064 S6b-part-2 — the ADDED-BACK term left `captureLayer6Base`
            // with the field it read. It could not be re-derived there: a strip
            // from a LIVE SOURCE is a `predicate`-affected template entry, which
            // no instance-keyed registry read can see, and adding a registry
            // removal back before its composition has run invents a second
            // occurrence. So the term moved to the one moment its precondition
            // provably holds — `expandState`, where the row was written by the
            // old engine at the instant it spliced the keyword.
            const elemental = makeInstance(airElemental().id, { id: "ae" });
            elemental.staticAbilities = [];
            const sphere = makeInstance(gravitySphere().id, { id: "sphere" });
            const compact = compactState(boardOf(elemental, sphere)) as {
                players: { battlefield: Record<string, unknown>[] }[];
            };
            compact.players[0].battlefield[0].removedKeywords = [
                { keyword: "flying", sourceId: "sphere", seq: 1 },
            ];
            const state = expandState(
                compact as unknown as Record<string, unknown>
            );
            const loaded = state.players[0].battlefield[0];

            expect(loaded.baseStaticAbilities).toEqual(["flying"]);
            recomputeContinuousEffects(state);
            expect(count(loaded, "flying")).toBe(0);
            removePermanentTo(state, "sphere", "graveyard");
            recomputeContinuousEffects(state);
            expect(count(loaded, "flying")).toBe(1);
        });

        it("gives back a keyword a continuous ABILITY-LOSS had cleared (pre-S3 load)", () => {
            // The other shape no registry read can reconstruct: an
            // `ability-loss` clears the whole multiset and records no
            // per-keyword removal of its own, so `removedKeywords` was the only
            // account of what it took. Titania's Song strips NONCREATURE
            // ARTIFACTS (CR 613.1f), so the subject is one that prints a
            // keyword.
            const gear = makeInstance(ashnodsBattleGear().id, { id: "gear" });
            gear.staticAbilities = [];
            const song = makeInstance(titaniasSong().id, { id: "song" });
            const compact = compactState(boardOf(gear, song)) as {
                players: { battlefield: Record<string, unknown>[] }[];
            };
            compact.players[0].battlefield[0].removedKeywords = [
                {
                    keyword: "may-choose-not-to-untap",
                    sourceId: "song",
                    seq: 1,
                },
            ];
            compact.players[0].battlefield[0].abilitiesSuppressedBy = [
                { sourceId: "song", seq: 1 },
            ];
            const state = expandState(
                compact as unknown as Record<string, unknown>
            );
            const loaded = state.players[0].battlefield[0];

            expect(loaded.baseStaticAbilities).toEqual([
                "may-choose-not-to-untap",
            ]);
            // Titania's Song is LIVE and declares the `ability-loss`, so the
            // derivation reproduces the strip on its own — the legacy ledger
            // must NOT be seeded, or the strip would outlive its own predicate
            // (the Song makes the Gear a CREATURE, at which point its own
            // `applies` stops matching).
            expect(loaded.abilityLossHolds).toBeUndefined();
            recomputeContinuousEffects(state);
            expect(count(loaded, "may-choose-not-to-untap")).toBe(0);

            removePermanentTo(state, "song", "graveyard");
            recomputeContinuousEffects(state);
            // CR 611.3d (issue #3726) — the Song's own text continues the
            // effect until end of turn, so the departure alone does not give
            // the keyword back: the strip is now a stored duration-scoped
            // entry. The BASE is what this test is about, and it is the base
            // that has to be right on both sides of the boundary.
            expect(count(loaded, "may-choose-not-to-untap")).toBe(0);
            state.phase = "CLEANUP";
            finalizeCleanup(state);
            expect(count(loaded, "may-choose-not-to-untap")).toBe(1);
        });

        it("is a COPY: a base captured with entries live equals the multiset", () => {
            // PRD #2064 S6b-part-2 — `captureLayer6Base` is `[...staticAbilities]`
            // and nothing else, because every arrival without a base leaves an
            // UNCOMPOSED one there. The two shapes an inverse got wrong are both
            // here: a live `keyword-remove` whose composition has not run must
            // not give an occurrence back (a base holding flying twice, so the
            // strip takes one and the Elemental keeps flying), and a live
            // grant-and-strip pair must not eat the PRINTED occurrence.
            const elemental = makeInstance(airElemental().id, { id: "ae" });
            const state = boardOf(elemental);
            state.continuousEffects = [
                {
                    id: "ce-strip",
                    layer: 6,
                    timestamp: 1,
                    characteristicDefining: false,
                    expiry: { kind: "indefinite", controllerId: "p1" },
                    affected: { kind: "instances", instanceIds: ["ae"] },
                    payload: { kind: "keyword-remove", keyword: "flying" },
                } as ContinuousEffect,
            ];

            ensureLayer6Base(elemental);

            expect(elemental.baseStaticAbilities).toEqual(["flying"]);
            recomputeContinuousEffects(state);
            expect(count(elemental, "flying")).toBe(0);
        });

        it("the CR 400.7 departure reset RE-SEATS the base, never clears it", () => {
            // The invariant the formula's precondition rests on (PRD #2064
            // S6b-part-2): a capture is only ever reached with a COMPOSED
            // `staticAbilities`, because every site that rewrites layer 6's
            // input from BELOW sets the base to what it just wrote. Leaving one
            // of them DELETED is how a live continuous strip (Titania's Song,
            // Gravity Sphere) eats a printed keyword permanently: those two are
            // source-provenance, so no registry entry names the permanent and
            // the inverse has nothing to add back.
            const gear = makeInstance(ashnodsBattleGear().id, { id: "gear" });
            const song = makeInstance(titaniasSong().id, { id: "song" });
            const state = boardOf(gear, song);
            beginApplyingStaticEffects(state, song);
            expect(gear.staticAbilities).toEqual([]);

            removePermanentTo(state, "gear", "hand");
            const bounced = state.players[0].hand.find(
                (c) => c?.id === "gear"
            )!;
            expect(bounced.baseStaticAbilities).toEqual([
                "may-choose-not-to-untap",
            ]);
            expect(bounced.staticAbilities).toEqual([
                "may-choose-not-to-untap",
            ]);
        });

        it("SEEDS the ledger for a hold no live source reproduces", () => {
            // The resolving arm (CR 611.2b — Tishana's Tidebinder keys its hold
            // to a permanent that declares no `ability-loss` static ability).
            // Nothing re-derives it, so the legacy row is the only record and
            // must survive the migration.
            //
            // PRD #2064 S6b-part-2 moved that migration to LOAD time
            // (`gre/serialize.ts`), which is the only moment a pre-S3
            // `abilitiesSuppressedBy` ledger row is distinguishable from this
            // module's own derived output — so the case arrives through a
            // compact document, exactly as it does in production.
            const elemental = makeInstance(airElemental().id, { id: "ae" });
            elemental.staticAbilities = [];
            const binder = makeInstance(grizzlyBears().id, { id: "binder" });
            const compact = compactState(boardOf(elemental, binder)) as {
                players: { battlefield: Record<string, unknown>[] }[];
            };
            compact.players[0].battlefield[0].abilitiesSuppressedBy = [
                { sourceId: "binder", seq: 1 },
            ];
            const state = expandState(
                compact as unknown as Record<string, unknown>
            );
            const loaded = state.players[0].battlefield[0];

            expect(loaded.abilityLossHolds).toEqual([
                { sourceId: "binder", seq: 1 },
            ]);
            recomputeContinuousEffects(state);
            expect(count(loaded, "flying")).toBe(0);
        });

        it("gives back a keyword a DURATION-scoped removal had taken", () => {
            // PRD #2064 S6b — the duration-scoped strip is a REGISTRY entry, so
            // the legacy shape this case is about (`temporaryRemovedKeywords`
            // on the instance, `staticAbilities` already stripped, no
            // `baseStaticAbilities`) can only arrive through a LOAD. It comes
            // in via `migrateLegacyInstanceKeywordLedgers` (`gre/serialize.ts`)
            // and the capture then inverts the migrated ENTRY, which is the
            // half of `captureLayer6Base` this slice rewrote.
            const elemental = makeInstance(airElemental().id, { id: "ae" });
            elemental.staticAbilities = [];
            const compact = compactState(boardOf(elemental)) as {
                players: { battlefield: Record<string, unknown>[] }[];
            };
            compact.players[0].battlefield[0].temporaryRemovedKeywords = [
                { keyword: "flying", duration: { phase: "end-of-turn" } },
            ];
            const state = expandState(
                compact as unknown as Record<string, unknown>
            );
            const loaded = state.players[0].battlefield[0];
            recomputeContinuousEffects(state);

            expect(loaded.baseStaticAbilities).toEqual(["flying"]);
            expect(count(loaded, "flying")).toBe(0);
            state.phase = "CLEANUP";
            finalizeCleanup(state);
            expect(count(loaded, "flying")).toBe(1);
        });
    });

    it("an identity swap keeps the board's grants and its ability-loss", () => {
        // `recomposeLayer6ForInstance` derives against the REAL board since PRD
        // #2064 S6b-part-2, so a live source's grant is re-walked rather than
        // preserved from the last sync's derived output — which is what the
        // deleted `grantedStaticAbilities` field used to carry. The window
        // between the swap and the next sync is one the search's
        // `turn-face-up` leaf and a mana ability's `payRemoveCounterCost` both
        // read in, so the answer has to be right inside it.
        const bear = makeInstance(grizzlyBears().id, { id: "bear" });
        const aura = makeInstance(flight().id, {
            id: "aura",
            attachedTo: "bear",
        });
        const state = boardOf(bear, aura);
        beginApplyingStaticEffects(state, aura);
        expect(count(bear, "flying")).toBe(1);

        recomposeLayer6ForInstance(state, bear);
        expect(count(bear, "flying")).toBe(1);
        // The provenance record is WIRE output now (ADR 0082 decision 4), so
        // the assertion goes through the projection rather than the instance.
        const projected = projectPublicState(state, 1, "p1");
        const wireBear = projected.players[0].battlefield.find(
            (c) => c.id === "bear"
        )!;
        expect(
            (
                wireBear as unknown as {
                    grantedStaticAbilities?: { ability: string }[];
                }
            ).grantedStaticAbilities
        ).toEqual([expect.objectContaining({ ability: "flying" })]);
    });

    it("an identity swap keeps a live ability-loss it cannot re-walk to", () => {
        // The other half of the same window, and the more dangerous one:
        // clearing `abilitiesSuppressedBy` would silently END a Titania's Song
        // strip mid-resolution, handing the permanent every ability back.
        const gear = makeInstance(ashnodsBattleGear().id, { id: "gear" });
        const song = makeInstance(titaniasSong().id, { id: "song" });
        const state = boardOf(gear, song);
        beginApplyingStaticEffects(state, song);
        expect(gear.staticAbilities).toEqual([]);
        expect(gear.abilitiesSuppressedBy).toEqual([
            expect.objectContaining({ sourceId: "song" }),
        ]);

        recomposeLayer6ForInstance(state, gear);
        expect(gear.staticAbilities).toEqual([]);
        expect(gear.abilitiesSuppressedBy).toEqual([
            expect.objectContaining({ sourceId: "song" }),
        ]);
    });

    it("paying a removeCounter COST does not drop the board's grants", () => {
        // Proven regression: `payRemoveCounterCost` takes no GameState, so it
        // goes through the instance recompose — which used to clear every
        // `auraId` row on the way past.
        const bear = makeInstance(grizzlyBears().id, {
            id: "bear",
            counters: { fade: 1 },
        });
        const aura = makeInstance(flight().id, {
            id: "aura",
            attachedTo: "bear",
        });
        const state = boardOf(bear, aura);
        beginApplyingStaticEffects(state, aura);

        payRemoveCounterCost(state, bear, { type: "fade", count: 1 });
        expect(count(bear, "flying")).toBe(1);
    });

    it("a command-zone emblem's keyword grant applies (CR 114.3)", () => {
        // An emblem is not a permanent, so the unstamped-source gate skipped it
        // and every emblem-granted keyword would have shipped inert with no test
        // red. No catalogue emblem declares one today, so the guard is a probe
        // definition. Since PRD #2064 S6b-part-2 an emblem carries a minted
        // `staticSeq` (CR 613.7d); one persisted without it derives at 0 rather
        // than vanishing, which is what this fixture exercises.
        const EMBLEM_ID = "layer6-registry-test-emblem";
        withTemporaryEmblemDefinition(
            {
                id: EMBLEM_ID,
                name: "Layer 6 Probe Emblem",
                text: "Creatures you control have flying.",
                staticEffects: [
                    {
                        kind: "keyword-grant",
                        applies: (
                            target: PermanentView,
                            source: PermanentView
                        ) =>
                            target.controllerId === source.controllerId &&
                            target.types.includes("Creature"),
                        keyword: "flying",
                    },
                ],
            },
            () => {
                const bear = makeInstance(grizzlyBears().id, { id: "bear" });
                const state = boardOf(bear);
                state.emblems = [
                    {
                        id: "emblem-1",
                        emblemId: EMBLEM_ID,
                        ownerId: "p1",
                        name: "Layer 6 Probe Emblem",
                        text: "Creatures you control have flying.",
                    },
                ];
                recomputeContinuousEffects(state);

                expect(count(bear, "flying")).toBe(1);
            }
        );
    });

    it("an emblem created AFTER a stripper outranks it (CR 613.7a/d)", () => {
        // The ordering the minted stamp exists for. `collectLayer6Sources` used
        // to stand an emblem's creation ORDER in for a timestamp, at a floor far
        // below every minted stamp, so an emblem could never outrank a permanent
        // however much later it was created — a Titania's Song already on the
        // battlefield would clear a grant CR 613.7d makes strictly later.
        const EMBLEM_ID = "layer6-registry-late-emblem";
        withTemporaryEmblemDefinition(
            {
                id: EMBLEM_ID,
                name: "Late Probe Emblem",
                text: "Artifacts you control have flying.",
                staticEffects: [
                    {
                        kind: "keyword-grant",
                        applies: (
                            target: PermanentView,
                            source: PermanentView
                        ) =>
                            target.controllerId === source.controllerId &&
                            target.types.includes("Artifact"),
                        keyword: "flying",
                    },
                ],
            },
            () => {
                const gear = makeInstance(ashnodsBattleGear().id, {
                    id: "gear",
                });
                const song = makeInstance(titaniasSong().id, { id: "song" });
                const state = boardOf(gear, song);
                // The Song begins applying FIRST and strips every ability.
                beginApplyingStaticEffects(state, song);
                expect(gear.staticAbilities).toEqual([]);

                // The emblem enters the command zone afterwards, so CR 613.7d
                // gives it the later timestamp and its grant survives the strip
                // (CR 613.1f — an ability-loss clears only what applied before
                // it).
                const ctx = ctxFor(state);
                ctx.createEmblem(EMBLEM_ID, "p1");
                recomputeContinuousEffects(state);

                expect(count(gear, "flying")).toBe(1);
            }
        );
    });

    it("`keywordFor` returning null grants NOTHING, not the fixed keyword", () => {
        const DECLINING: CardDefinition = {
            ...grizzlyBears(),
            staticEffects: [
                {
                    kind: "keyword-grant",
                    applies: (target: PermanentView, source: PermanentView) =>
                        target.id === source.id,
                    keyword: "flying",
                    keywordFor: () => null,
                },
            ],
        };
        withTemporaryDefinition(DECLINING, () => {
            const bear = makeInstance(DECLINING.id, { id: "bear" });
            const state = boardOf(bear);
            beginApplyingStaticEffects(state, bear);
            // The WHOLE multiset, not just the absence of "flying": a
            // fall-through that grants `null` leaves no "flying" either, and
            // would push a junk occurrence every consult site then reads.
            expect(bear.staticAbilities).toEqual([]);
        });
    });

    it("a duration-scoped registry entry is ACCEPTED and holds its own boundary", () => {
        // PRD #2064 S6 moved the countdown into the entry, so the fail-closed
        // refusal that stood here (nothing ticked `state.continuousEffects`, so
        // a duration entry would have applied for the rest of the game) is
        // gone: `tickAllDurations` splices the registry at the boundary like
        // every other duration in the engine.
        const bear = makeInstance(grizzlyBears().id, { id: "bear" });
        const state = boardOf(bear);
        const ctx = ctxFor(state);
        ctx.addContinuousEffect({
            layer: 6,
            affected: { kind: "instances", instanceIds: ["bear"] },
            expiry: {
                kind: "duration",
                duration: { phase: "end-of-turn" },
                controllerId: "p1",
            },
            payload: { kind: "keyword-grant", keyword: "flying" },
            characteristicDefining: false,
        });
        expect(state.continuousEffects).toHaveLength(1);
        expect(bear.staticAbilities).toContain("flying");
    });

    it("entry ids do not collide once an entry is removed", () => {
        // `ce-N` is the documented removal handle, so a LENGTH-derived suffix
        // would re-issue a live id and a removal would take the wrong effect.
        const bear = makeInstance(grizzlyBears().id, { id: "bear" });
        const state = boardOf(bear);
        const ctx = ctxFor(state);
        const add = (keyword: string) =>
            ctx.addContinuousEffect({
                layer: 6,
                affected: { kind: "instances", instanceIds: ["bear"] },
                expiry: { kind: "indefinite", controllerId: "p1" },
                payload: { kind: "keyword-grant", keyword },
                characteristicDefining: false,
            });
        add("flying");
        add("trample");
        // Something removes the FIRST entry (PRD #2064 S6 does this).
        state.continuousEffects = state.continuousEffects!.slice(1);
        add("vigilance");

        const ids = (state.continuousEffects ?? []).map((e) => e.id);
        expect(new Set(ids).size).toBe(ids.length);
    });
});

// Keeps `deriveLayer6`'s export honest: the tests above go through the engine's
// own recompute, and this is the one direct call, so a signature change reds
// here rather than silently leaving the module unreferenced.
describe("deriveLayer6 is the single layer-6 authority", () => {
    it("returns the composed multiset for one permanent", () => {
        const elemental = makeInstance(airElemental().id, { id: "ae" });
        const state = boardOf(elemental);
        recomputeContinuousEffects(state);
        const derived = deriveLayer6(
            state as never,
            elemental as unknown as PermanentView
        );
        expect(derived.staticAbilities).toEqual(["flying"]);
        expect(derived.abilitiesSuppressedBy).toEqual([]);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// PRD #2064 S7 — the perf pass. What is guarded here is not a speed, it is the
// SHAPE the speed came from: the source half of the walk is resolved once per
// board pass and not once per target, the registry precheck names exactly the
// kinds the derivation owns, and the sync's fast path skips only permanents
// whose fields already hold the answer.
// ─────────────────────────────────────────────────────────────────────────────
describe("PRD #2064 S7 — the source half is walked once per board pass", () => {
    it("`declaresLayer6StaticEffect` and `LAYER_6_STATIC_EFFECT_KINDS` agree", () => {
        // `cards/registry.ts` duplicates the kind list — it cannot import from
        // `gre/**`, which imports IT — and a precheck naming FEWER kinds than
        // the derivation would skip a source silently: its effect would simply
        // never apply, with no test of its own to red. Pinned by CONSTRUCTION,
        // the same way `layers2to5Registry.test.ts` pins its own twin.
        for (const kind of Object.keys(LAYER_6_STATIC_EFFECT_KINDS)) {
            const id = `s7-precheck-${kind}`;
            const probe: CardDefinition = {
                ...getDefinition(grizzlyBears().id),
                id,
                name: `Precheck ${kind}`,
                staticEffects: [
                    { kind, applies: () => true } as unknown as StaticEffect,
                ],
            };
            withTemporaryDefinition(probe, () => {
                expect(declaresLayer6StaticEffect(id)).toBe(true);
            });
        }
    });

    it("indexes a COMPILED static, which has no `staticEffects[]` at index time", () => {
        // The membership sets are derived by `setRegistryEntry` from the RAW
        // entry, and the Oracle compiler's descriptors (issue #2700) are
        // rebuilt into real `staticEffects` later, at the `expandDefinition`
        // seam. A precheck reading only `staticEffects[]` therefore answers a
        // stale FALSE for every compiled card — the one failure mode these
        // prechecks are not allowed to have, since the walk simply skips the
        // source and its effect never applies.
        const id = "s7-precheck-compiled-layer6";
        const probe: CardDefinition = {
            ...getDefinition(grizzlyBears().id),
            id,
            name: "Compiled Lord",
            staticEffects: undefined,
            compiledStaticEffects: [
                {
                    kind: "keyword-grant",
                    filter: { types: ["Creature"] },
                    keyword: "flying",
                },
            ],
        };
        withTemporaryDefinition(probe, () => {
            expect(declaresLayer6StaticEffect(id)).toBe(true);
        });
    });

    it("evaluates the CR 611.2c source gate ONCE per source, `applies` once per pair", () => {
        // CR 613 composes a layer over a FIXED input, and `condition` reads the
        // SOURCE and the BOARD and never the target — so its answer is the same
        // for every target of one pass by construction. Before S7 the whole
        // source walk sat inside the per-target loop: an n-permanent board
        // evaluated it n times to get the same answer n times, and paid a
        // definition resolution for every (source, target) pair.
        let conditionCalls = 0;
        let appliesCalls = 0;
        const lordId = "s7-counting-lord";
        const lord: CardDefinition = {
            ...getDefinition(grizzlyBears().id),
            id: lordId,
            name: "Counting Lord",
            staticEffects: [
                {
                    kind: "keyword-grant",
                    keyword: "flying",
                    applies: () => {
                        appliesCalls++;
                        return true;
                    },
                    condition: () => {
                        conditionCalls++;
                        return true;
                    },
                } as unknown as StaticEffect,
            ],
        };

        withTemporaryDefinition(lord, () => {
            const source = makeInstance(lordId, { id: "lord" });
            const a = makeInstance(grizzlyBears().id, { id: "a" });
            const b = makeInstance(grizzlyBears().id, { id: "b" });
            const state = boardOf(source, a, b);
            beginApplyingStaticEffects(state, source);

            conditionCalls = 0;
            appliesCalls = 0;
            syncLayer6(state);

            // ONE source on the board, so ONE gate evaluation for the pass.
            expect(conditionCalls).toBe(1);
            // Three battlefield permanents, so three per-pair predicate reads:
            // `applies` is the half that genuinely depends on the target and it
            // stays where it was.
            expect(appliesCalls).toBe(3);
            expect(count(a, "flying")).toBe(1);
            expect(count(b, "flying")).toBe(1);
        });
    });

    it("the fast path never skips a permanent whose multiset still differs from its base", () => {
        // "Nothing applies" is only a licence to skip when the FIELDS already
        // say nothing applies. An effect that has ended leaves no row behind —
        // a source leaving the battlefield is how a keyword grant ends — but
        // the keyword it granted is still sitting in `staticAbilities`, and a
        // skip would strand it there forever.
        const elemental = makeInstance(airElemental().id, { id: "ae" });
        const state = boardOf(elemental);
        elemental.staticAbilities = ["flying", "trample"];
        elemental.baseStaticAbilities = ["flying"];

        syncLayer6(state);

        expect(elemental.staticAbilities).toEqual(["flying"]);
    });

    it("`deriveAll` returns a result for every permanent the sync would skip", () => {
        // The wire projection reads the RESULT rather than the field the sync
        // leaves behind (PRD #2064 S5), so a skipped permanent would ship with
        // no layer-6 answer at all.
        const bear = makeInstance(grizzlyBears().id, { id: "plain" });
        const state = boardOf(bear);
        syncLayer6(state);

        expect(deriveLayer6Board(state).map(({ card }) => card.id)).toEqual([]);
        expect(
            deriveLayer6Board(state, { deriveAll: true }).map(
                ({ card }) => card.id
            )
        ).toEqual(["plain"]);
    });
});
