// Round-trip semantics of the materialized-static pair (issue #1715).
//
// `beginApplyingStaticEffects` / `stopApplyingStaticEffects` (`gre/state.ts`)
// MATERIALIZE a source's layer-4/6 contributions onto every target instance.
// `recomputeContinuousEffects` re-runs the pair for every `dependsOnCounters`
// source on EVERY SBA pass (issue #1711), so the pair must be idempotent and
// composition-preserving: round-tripping a source may not change any OTHER
// source's contribution, nor the source's own CR 613.7 timestamp position.
//
// Three defects this suite pins, each on a board reachable with shipped cards:
//   1. CR 613.1f — a keyword a live `ability-loss` / `keyword-remove` already
//      stripped must stay stripped across any number of refreshes.
//   2. CR 613.7 — co-applying `subtype-set` sources keep their timestamp
//      order across a refresh (a refresh is not a new timestamp; only an Aura
//      becoming attached is, CR 613.7d).
//   3. CR 613 composition — a `subtype-add` contribution survives a
//      co-located `subtype-set` refresh.
//
// The ordering itself is carried by an explicit layer TIMESTAMP: every source
// is stamped with `staticSeq` when its continuous effects are applied afresh
// (ETB / aura attach, CR 613.7d) and every layer-4/6 record it writes copies
// that stamp, so grants, strippers, subtype sets and subtype adds all sort on
// ONE axis. A counter-gated re-evaluation preserves the stamp — re-running a
// predicate is not a new timestamp — which is what makes the refresh
// idempotent instead of "whoever was re-applied last wins".
import { describe, it, expect } from "vitest";
import {
    beginApplyingStaticEffects,
    stopApplyingStaticEffects,
    recomputeContinuousEffects,
} from "../state";
import type { GameState, CardInstanceState } from "../state";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { venarianGold } from "../../cards/sets/leg/blue.cards";
import { bloodMoon } from "../../cards/sets/drk/red.cards";
import { cyclopeanTomb } from "../../cards/sets/lea/colorless.cards";
import { yavimayaCradleOfGrowth } from "../../cards/sets/mh2/colorless.cards";
import { mishrasFactory } from "../../cards/sets/atq/colorless.cards";
import { gravitySphere } from "../../cards/sets/leg/red.cards";

import { getDefinition } from "../../cards/index";

// Registry seam (ADR 0114): the hand-written modules are retired.
const flight = () => getDefinition("67c7784b-6b79-4268-a714-895c82809aff");

// Registry seam (ADR 0114): the hand-written module is retired.
const airElemental = () =>
    getDefinition("69c3b2a3-0daa-4d42-832d-fcdfda6555ea");
/** Mishra's Factory — a nonbasic land with NO printed land types, so every
 *  subtype seen below comes from a layer-4 source and nothing else. */
function makeBoard(
    landCounters: Record<string, number>,
    sourceCardIds: { id: string; instanceId: string; attachedTo?: string }[]
): { state: GameState; land: CardInstanceState; sources: CardInstanceState[] } {
    const land = makeInstance(mishrasFactory().id, {
        id: "land-1",
        counters: { ...landCounters },
    });
    const sources = sourceCardIds.map((s) =>
        makeInstance(s.id, {
            id: s.instanceId,
            // An Aura source needs its host: Venarian Gold's counter-gated
            // `keyword-grant` predicate is `target.id === source.attachedTo`.
            ...(s.attachedTo ? { attachedTo: s.attachedTo } : {}),
        })
    );
    const state = makeState({
        players: [
            makePlayer("p1", { battlefield: [land, ...sources] }),
            makePlayer("p2"),
        ],
    });
    return { state, land, sources };
}

describe("materialized static refresh — round-trip semantics (issue #1715)", () => {
    describe("defect 1 — keyword-grant may not resurrect a stripped keyword (CR 613.1f)", () => {
        it("keeps the keyword stripped across any number of refreshes", () => {
            // Venarian Gold grants its host `does-not-untap` while the host
            // carries a sleep counter (counter-gated, CR 502.3); Blood Moon's
            // `ability-loss` strips every ability off a nonbasic land with a
            // LATER timestamp, so the loss wins (CR 613.1f).
            const { state, land, sources } = makeBoard({ sleep: 1 }, [
                {
                    id: venarianGold().id,
                    instanceId: "wight-1",
                    attachedTo: "land-1",
                },
                { id: bloodMoon().id, instanceId: "moon-1" },
            ]);
            const [wight, moon] = sources;

            beginApplyingStaticEffects(state, wight);
            expect(land.staticAbilities).toContain("does-not-untap");
            beginApplyingStaticEffects(state, moon);
            expect(land.staticAbilities).not.toContain("does-not-untap");

            for (let i = 0; i < 3; i++) recomputeContinuousEffects(state);
            expect(land.staticAbilities).not.toContain("does-not-untap");

            // …and the grant is restored exactly ONCE when the stripper leaves.
            stopApplyingStaticEffects(state, moon);
            expect(
                land.staticAbilities.filter((k) => k === "does-not-untap")
            ).toHaveLength(1);
        });

        it("still grants when no live stripper removed that keyword", () => {
            const { state, land, sources } = makeBoard({ sleep: 1 }, [
                {
                    id: venarianGold().id,
                    instanceId: "wight-1",
                    attachedTo: "land-1",
                },
            ]);
            const [wight] = sources;
            beginApplyingStaticEffects(state, wight);
            for (let i = 0; i < 3; i++) recomputeContinuousEffects(state);
            expect(
                land.staticAbilities.filter((k) => k === "does-not-untap")
            ).toHaveLength(1);
        });
    });

    describe("defect 2 — subtype-set refresh keeps its timestamp position (CR 613.7)", () => {
        it("does not re-stamp a refreshed subtype-set source last", () => {
            // Cyclopean Tomb mires the land (Swamp, counter-gated) FIRST; Blood
            // Moon's subtype-set (Mountain) has the later timestamp and wins.
            const { state, land, sources } = makeBoard({ mire: 1 }, [
                { id: cyclopeanTomb().id, instanceId: "tomb-1" },
                { id: bloodMoon().id, instanceId: "moon-1" },
            ]);
            const [tomb, moon] = sources;

            beginApplyingStaticEffects(state, tomb);
            expect(land.subtypes).toEqual(["Swamp"]);
            beginApplyingStaticEffects(state, moon);
            expect(land.subtypes).toEqual(["Mountain"]);

            recomputeContinuousEffects(state);
            const afterOne = [...land.subtypes];
            for (let i = 0; i < 3; i++) recomputeContinuousEffects(state);
            expect(land.subtypes).toEqual(["Mountain"]);
            // …and the answer does not depend on how many SBA passes have run.
            expect(land.subtypes).toEqual(afterOne);
        });
    });

    describe("defect 3 — subtype-add survives a co-located subtype-set refresh (CR 613)", () => {
        it("replays every live subtype-add contribution on unapply", () => {
            // Cyclopean Tomb sets the land to Swamp; Yavimaya then ADDS Forest
            // "in addition to its other land types" (later timestamp).
            const { state, land, sources } = makeBoard({ mire: 1 }, [
                { id: cyclopeanTomb().id, instanceId: "tomb-1" },
                { id: yavimayaCradleOfGrowth().id, instanceId: "yavimaya-1" },
            ]);
            const [tomb, yavimaya] = sources;

            beginApplyingStaticEffects(state, tomb);
            beginApplyingStaticEffects(state, yavimaya);
            expect(land.subtypes).toEqual(["Swamp", "Forest"]);

            for (let i = 0; i < 3; i++) recomputeContinuousEffects(state);
            expect([...land.subtypes].sort()).toEqual(["Forest", "Swamp"]);
        });
    });

    describe("idempotence — one refresh equals N refreshes on a combined board", () => {
        it("is stable with a grant, a stripper, a subtype-set and a subtype-add live at once", () => {
            const { state, land, sources } = makeBoard({ sleep: 1, mire: 1 }, [
                {
                    id: venarianGold().id,
                    instanceId: "wight-1",
                    attachedTo: "land-1",
                },
                { id: cyclopeanTomb().id, instanceId: "tomb-1" },
                { id: bloodMoon().id, instanceId: "moon-1" },
                { id: yavimayaCradleOfGrowth().id, instanceId: "yavimaya-1" },
            ]);
            const [wight, tomb, moon, yavimaya] = sources;
            beginApplyingStaticEffects(state, wight);
            beginApplyingStaticEffects(state, tomb);
            beginApplyingStaticEffects(state, moon);
            beginApplyingStaticEffects(state, yavimaya);

            const baseline = {
                subtypes: [...land.subtypes],
                staticAbilities: [...land.staticAbilities],
            };
            // Blood Moon wins the subtype-set race, and CR 613.8 (issue #2068)
            // is why it wins it at EITHER timestamp: Yavimaya, Cradle of Growth
            // is itself a nonbasic land, so applying Blood Moon sets its
            // subtype to Mountain and CR 305.7 takes away "all abilities
            // generated from its rules text". Yavimaya's own effect no longer
            // exists, so no Forest is added — before the dependency system this
            // read ["Mountain", "Forest"], which was the CR 613.7 answer to a
            // question CR 613.8 takes off the timestamp system. The
            // ability-loss keeps the lock stripped either way.
            expect(baseline.subtypes).toEqual(["Mountain"]);
            expect(baseline.staticAbilities).not.toContain("does-not-untap");

            recomputeContinuousEffects(state);
            const afterOne = {
                subtypes: [...land.subtypes],
                staticAbilities: [...land.staticAbilities],
            };
            expect(afterOne).toEqual(baseline);

            for (let i = 0; i < 5; i++) recomputeContinuousEffects(state);
            expect({
                subtypes: [...land.subtypes],
                staticAbilities: [...land.staticAbilities],
            }).toEqual(baseline);

            // Wire format — the materialized answer the client renders is the
            // corrected one (`.claude/rules/gre-development.md`).
            const projected = projectPublicState(state, 1, "p1");
            const slimLand = projected.players[0].battlefield.find(
                (c) => c.id === land.id
            )!;
            expect(slimLand.subtypes).toEqual(["Mountain"]);
            expect(slimLand.staticAbilities).not.toContain("does-not-untap");
        });
    });

    // ─────────────────────────────────────────────────────────────────────
    // The ordering invariant the first cut of this fix got backwards: it
    // treated the mere EXISTENCE of a `removedKeywords` entry as proof the
    // stripper was later. It is not — that entry is written whenever the
    // keyword happened to be present when the stripper applied, which is
    // equally true of a stripper that ran FIRST.
    // ─────────────────────────────────────────────────────────────────────
    describe("layer 6 ordering — a grant applied AFTER a live stripper wins (CR 613.1f)", () => {
        /** Air Elemental (natively flying) with Flight attached, plus a
         *  Gravity Sphere ("all creatures lose flying"). Sources are applied
         *  in the order given, so the caller controls the timestamps. */
        function makeFlyingBoard(): {
            state: GameState;
            elemental: CardInstanceState;
            aura: CardInstanceState;
            sphere: CardInstanceState;
        } {
            const elemental = makeInstance(airElemental().id, { id: "elem-1" });
            const aura = makeInstance(flight().id, {
                id: "flight-1",
                attachedTo: "elem-1",
            });
            const sphere = makeInstance(gravitySphere().id, { id: "sphere-1" });
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [elemental, aura, sphere],
                    }),
                    makePlayer("p2"),
                ],
            });
            return { state, elemental, aura, sphere };
        }

        it("Gravity Sphere then Flight: the creature flies (native flier)", () => {
            const { state, elemental, aura, sphere } = makeFlyingBoard();
            expect(elemental.staticAbilities).toEqual(["flying"]);

            // Gravity Sphere lands FIRST and strips the native flying…
            beginApplyingStaticEffects(state, sphere);
            expect(elemental.staticAbilities).toEqual([]);
            // …then Flight resolves with the LATER timestamp and wins.
            beginApplyingStaticEffects(state, aura);
            expect(elemental.staticAbilities).toEqual(["flying"]);
        });

        it("Flight, Gravity Sphere, Flight: the later grant still wins (no native flier)", () => {
            const grizzly = makeInstance(airElemental().id, { id: "elem-1" });
            grizzly.staticAbilities = [];
            const aura1 = makeInstance(flight().id, {
                id: "flight-1",
                attachedTo: "elem-1",
            });
            const aura2 = makeInstance(flight().id, {
                id: "flight-2",
                attachedTo: "elem-1",
            });
            const sphere = makeInstance(gravitySphere().id, { id: "sphere-1" });
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [grizzly, aura1, aura2, sphere],
                    }),
                    makePlayer("p2"),
                ],
            });

            beginApplyingStaticEffects(state, aura1);
            beginApplyingStaticEffects(state, sphere);
            beginApplyingStaticEffects(state, aura2);
            expect(grizzly.staticAbilities).toContain("flying");
        });

        it("Flight then Gravity Sphere: the LATER stripper wins", () => {
            const { state, elemental, aura, sphere } = makeFlyingBoard();
            beginApplyingStaticEffects(state, aura);
            // native + granted
            expect(elemental.staticAbilities).toEqual(["flying", "flying"]);
            beginApplyingStaticEffects(state, sphere);
            // CR 613.1f — "all creatures lose flying" takes BOTH occurrences.
            expect(elemental.staticAbilities).toEqual([]);
        });

        it("a timestamp-preserving round trip of the aura is a no-op (apply and unapply are exact inverses)", () => {
            // A re-application that keeps the source's timestamp (CR 613.7 —
            // `preserveTimestamp`): the pair must neither EAT nor resurrect
            // an occurrence.
            const { state, elemental, aura, sphere } = makeFlyingBoard();
            beginApplyingStaticEffects(state, aura);
            beginApplyingStaticEffects(state, sphere);
            const before = [...elemental.staticAbilities];
            expect(before).toEqual([]);

            for (let i = 0; i < 3; i++) {
                stopApplyingStaticEffects(state, aura);
                beginApplyingStaticEffects(state, aura, {
                    preserveTimestamp: true,
                });
            }
            expect(elemental.staticAbilities).toEqual(before);
        });

        it("a re-stamping re-apply of the aura makes it the LATER effect: exactly one flying (CR 613.7)", () => {
            // `reattachAura` / reanimation: a genuinely new application takes a
            // new timestamp, so the grant now outranks the Sphere — one
            // occurrence however many times it runs, the native one still
            // stripped.
            const { state, elemental, aura, sphere } = makeFlyingBoard();
            beginApplyingStaticEffects(state, aura);
            beginApplyingStaticEffects(state, sphere);

            for (let i = 0; i < 3; i++) {
                stopApplyingStaticEffects(state, aura);
                beginApplyingStaticEffects(state, aura);
            }
            expect(elemental.staticAbilities).toEqual(["flying"]);
        });

        it("a round trip of the STRIPPER is a no-op too", () => {
            const { state, elemental, aura, sphere } = makeFlyingBoard();
            beginApplyingStaticEffects(state, aura);
            beginApplyingStaticEffects(state, sphere);
            const before = [...elemental.staticAbilities];

            for (let i = 0; i < 3; i++) {
                stopApplyingStaticEffects(state, sphere);
                beginApplyingStaticEffects(state, sphere);
            }
            expect(elemental.staticAbilities).toEqual(before);
        });
    });

    describe("layer 4 ordering — sets and adds replay on ONE timestamp axis (CR 613.7)", () => {
        it("set-then-add: the later add survives", () => {
            const { state, land, sources } = makeBoard({ mire: 1 }, [
                { id: cyclopeanTomb().id, instanceId: "tomb-1" },
                { id: yavimayaCradleOfGrowth().id, instanceId: "yavimaya-1" },
            ]);
            const [tomb, yavimaya] = sources;
            beginApplyingStaticEffects(state, tomb);
            beginApplyingStaticEffects(state, yavimaya);
            expect(land.subtypes).toEqual(["Swamp", "Forest"]);

            const afterZero = [...land.subtypes];
            for (let i = 0; i < 7; i++) recomputeContinuousEffects(state);
            expect(land.subtypes).toEqual(afterZero);
        });

        it("add-then-set: the later SET overwrites the earlier add", () => {
            // The reverse of the case above, and the one the first cut of the
            // composer got wrong: it replayed every add on top of the newest
            // set unconditionally, so the answer flipped on the first SBA pass.
            const { state, land, sources } = makeBoard({ mire: 1 }, [
                { id: yavimayaCradleOfGrowth().id, instanceId: "yavimaya-1" },
                { id: cyclopeanTomb().id, instanceId: "tomb-1" },
            ]);
            const [yavimaya, tomb] = sources;
            // PRD #2064 S4 — layer 4 is DERIVED from the BOARD, so a source is
            // applying from the moment it is on the battlefield, not from the
            // moment `beginApplyingStaticEffects` is called on it. To make the
            // Tomb's set genuinely LATER than the Yavimaya add, the Tomb has to
            // arrive later — which is what production does anyway (a permanent
            // is pushed and stamped in one entry).
            state.players[0].battlefield = state.players[0].battlefield.filter(
                (c) => c.id !== tomb.id
            );
            beginApplyingStaticEffects(state, yavimaya);
            expect(land.subtypes).toEqual(["Forest"]);
            state.players[0].battlefield.push(tomb);
            beginApplyingStaticEffects(state, tomb);
            expect(land.subtypes).toEqual(["Swamp"]);

            const afterZero = [...land.subtypes];
            for (let i = 0; i < 7; i++) recomputeContinuousEffects(state);
            expect(land.subtypes).toEqual(afterZero);
            expect(land.subtypes).toEqual(["Swamp"]);
        });

        it("add, set, set: every entry replays in timestamp order, pass-count independent", () => {
            const { state, land, sources } = makeBoard({ mire: 1 }, [
                { id: yavimayaCradleOfGrowth().id, instanceId: "yavimaya-1" },
                { id: cyclopeanTomb().id, instanceId: "tomb-1" },
                { id: bloodMoon().id, instanceId: "moon-1" },
            ]);
            const [yavimaya, tomb, moon] = sources;
            beginApplyingStaticEffects(state, yavimaya);
            beginApplyingStaticEffects(state, tomb);
            beginApplyingStaticEffects(state, moon);
            // Forest (add) → Swamp (set) → Mountain (set): the newest set wins
            // outright and the earlier add does NOT come back.
            expect(land.subtypes).toEqual(["Mountain"]);

            const afterZero = [...land.subtypes];
            for (let i = 0; i < 7; i++) recomputeContinuousEffects(state);
            expect(land.subtypes).toEqual(afterZero);
        });
    });

    describe("a counter-gated subtype-set that NEWLY starts applying composes with a live add", () => {
        it("keeps a later add when the set's source has the earlier timestamp", () => {
            // Cyclopean Tomb is on the battlefield with NO mire counter yet, so
            // its `subtype-set` is stamped (its ETB timestamp) but applies to
            // nothing. Yavimaya enters after it. Placing the mire counter makes
            // the set START applying — and because a counter re-evaluation is
            // not a new timestamp (CR 613.7d), the set stays EARLIER than the
            // add, so the Forest survives.
            const { state, land, sources } = makeBoard({}, [
                { id: cyclopeanTomb().id, instanceId: "tomb-1" },
                { id: yavimayaCradleOfGrowth().id, instanceId: "yavimaya-1" },
            ]);
            const [tomb, yavimaya] = sources;
            beginApplyingStaticEffects(state, tomb);
            beginApplyingStaticEffects(state, yavimaya);
            expect(land.subtypes).toEqual(["Forest"]);

            land.counters = { ...(land.counters ?? {}), mire: 1 };
            recomputeContinuousEffects(state);
            expect(land.subtypes).toEqual(["Swamp", "Forest"]);

            const afterOne = [...land.subtypes];
            for (let i = 0; i < 7; i++) recomputeContinuousEffects(state);
            expect(land.subtypes).toEqual(afterOne);
        });

        it("overwrites an earlier add when the set's source has the later timestamp", () => {
            const { state, land, sources } = makeBoard({}, [
                { id: yavimayaCradleOfGrowth().id, instanceId: "yavimaya-1" },
                { id: cyclopeanTomb().id, instanceId: "tomb-1" },
            ]);
            const [yavimaya, tomb] = sources;
            beginApplyingStaticEffects(state, yavimaya);
            beginApplyingStaticEffects(state, tomb);
            expect(land.subtypes).toEqual(["Forest"]);

            land.counters = { ...(land.counters ?? {}), mire: 1 };
            recomputeContinuousEffects(state);
            expect(land.subtypes).toEqual(["Swamp"]);

            const afterOne = [...land.subtypes];
            for (let i = 0; i < 7; i++) recomputeContinuousEffects(state);
            expect(land.subtypes).toEqual(afterOne);
        });

        it("releases the add cleanly when the ADD's source leaves play", () => {
            // The derivation must not make an add immortal: `baseSubtypes` is
            // captured WITHOUT the live add contributions.
            const { state, land, sources } = makeBoard({ mire: 1 }, [
                { id: yavimayaCradleOfGrowth().id, instanceId: "yavimaya-1" },
                { id: cyclopeanTomb().id, instanceId: "tomb-1" },
            ]);
            const [yavimaya, tomb] = sources;
            beginApplyingStaticEffects(state, tomb);
            beginApplyingStaticEffects(state, yavimaya);
            expect(land.subtypes).toEqual(["Swamp", "Forest"]);

            // PRD #2064 S4 — layer 4 is DERIVED from the board, so a source
            // "leaving play" has to actually leave: `stopApplyingStaticEffects`
            // runs BEFORE the permanent is spliced out (that is what its
            // `stoppedSourceIds` contract is for), and the splice is what
            // production always does next. Leaving the permanent on the
            // battlefield would leave its effect applying, correctly.
            const leave = (source: (typeof sources)[number]) => {
                // `stopApplyingStaticEffects` is the moment the source STOPS
                // applying, and it syncs with `stoppedSourceIds` — the assertion
                // below runs against THAT answer, in the window before the array
                // catches up, which is the contract's whole point. The splice
                // then makes the departure real for the NEXT source's sync.
                stopApplyingStaticEffects(state, source);
                expect(state.players[0].battlefield).toContainEqual(source);
                for (const player of state.players) {
                    player.battlefield = player.battlefield.filter(
                        (c) => c.id !== source.id
                    );
                }
            };
            leave(yavimaya);
            expect(land.subtypes).toEqual(["Swamp"]);
            leave(tomb);
            expect(land.subtypes).toEqual([]);
        });
    });
});
