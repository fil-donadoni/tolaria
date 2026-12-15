// Per-card behavior tests for INV green cards (`convex/cards/sets/inv/green.cards.ts`).
//
// First-printing audit (ADR 0041): some cards exercised below were first
// implemented as part of this INV tranche but are REPRINTS — their
// definitions now live in their earliest-paper-printing home sets, and INV
// keeps only a `CardPrint`. The behaviour suites stay with the tranche that
// authored them and import the definition from its home module.

import { describe, it, expect } from "vitest";
import { getCardColors } from "../../../colors";
// Quirion Elves — INV reprint (`quirionElvesInv`, a `CardPrint` in
// `../green`); first printed in Mirage, so the mechanics live in
// `mir/green.cards.ts` (ADR 0041 home-set rule). This test stays with the INV
// tranche that authored it (issue #1097 gap 4).
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    submitChoice,
} from "../../../__tests__/setup.helper";
import { getDefinition, registerTokenDefinition } from "../../..";
import { preloadDefinitions } from "../../../registry";
import { resolveCardExport } from "../../../defineCard";
import { thicketElemental as thicketElementalExport } from "../green.cards";
import {
    beginApplyingStaticEffects,
    emitPermanentEntered,
    emitSpellCastEvent,
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
    stopApplyingStaticEffects,
    type CardInstanceState,
    type GameState,
    type StackItem,
} from "../../../../gre/state";
import { advancePhase, finalizeCleanup } from "../../../../gre/phases";
import {
    applyMayPaySubmit,
    applyPendingChoiceSubmit,
} from "../../../../gre/pendingChoiceSubmit";
import { projectPublicState } from "../../../../gameProjections";
import {
    getActivatedManaColor,
    getDynamicManaChoices,
    getEffectiveManaChoices,
    getManaTapOptionsDetailed,
    hasManaAbility,
} from "../../../../gre/constants";
import { STATIC_EFFECT_CTX } from "../../../../gre/layers";
import { isGuardedAgainst } from "../../../../gre/permanentGuard";
import { getLegalTargets, NO_TARGETING_SOURCE } from "../../../../gre/rules";
import { getEffectivePower } from "../../../../gre/layers";
import { resolveTrigger } from "./set.helper";

const blurredMongoose = getDefinition("4b073e3f-6a6f-495a-ab16-39d906b660f1");
const canopySurge = getDefinition("2e19d68e-7554-4627-a316-beb1f75fa494");
const elfhameSanctuary = getDefinition("6ab9a90c-5fd8-4f8c-b692-f98a2974810c");
const kavuChameleon = getDefinition("f726437b-a41a-4ee9-b0ee-e09327508615");
const kavuLair = getDefinition("f4581b53-23a0-4ca6-a77c-97d79e7a6570");
const kavuTitan = getDefinition("2c5fb86d-1d9a-4da2-bb5b-4266faa20197");
const restock = getDefinition("11a013ff-7c99-445a-b9e0-0fc45036f068");
const rootingKavu = getDefinition("12c25a4c-d93a-402b-999f-0b9919123cc5");
const tangle = getDefinition("6b37e39c-8aa4-4938-a492-7dac5de98dfb");
// The PR head carries no `definition-index.json` row for the card (ADR 0157:
// derived state is regenerated post-merge), so register the module's own
// definition rather than depend on the lazy catalogue source.
preloadDefinitions([resolveCardExport(thicketElementalExport)!]);
const thicketElemental = getDefinition("f80a56ed-3ebb-4e20-bf6a-e27127f762e8");
const verduranEmissary = getDefinition("55f3361b-e2e7-4297-85c2-94323f90cc90");
const wanderingStream = getDefinition("6da5cb6c-253b-44f0-98f9-d75f42c6e14b");
const quirionElves = getDefinition("be9a64fb-1e8d-4ed8-b4c5-3d44db9c1d3b");
const plains = getDefinition("b1623d57-4729-4796-b3f7-f1837a05c6ed");
const island = getDefinition("90a57c0e-fa61-45ef-955d-d296403967d5");
const swamp = getDefinition("6176936d-72e2-4205-8871-4c5a4f1cb2d8");
const saprolingInfestation = getDefinition(
    "8642e530-914c-4149-944a-c4966ee27299"
);
const burstLightning = getDefinition("2dc16614-5cf8-444d-a5ae-cac25018af68");
const everflowingChalice = getDefinition(
    "1fdcc0c3-4029-4fc3-a486-5d7f45c910bd"
);
// Saproling Infestation (issue #1097) — the SPELL_KICKED consumer.

const CREATURE_REQ = { type: "Creature", count: 1 } as const;

/** Answer the head pending choice with `picks` (an option id for
 *  requestOptionChoice) — drives the staged-resume resolution forward one
 *  round-trip (pattern from `convex/cards/sets/vis/__tests__/blue.test.ts`). */
describe("Blurred Mongoose (CR 113.6g can't-be-countered, 702.18 Shroud)", () => {
    it("shroud makes it an illegal target for a spell/ability, from any source (CR 702.18)", () => {
        const mongoose = makeInstance(blurredMongoose.id, {
            id: "mongoose",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [mongoose] }),
                makePlayer("p2"),
            ],
        });
        // Unlike hexproof, shroud is NOT controller-relative — it bars even
        // the mongoose's own controller's spells/abilities.
        expect(
            isGuardedAgainst(state, mongoose, "cantBeTargeted", {
                isSpell: true,
                controllerId: "p1",
            })
        ).toBe(true);
        const legal = getLegalTargets(
            state,
            CREATURE_REQ,
            {
                ...NO_TARGETING_SOURCE,
                types: ["Instant"],
                isSpell: true,
            },
            "p2",
            undefined
        ).map((t) => t.id);
        expect(legal).not.toContain("mongoose");
    });
});

describe("Kavu Chameleon (CR 113.6g can't-be-countered, 305.7 / 613.1d colour change)", () => {
    it("becomes the chosen color and reverts to its printed color at CLEANUP (CR 514.2)", () => {
        const kavu = makeInstance(kavuChameleon.id, {
            id: "kavu",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [kavu] }),
                makePlayer("p2"),
            ],
        });
        // Green before activation (mana-cost-derived, no override yet).
        expect(STATIC_EFFECT_CTX.getColors(kavu)).toEqual(["G"]);

        state.stack.push({
            ...kavu,
            zone: "stack",
            castById: "p1",
            abilityId: "kavu-chameleon-color",
            targets: [],
        } as StackItem);
        expect(resolveTopOfStack(state)).toBeNull(); // suspends on the color pick
        submitChoice(state, ["W"]); // choose White

        const after = state.players[0].battlefield.find(
            (c) => c.id === "kavu"
        )!;
        expect(STATIC_EFFECT_CTX.getColors(after)).toEqual(["W"]);

        // Wire format: the colour change survives the projection.
        const projected = projectPublicState(state, 1, "p1");
        const slim = projected.players[0].battlefield.find(
            (c) => c.id === "kavu"
        )!;
        expect(STATIC_EFFECT_CTX.getColors(slim)).toEqual(["W"]);

        // CR 514.2 — "until end of turn" reverts at CLEANUP.
        state.phase = "CLEANUP";
        finalizeCleanup(state);
        expect(STATIC_EFFECT_CTX.getColors(after)).toEqual(["G"]);
    });
});

// Wandering Stream is the only shipped user of the Domain value's `times`
// multiplier (`{ domain: { of: "controller", times: 2 } }`) — the interpreter
// already has a permanent unit test for `times` (ADR 0045 new-construct
// regime); this is the CARD-level wiring assertion (review finding on issue
// #1066 / PR #1091).
describe("Wandering Stream (CR 119.3 life gain, Domain, issue #1066)", () => {
    it("gains 2 life for EACH basic land type controlled (times: 2)", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(plains.id, {
                            id: "ws-pl",
                            controllerId: "p1",
                        }),
                        makeInstance(island.id, {
                            id: "ws-is",
                            controllerId: "p1",
                        }),
                        makeInstance(swamp.id, {
                            id: "ws-sw",
                            controllerId: "p1",
                        }),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, wanderingStream.id, "p1");
        resolveTopOfStack(state);
        expect(state.players[0].life).toBe(26); // 20 + (3 basic types * 2)
    });

    it("gains no life for a player with no basic lands", () => {
        const state = makeState();
        pushSpell(state, wanderingStream.id, "p1");
        resolveTopOfStack(state);
        expect(state.players[0].life).toBe(20);
    });
});

// DSL effects[] card (issue #1283) — the recipient is the ENTERING
// creature's controller, read via `{ ref: "$event.controllerId" }`, not
// Kavu Lair's own controller. External-behavior test kept as-is; it exercises
// the same outcome regardless of resolve()/effects[] internals.
describe("Kavu Lair (CR 603.6a ETB, power 4+ creature, controller draws)", () => {
    it("the entering creature's OWN controller draws, even when it isn't Kavu Lair's controller", () => {
        const lair = makeInstance(kavuLair.id, {
            id: "lair",
            controllerId: "p1",
            ownerId: "p1",
        });
        const bigCreature = makeInstance(blurredMongoose.id, {
            id: "big",
            controllerId: "p2",
            ownerId: "p2",
            power: 4,
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [lair] }),
                makePlayer("p2", {
                    library: [makeInstance(plains.id, { id: "lib-1" })],
                }),
            ],
        });
        state.players[1].battlefield.push(bigCreature);
        state.pendingEvents = [
            {
                type: "PERMANENT_ENTERED",
                instanceId: "big",
                controllerId: "p2",
                types: ["Creature"],
                // CR 613.4 — the effective power `emitPermanentEntered`
                // snapshots on the event.
                power: 4,
            },
        ];
        processPendingActionTriggers(state);
        resolveTopOfStack(state);
        // p2 (the entering creature's controller) draws — NOT p1 (Kavu Lair's
        // controller).
        expect(state.players[1].hand.length).toBe(1);
        expect(state.players[0].hand.length).toBe(0);
    });

    it("does not trigger for a creature under power 4", () => {
        const lair = makeInstance(kavuLair.id, {
            id: "lair",
            controllerId: "p1",
            ownerId: "p1",
        });
        const smallCreature = makeInstance(blurredMongoose.id, {
            id: "small",
            controllerId: "p2",
            ownerId: "p2",
            power: 2,
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [lair] }),
                makePlayer("p2"),
            ],
        });
        state.players[1].battlefield.push(smallCreature);
        state.pendingEvents = [
            {
                type: "PERMANENT_ENTERED",
                instanceId: "small",
                controllerId: "p2",
                types: ["Creature"],
                power: 2,
            },
        ];
        processPendingActionTriggers(state);
        expect(state.stack.length).toBe(0);
    });

    it("triggers for a STORED 2/2 that is EFFECTIVELY 4/4 via +1/+1 counters (CR 603.2 / 613.4, issue #1852)", () => {
        const lair = makeInstance(kavuLair.id, {
            id: "lair",
            controllerId: "p1",
            ownerId: "p1",
        });
        // Base 2/2 already carrying two +1/+1 counters when it lands —
        // mirrors `entersWith.counters`, which the engine applies BEFORE
        // `emitPermanentEntered` runs (a kicked creature entering with
        // counters is the common line this used to miss).
        const counteredCreature = makeInstance(blurredMongoose.id, {
            id: "countered",
            controllerId: "p2",
            ownerId: "p2",
            power: 2,
            toughness: 2,
            counters: { "+1/+1": 2 },
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [lair] }),
                makePlayer("p2", {
                    library: [makeInstance(plains.id, { id: "lib-1" })],
                }),
            ],
        });
        state.players[1].battlefield.push(counteredCreature);
        // Sanity: the layer pipeline really does compute an effective 4.
        expect(getEffectivePower(state, counteredCreature)).toBe(4);
        // Drive the REAL producer, not a hand-built event — the effective-P/T
        // snapshot the condition reads is taken at this chokepoint.
        emitPermanentEntered(state, counteredCreature);
        processPendingActionTriggers(state);
        expect(state.stack.length).toBe(1);
        resolveTopOfStack(state);
        expect(state.players[1].hand.length).toBe(1);
    });
});

// A flying creature with toughness high enough that 4 damage (the kicked
// mode) stays observable as marked damage rather than tripping the lethal-
// damage SBA (which this test deliberately doesn't drive, per the interpreter
// suite's `dealDamage` convention).
const FLYER_ID = "test-inv-green-canopy-flyer";
registerTokenDefinition({
    id: FLYER_ID,
    name: FLYER_ID,
    rarity: "common",
    manaCost: { X: 1, G: 1 },
    types: ["Creature"],
    subtypes: ["Bird"],
    power: 1,
    toughness: 6,
    staticAbilities: ["flying"],
});

describe("Canopy Surge (Kicker {2}, CR 702.33 / 120.1, issue #1097)", () => {
    function castCanopySurge(kicked: boolean): GameState {
        // A flying creature under the CASTER's OWN control (p1) — proves the
        // sweep is controller-agnostic ("each creature with flying", not
        // "each creature YOUR OPPONENT controls"). Without this fixture, a
        // controller-scoped regression (e.g. the sweep accidentally reading
        // only the non-active player's battlefield) would slip through even
        // though every other assertion here stayed green.
        const casterFlyer = makeInstance(FLYER_ID, {
            id: "surge-caster-flyer",
            controllerId: "p1",
            ownerId: "p1",
        });
        const flyer = makeInstance(FLYER_ID, {
            id: "surge-flyer",
            controllerId: "p2",
            ownerId: "p2",
        });
        // Blurred Mongoose has no flying — proves the sweep is selective.
        const grounded = makeInstance(blurredMongoose.id, {
            id: "surge-grounded",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [casterFlyer] }),
                makePlayer("p2", { battlefield: [flyer, grounded] }),
            ],
        });
        const item = pushSpell(state, canopySurge.id, "p1");
        if (kicked) item.kickerPayments = { kicker: 1 };
        resolveTopOfStack(state);
        return state;
    }

    it("unkicked deals 1 damage to each creature with flying and each player", () => {
        const state = castCanopySurge(false);
        expect(state.players[0].life).toBe(19);
        expect(state.players[1].life).toBe(19);
        const casterFlyer = state.players[0].battlefield.find(
            (c) => c.id === "surge-caster-flyer"
        )!;
        expect(casterFlyer.damageMarked ?? 0).toBe(1);
        const flyer = state.players[1].battlefield.find(
            (c) => c.id === "surge-flyer"
        )!;
        expect(flyer.damageMarked ?? 0).toBe(1);
        const grounded = state.players[1].battlefield.find(
            (c) => c.id === "surge-grounded"
        )!;
        expect(grounded.damageMarked ?? 0).toBe(0);
    });

    it("kicked deals 4 damage to each creature with flying and each player instead", () => {
        const state = castCanopySurge(true);
        expect(state.players[0].life).toBe(16);
        expect(state.players[1].life).toBe(16);
        const casterFlyer = state.players[0].battlefield.find(
            (c) => c.id === "surge-caster-flyer"
        )!;
        expect(casterFlyer.damageMarked ?? 0).toBe(4);
        const flyer = state.players[1].battlefield.find(
            (c) => c.id === "surge-flyer"
        )!;
        expect(flyer.damageMarked ?? 0).toBe(4);
        const grounded = state.players[1].battlefield.find(
            (c) => c.id === "surge-grounded"
        )!;
        expect(grounded.damageMarked ?? 0).toBe(0);
    });

    it("wire format — damage to the flying creature and both players survives projectPublicState", () => {
        const state = castCanopySurge(false);
        const projected = projectPublicState(state, 1, "p1");
        expect(projected.players[0].life).toBe(19);
        expect(projected.players[1].life).toBe(19);
        const slimFlyer = projected.players[1].battlefield.find(
            (c) => c.id === "surge-flyer"
        )!;
        expect(slimFlyer.damageMarked ?? 0).toBe(1);
    });
});

describe("Restock (CR 400.7 return, CR 608.2 exile-self, issue #1097)", () => {
    it("returns both targeted graveyard cards to hand and exiles itself instead of the graveyard", () => {
        const gyCardA = makeInstance(blurredMongoose.id, {
            id: "restock-gyA",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const gyCardB = makeInstance(kavuLair.id, {
            id: "restock-gyB",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { graveyard: [gyCardA, gyCardB] }),
                makePlayer("p2"),
            ],
        });
        const item = pushSpell(state, restock.id, "p1", [
            { type: "graveyard-card", id: "restock-gyA", playerId: "p1" },
            { type: "graveyard-card", id: "restock-gyB", playerId: "p1" },
        ]);
        resolveTopOfStack(state);
        expect(state.players[0].hand.map((c) => c.id).sort()).toEqual([
            "restock-gyA",
            "restock-gyB",
        ]);
        // Exiled, not put into the graveyard (CR 608.2 "Exile ~").
        expect(
            state.players[0].graveyard.find((c) => c.id === item.id)
        ).toBeUndefined();
        expect(state.players[0].exile.map((c) => c.id)).toContain(item.id);
    });

    it("wire format — the returned cards and the self-exile survive projectPublicState", () => {
        const gyCardA = makeInstance(blurredMongoose.id, {
            id: "restock-wireA",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const gyCardB = makeInstance(kavuLair.id, {
            id: "restock-wireB",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { graveyard: [gyCardA, gyCardB] }),
                makePlayer("p2"),
            ],
        });
        const item = pushSpell(state, restock.id, "p1", [
            { type: "graveyard-card", id: "restock-wireA", playerId: "p1" },
            { type: "graveyard-card", id: "restock-wireB", playerId: "p1" },
        ]);
        resolveTopOfStack(state);
        const projected = projectPublicState(state, 1, "p1");
        expect(projected.players[0].hand).toHaveLength(2);
        expect(projected.players[0].exile.map((c) => c.id)).toContain(item.id);
    });
});

describe("Elfhame Sanctuary (CR 504.1 skip-draw-step, CR 603.6a upkeep, issue #1097)", () => {
    /** Fires the upkeep trigger by advancing UNTAP → UPKEEP (mirrors Fasting's
     *  harness, `drk/__tests__/white.test.ts`): the phase-begin trigger scan
     *  places `elfhame-sanctuary-upkeep` on the stack, suspended at the head of
     *  the priority window. */
    function enterUpkeep(state: GameState): void {
        advancePhase(state);
        expect(state.phase).toBe("UPKEEP");
    }

    function makeSanctuary() {
        return makeInstance(elfhameSanctuary.id, {
            id: "sanctuary",
            controllerId: "p1",
            ownerId: "p1",
        });
    }

    it("decline: no search, no skip — draws normally next draw step (CR 608.2b)", () => {
        const sanctuary = makeSanctuary();
        const land = makeInstance(plains.id, {
            id: "sanct-land",
            ownerId: "p1",
            zone: "library",
        });
        const filler = makeInstance(kavuChameleon.id, {
            id: "sanct-filler",
            ownerId: "p1",
            zone: "library",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [sanctuary],
                    library: [filler, land],
                }),
                makePlayer("p2"),
            ],
            activePlayerId: "p1",
            turn: 2,
            phase: "UNTAP",
        });
        enterUpkeep(state);
        expect(
            state.stack.some(
                (s) => s.triggeredAbilityId === "elfhame-sanctuary-trigger"
            )
        ).toBe(true);
        resolveTopOfStack(state); // suspends at the cost-free may-pay
        expect(state.pendingChoices?.[0]?.kind).toBe("may-pay");
        applyMayPaySubmit(state, { playerId: "p1", accept: false });
        expect(state.stack).toHaveLength(0);
        expect(state.players[0].hand).toHaveLength(0);
        expect(state.skipDrawStepThisTurn).toBeUndefined();

        advancePhase(state); // UPKEEP → DRAW
        expect(state.phase).toBe("DRAW");
        // Turn-based draw fires normally (no skip armed).
        expect(state.players[0].hand.map((c) => c.id)).toEqual([
            "sanct-filler",
        ]);
    });

    it("accept + found: reveals, hands the land, shuffles, and skips the draw step", () => {
        const sanctuary = makeSanctuary();
        const land = makeInstance(plains.id, {
            id: "sanct-land-2",
            ownerId: "p1",
            zone: "library",
        });
        // A second library card left behind by the search (which only
        // fetches "sanct-land-2") — makes the assertion below sensitive to
        // whether the draw step actually happens: if the skip didn't fire,
        // the turn-based draw would put THIS card into the hand too.
        const filler = makeInstance(kavuChameleon.id, {
            id: "sanct-land-2-filler",
            ownerId: "p1",
            zone: "library",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [sanctuary],
                    library: [land, filler],
                }),
                makePlayer("p2"),
            ],
            activePlayerId: "p1",
            turn: 2,
            phase: "UNTAP",
        });
        enterUpkeep(state);
        resolveTopOfStack(state);
        applyMayPaySubmit(state, { playerId: "p1", accept: true });
        expect(state.pendingChoices?.[0]?.kind).toBe("search-library");
        const head = state.pendingChoices![0];
        applyPendingChoiceSubmit(state, {
            playerId: head.playerId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: ["sanct-land-2"],
        });
        expect(state.players[0].hand.map((c) => c.id)).toEqual([
            "sanct-land-2",
        ]);
        expect(state.players[0].library).toHaveLength(1);
        expect(state.skipDrawStepThisTurn).toEqual(["p1"]);

        advancePhase(state); // UPKEEP → DRAW: the armed skip consumes here,
        // and (CR 500.8) the whole step is bypassed — no priority window for
        // it — so the engine lands straight on PRECOMBAT_MAIN.
        expect(state.phase).toBe("PRECOMBAT_MAIN");
        // Still just the one hand card — no additional draw happened (the
        // filler is still sitting in the library), and the flag is spliced
        // back out (one-shot).
        expect(state.players[0].hand.map((c) => c.id)).toEqual([
            "sanct-land-2",
        ]);
        expect(state.players[0].library).toHaveLength(1);
        expect(state.skipDrawStepThisTurn).toBeUndefined();
    });

    it('accept + no basic land found: still shuffles and STILL skips the draw step (CR 608.2b — "if you do" gates on having searched, not on finding a land)', () => {
        const sanctuary = makeSanctuary();
        // No basic land in the library at all — the search comes up empty.
        const filler = makeInstance(kavuChameleon.id, {
            id: "sanct-nofind-filler",
            ownerId: "p1",
            zone: "library",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [sanctuary],
                    library: [filler],
                }),
                makePlayer("p2"),
            ],
            activePlayerId: "p1",
            turn: 2,
            phase: "UNTAP",
        });
        enterUpkeep(state);
        resolveTopOfStack(state);
        applyMayPaySubmit(state, { playerId: "p1", accept: true });
        expect(state.pendingChoices?.[0]?.kind).toBe("search-library");
        const head = state.pendingChoices![0];
        expect(head.candidateIds).toEqual([]);
        applyPendingChoiceSubmit(state, {
            playerId: head.playerId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: [],
        });
        expect(state.players[0].hand).toHaveLength(0);
        // Searched (found nothing), so "if you do" still fires — the skip is
        // armed regardless of the empty find.
        expect(state.skipDrawStepThisTurn).toEqual(["p1"]);

        advancePhase(state); // UPKEEP → DRAW: fully skipped (CR 500.8), so the
        // engine lands straight on PRECOMBAT_MAIN with no priority window for
        // the (never-entered) draw step.
        expect(state.phase).toBe("PRECOMBAT_MAIN");
        expect(state.players[0].hand).toHaveLength(0);
    });

    it("wire format — the armed skip flag survives projectPublicState (Omit-based passthrough)", () => {
        const sanctuary = makeSanctuary();
        const land = makeInstance(plains.id, {
            id: "sanct-land-wire",
            ownerId: "p1",
            zone: "library",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [sanctuary], library: [land] }),
                makePlayer("p2"),
            ],
            activePlayerId: "p1",
            turn: 2,
            phase: "UNTAP",
        });
        enterUpkeep(state);
        resolveTopOfStack(state);
        applyMayPaySubmit(state, { playerId: "p1", accept: true });
        const head = state.pendingChoices![0];
        applyPendingChoiceSubmit(state, {
            playerId: head.playerId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: ["sanct-land-wire"],
        });
        expect(state.skipDrawStepThisTurn).toEqual(["p1"]);
        const projected = projectPublicState(state, 1, "p1");
        expect(projected.skipDrawStepThisTurn).toEqual(["p1"]);
    });
});

describe("Tangle (CR 615 all-combat prevention + CR 508.1/502.1 attacker untap-lock, issue #1097)", () => {
    it("prevents all combat damage this turn", () => {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        pushSpell(state, tangle.id, "p1");
        resolveTopOfStack(state);
        expect(state.preventAllCombatDamageThisTurn).toBe(true);
    });

    it("arms skipNextUntap on each ATTACKING creature, leaving a non-attacker untouched", () => {
        const attacker = makeInstance(blurredMongoose.id, {
            id: "tangle-attacker",
            controllerId: "p2",
            ownerId: "p2",
            isAttacking: true,
        });
        const bystander = makeInstance(kavuChameleon.id, {
            id: "tangle-bystander",
            controllerId: "p2",
            ownerId: "p2",
        });
        // An attacker under the CASTER's own control too — proves the sweep
        // is controller-agnostic ("each attacking creature", not "each
        // creature your opponent attacked with").
        const casterAttacker = makeInstance(blurredMongoose.id, {
            id: "tangle-caster-attacker",
            controllerId: "p1",
            ownerId: "p1",
            isAttacking: true,
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [casterAttacker] }),
                makePlayer("p2", { battlefield: [attacker, bystander] }),
            ],
        });
        pushSpell(state, tangle.id, "p1");
        resolveTopOfStack(state);
        expect(
            state.players[1].battlefield.find(
                (c) => c.id === "tangle-attacker"
            )!.skipNextUntap
        ).toBe(true);
        expect(
            state.players[0].battlefield.find(
                (c) => c.id === "tangle-caster-attacker"
            )!.skipNextUntap
        ).toBe(true);
        expect(
            state.players[1].battlefield.find(
                (c) => c.id === "tangle-bystander"
            )!.skipNextUntap
        ).toBeUndefined();
    });

    it("wire format — the armed skipNextUntap flags survive projectPublicState", () => {
        const attacker = makeInstance(blurredMongoose.id, {
            id: "tangle-wire-attacker",
            controllerId: "p2",
            ownerId: "p2",
            isAttacking: true,
        });
        const bystander = makeInstance(kavuChameleon.id, {
            id: "tangle-wire-bystander",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", { battlefield: [attacker, bystander] }),
            ],
        });
        pushSpell(state, tangle.id, "p1");
        resolveTopOfStack(state);
        const projected = projectPublicState(state, 1, "p1");
        expect(projected.preventAllCombatDamageThisTurn).toBe(true);
        const slimAttacker = projected.players[1].battlefield.find(
            (c) => c.id === "tangle-wire-attacker"
        )!;
        expect(slimAttacker.skipNextUntap).toBe(true);
        const slimBystander = projected.players[1].battlefield.find(
            (c) => c.id === "tangle-wire-bystander"
        )!;
        expect(slimBystander.skipNextUntap).toBeUndefined();
    });
});

describe("Quirion Elves (CR 700.2c ETB colour choice + CR 605.1a two mana abilities, issue #1097)", () => {
    it("getActivatedManaColor resolves the FIXED {G} ability (first manaProduced ability)", () => {
        const elf = makeInstance(quirionElves.id, {
            id: "qe-color",
            chosenModeId: "R",
        });
        expect(hasManaAbility(elf)).toBe(true);
        expect(getActivatedManaColor(elf)).toBe("G");
    });

    it.each([
        ["W", { W: 1 }],
        ["U", { U: 1 }],
        ["B", { B: 1 }],
        ["R", { R: 1 }],
        ["G", { G: 1 }],
    ] as const)(
        "getDynamicManaChoices reads the stored chosenModeId (%s)",
        (color, expected) => {
            const elf = makeInstance(quirionElves.id, {
                id: "qe-dyn",
                chosenModeId: color,
            });
            const state = makeState({
                players: [
                    makePlayer("p1", { battlefield: [elf] }),
                    makePlayer("p2"),
                ],
            });
            const battlefields = state.players.map((p) => ({
                playerId: p.id,
                battlefield: p.battlefield,
            }));
            expect(getDynamicManaChoices(elf, "p1", battlefields)).toEqual([
                expected,
            ]);
            expect(getEffectiveManaChoices(elf, "p1", battlefields)).toEqual([
                expected,
            ]);
        }
    );

    // CR 106.5 — a permanent that became a Quirion Elves after entering made no
    // choice: "the chosen color" is undefined, and that is no mana, not {G}.
    it("offers nothing when no colour was ever stored (CR 106.5)", () => {
        const elf = makeInstance(quirionElves.id, { id: "qe-no-choice" });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [elf] }),
                makePlayer("p2"),
            ],
        });
        const battlefields = state.players.map((p) => ({
            playerId: p.id,
            battlefield: p.battlefield,
        }));
        expect(getDynamicManaChoices(elf, "p1", battlefields)).toEqual([]);
    });

    it("getManaTapOptionsDetailed unifies both abilities into one 2-option tap picker", () => {
        const elf = makeInstance(quirionElves.id, {
            id: "qe-options",
            chosenModeId: "U",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [elf] }),
                makePlayer("p2"),
            ],
        });
        const battlefields = state.players.map((p) => ({
            playerId: p.id,
            battlefield: p.battlefield,
        }));
        const options = getManaTapOptionsDetailed(elf, "p1", battlefields);
        expect(options).toEqual([
            {
                mana: { G: 1 },
                source: { kind: "activated", abilityId: "quirion-elves-mana" },
            },
            {
                mana: { U: 1 },
                source: {
                    kind: "activated",
                    abilityId: "quirion-elves-mana-2",
                    choiceIndex: 0,
                },
            },
        ]);
    });

    it("wire format: chosenModeId + the derived mana choices survive projectPublicState", () => {
        const elf = makeInstance(quirionElves.id, {
            id: "qe-wire",
            controllerId: "p1",
            chosenModeId: "B",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [elf] }),
                makePlayer("p2"),
            ],
        });
        const battlefields = state.players.map((p) => ({
            playerId: p.id,
            battlefield: p.battlefield,
        }));
        const onFat = getEffectiveManaChoices(elf, "p1", battlefields);
        expect(onFat).toEqual([{ B: 1 }]);

        const projected = projectPublicState(state, 1, "p1");
        const slimElf = projected.players[0].battlefield.find(
            (c) => c.id === "qe-wire"
        )! as unknown as CardInstanceState;
        expect(slimElf.chosenModeId).toBe("B");
        const onWire = getEffectiveManaChoices(
            slimElf,
            "p1",
            projected.players.map((p) => ({
                playerId: p.id,
                battlefield: p.battlefield as unknown as CardInstanceState[],
            }))
        );
        expect(onWire).toEqual(onFat);
    });
});

// ---------------------------------------------------------------------------
// Verduran Emissary — single Kicker, ETB destroy-target-artifact, can't be
// regenerated (issue #1328, decomposed from #1086). Same auto-generated DSL
// smoke sweep skip as Benalish Emissary / Shivan Emissary ("construct 'if'
// branches on a runtime predicate — covered by the card's own tests") — this
// hand-written suite is the required proof obligation. Same Waterspout
// Elemental / Thunderscape Battlemage template — see
// `inv/__tests__/white.test.ts`'s Benalish Emissary describe block for the
// full precedent chain; not re-derived here.
//
// Kicker cost VERIFIED against Scryfall (`cards/named?exact=Verduran+
// Emissary&set=inv`) as `{1}{R}` — the card splashes red off a green base,
// NOT `{1}{G}`.
// ---------------------------------------------------------------------------

const VE_ARTIFACT_ID = "test-verduran-emissary-artifact";
registerTokenDefinition({
    id: VE_ARTIFACT_ID,
    name: VE_ARTIFACT_ID,
    rarity: "common",
    manaCost: { X: 1 },
    types: ["Artifact"],
});

describe("Verduran Emissary (single Kicker ETB — destroy target artifact, issue #1328)", () => {
    it("unkicked: the ETB trigger never even reaches the stack (CR 603.4 check-time gate)", () => {
        const target = makeInstance(VE_ARTIFACT_ID, {
            id: "ve-target-1",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", { battlefield: [target] }),
            ],
        });
        pushSpell(state, verduranEmissary.id, "p1"); // no kickerPayments — unkicked
        resolveTopOfStack(state);
        expect(state.stack).toHaveLength(0);
        expect(
            state.players[1].battlefield.some((c) => c.id === "ve-target-1")
        ).toBe(true);
    });

    it("kicked: the ETB trigger destroys the announced artifact target, can't be regenerated", () => {
        const emissary = makeInstance(verduranEmissary.id, {
            id: "ve-kicked",
            controllerId: "p1",
            ownerId: "p1",
        });
        const target = makeInstance(VE_ARTIFACT_ID, {
            id: "ve-target-2",
            controllerId: "p2",
            ownerId: "p2",
            regenerationShields: 1,
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [emissary] }),
                makePlayer("p2", { battlefield: [target] }),
            ],
        });
        (
            emissary as CardInstanceState & {
                kickerPayments?: Record<string, number>;
            }
        ).kickerPayments = { kicker: 1 };
        resolveTrigger(
            state,
            emissary,
            "verduran-emissary-trigger",
            {
                type: "PERMANENT_ENTERED",
                instanceId: emissary.id,
                controllerId: emissary.controllerId,
                types: emissary.types,
            } as StackItem["triggerEvent"],
            [{ type: "permanent", id: "ve-target-2" }]
        );
        // Destroyed despite the regeneration shield — cantBeRegenerated: true.
        expect(
            state.players[1].battlefield.some((c) => c.id === "ve-target-2")
        ).toBe(false);
        expect(
            state.players[1].graveyard.some((c) => c.id === "ve-target-2")
        ).toBe(true);
    });

    // Defense in depth (CR 707.10), same shape as Benalish Emissary.
    it("resolution-time gate: forced onto the stack unkicked, the destroy still does not fire", () => {
        const emissary = makeInstance(verduranEmissary.id, {
            id: "ve-unkicked-forced",
            controllerId: "p1",
            ownerId: "p1",
        });
        const target = makeInstance(VE_ARTIFACT_ID, {
            id: "ve-target-3",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [emissary] }),
                makePlayer("p2", { battlefield: [target] }),
            ],
        });
        resolveTrigger(
            state,
            emissary,
            "verduran-emissary-trigger",
            {
                type: "PERMANENT_ENTERED",
                instanceId: emissary.id,
                controllerId: emissary.controllerId,
                types: emissary.types,
            } as StackItem["triggerEvent"],
            [{ type: "permanent", id: "ve-target-3" }]
        );
        expect(
            state.players[1].battlefield.some((c) => c.id === "ve-target-3")
        ).toBe(true);
    });
});

describe("Thicket Elemental (Kicker ETB, reveal until a creature, shuffle the rest back; CR 603.4 / 701.20a / 701.24a, issue #2058)", () => {
    /** Thicket Elemental cast (kicked or not) over a library of two lands
     *  above a creature above a land; resolves the creature spell, leaving
     *  any ETB trigger on the stack. */
    function castThicket(kicked: boolean): GameState {
        const library = (
            [
                ["te-land-1", plains.id],
                ["te-land-2", plains.id],
                ["te-creature", kavuChameleon.id],
                ["te-land-3", plains.id],
            ] as const
        ).map(([id, defId]) =>
            makeInstance(defId, { id, ownerId: "p1", zone: "library" })
        );
        const state = makeState({
            players: [makePlayer("p1", { library }), makePlayer("p2")],
        });
        const item = pushSpell(state, thicketElemental.id, "p1");
        if (kicked) item.kickerPayments = { kicker: 1 };
        resolveTopOfStack(state);
        return state;
    }

    it("unkicked: the ETB trigger never reaches the stack and the library is untouched (CR 603.4)", () => {
        const state = castThicket(false);
        expect(state.stack).toHaveLength(0);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.players[0].library.map((c) => c.id)).toEqual([
            "te-land-1",
            "te-land-2",
            "te-creature",
            "te-land-3",
        ]);
    });

    it("kicked + accept: the first creature card enters, the revealed lands are shuffled back into the library", () => {
        const state = castThicket(true);
        expect(state.stack.map((s) => s.triggeredAbilityId)).toEqual([
            "thicket-elemental-kicked",
        ]);
        resolveTopOfStack(state); // suspends at the cost-free "you may"
        expect(state.pendingChoices?.[0]?.kind).toBe("may-pay");
        applyMayPaySubmit(state, { playerId: "p1", accept: true });
        const p1 = state.players[0];
        expect(p1.battlefield.map((c) => c.id).sort()).toEqual(
            [
                "te-creature",
                p1.battlefield.find((c) => c.card.id === thicketElemental.id)!
                    .id,
            ].sort()
        );
        expect(p1.library.map((c) => c.id).sort()).toEqual([
            "te-land-1",
            "te-land-2",
            "te-land-3",
        ]);
        expect(p1.graveyard.map((c) => c.id)).toEqual([]);
        for (const card of p1.library) {
            expect(card.knownTo ?? [], `knowledge of ${card.id}`).toEqual([]);
        }
    });

    it("kicked + decline: nothing is revealed and nothing moves", () => {
        const state = castThicket(true);
        resolveTopOfStack(state);
        applyMayPaySubmit(state, { playerId: "p1", accept: false });
        expect(state.stack).toHaveLength(0);
        expect(state.pendingReveals ?? []).toHaveLength(0);
        expect(state.players[0].library.map((c) => c.id)).toEqual([
            "te-land-1",
            "te-land-2",
            "te-creature",
            "te-land-3",
        ]);
    });
});

// ---------------------------------------------------------------------------
// Saproling Infestation — "Whenever a player kicks a spell, you create a 1/1
// green Saproling creature token." (CR 702.33d kicker + CR 603.2 triggered
// abilities, issue #1097.) The `SPELL_KICKED` event's own producer census
// lives in `convex/gre/__tests__/spellKickedEvent.test.ts`; these tests are
// the CARD's side — that the trigger fires symmetrically, once per kick, and
// reaches the UI through the real client reducer.
// ---------------------------------------------------------------------------
describe("Saproling Infestation (CR 702.33d / 603.2)", () => {
    function boardWithInfestation(controllerId: string) {
        const infest = makeInstance(saprolingInfestation.id, {
            controllerId,
            ownerId: controllerId,
            id: "infest-1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: controllerId === "p1" ? [infest] : [],
                }),
                makePlayer("p2", {
                    battlefield: controllerId === "p2" ? [infest] : [],
                }),
            ],
        });
        return { state, infest };
    }

    function kickEvent(casterId: string): StackItem["triggerEvent"] {
        return {
            type: "SPELL_KICKED",
            casterId,
            spellInstanceId: "some-spell",
            spellCardId: burstLightning.id,
            kickerId: "kicker",
            spellTypes: ["Instant"],
            spellSubtypes: [],
            spellColors: ["R"],
        } as StackItem["triggerEvent"];
    }

    it("creates one 1/1 green Saproling for its CONTROLLER when a player kicks", () => {
        const { state, infest } = boardWithInfestation("p1");
        resolveTrigger(
            state,
            infest,
            "saproling-infestation-kicked",
            kickEvent("p1")
        );
        const tokens = state.players[0].battlefield.filter(
            (c) => c.id !== "infest-1"
        );
        expect(tokens).toHaveLength(1);
        expect(tokens[0].isToken).toBe(true);
        expect(tokens[0].power).toBe(1);
        expect(tokens[0].toughness).toBe(1);
        expect(tokens[0].subtypes).toContain("Saproling");
        // The instance stores only `card: { id }` — name/colour/art live on
        // the synthesized token definition the registry hands the client.
        const tokenDef = getDefinition((tokens[0].card as { id: string }).id);
        expect(tokenDef.name).toBe("Saproling");
        expect(getCardColors(tokenDef)).toEqual(["G"]);
        // CR 111 token art — never resolved engine-side (ADR 0140 §6): the
        // token only records the printing it was made from, and the client
        // picks that edition's Token Print.
        expect(tokenDef.imagePrintId).toBeUndefined();
        expect(tokens[0].sourcePrintId).toBe(saprolingInfestation.id);
    });

    it("is SYMMETRIC — the OPPONENT's kick still gives the controller the token (CR 603.2)", () => {
        // Drives the REAL trigger scan (emit → collectTriggers → `matches`),
        // not a hand-pushed stack item: a hand-push bypasses `matches`
        // entirely, so it could not tell a symmetric ability from one gated on
        // the controller's own kick.
        const infest = makeInstance(saprolingInfestation.id, {
            controllerId: "p2",
            ownerId: "p2",
            id: "infest-sym",
        });
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", { battlefield: [infest] }),
            ],
        });
        // p1 kicks; the enchantment belongs to p2, and "you" is p2.
        const chalice: StackItem = {
            ...makeInstance(everflowingChalice.id, {
                controllerId: "p1",
                ownerId: "p1",
                zone: "stack",
                id: "chalice-sym",
            }),
            castById: "p1",
            kickerPayments: { kicker: 1 },
        };
        state.stack.push(chalice);
        emitSpellCastEvent(state, chalice);
        processPendingActionTriggers(state);

        const triggers = state.stack.filter(
            (s) => s.triggeredAbilityId === "saproling-infestation-kicked"
        );
        expect(triggers).toHaveLength(1);
        // The trigger belongs to the ENCHANTMENT's controller, not the kicker.
        expect(triggers[0].controllerId).toBe("p2");
        resolveTopOfStack(state);
        expect(
            state.players[1].battlefield.filter((c) => c.id !== "infest-sym")
        ).toHaveLength(1);
        expect(state.players[0].battlefield).toHaveLength(0);
    });

    it("N kicks make N Saprolings — Multikicker end to end (CR 702.33c/d)", () => {
        // The real path: a kicked cast emits one event per kick, the trigger
        // scan turns each into its own stack object, and each resolves to a
        // token. Everflowing Chalice is "Multikicker {2}", non-targeted, so a
        // Multikicker-3 cast is three kicks.
        const infest = makeInstance(saprolingInfestation.id, {
            controllerId: "p1",
            ownerId: "p1",
            id: "infest-multi",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [infest] }),
                makePlayer("p2"),
            ],
        });
        const chalice: StackItem = {
            ...makeInstance(everflowingChalice.id, {
                controllerId: "p1",
                ownerId: "p1",
                zone: "stack",
                id: "chalice-1",
            }),
            castById: "p1",
            kickerPayments: { kicker: 3 },
        };
        state.stack.push(chalice);
        emitSpellCastEvent(state, chalice);
        processPendingActionTriggers(state);

        const triggers = state.stack.filter(
            (s) => s.triggeredAbilityId === "saproling-infestation-kicked"
        );
        expect(triggers).toHaveLength(3);
        for (let i = 0; i < 3; i++) resolveTopOfStack(state);
        expect(
            state.players[0].battlefield.filter((c) => c.id !== "infest-multi")
        ).toHaveLength(3);
    });
});

// Kavu Titan exercises the kicker → entersWith-counters →
// wasKicked-gated keyword-grant chain — the exact Pouncing Kavu template
// (inv/red.cards.ts, issue #1716), corrected onto this card in place of the old
// marker's (wrong) `grantAbility`-on-a-conditional-ETB-trigger sketch (issue
// #2761): that shape would reopen a stack window where the creature is on
// the battlefield without trample before a trigger resolves, exactly the bug
// `entersWith.counters` exists to avoid for the counters half.
describe("Kavu Titan (Kicker → three +1/+1 counters + trample; CR 702.33 / 122.1 / 702.19, issue #2761)", () => {
    function enterKicked(kicked: boolean): GameState {
        const state = makeState();
        const item = pushSpell(state, kavuTitan.id, "p1");
        if (kicked) item.kickerPayments = { kicker: 1 };
        resolveTopOfStack(state);
        return state;
    }

    it("kicked: enters with three +1/+1 counters and trample", () => {
        const state = enterKicked(true);
        const titan = state.players[0].battlefield.find(
            (c) => c.card.id === kavuTitan.id
        )!;
        expect(titan.counters?.["+1/+1"]).toBe(3);
        expect(titan.wasKicked).toBe(true);
        expect(titan.staticAbilities).toContain("trample");
    });

    it("not kicked: no counters, no trample, wasKicked unset", () => {
        const state = enterKicked(false);
        const titan = state.players[0].battlefield.find(
            (c) => c.card.id === kavuTitan.id
        )!;
        expect(titan.counters?.["+1/+1"] ?? 0).toBe(0);
        expect(titan.wasKicked).toBeUndefined();
        expect(titan.staticAbilities).not.toContain("trample");
    });

    // Revert-sensitive regression: gating the grant on the +1/+1 counter
    // COUNT rather than `wasKicked` would let an unrelated pump spell forge
    // trample on a never-kicked Titan. Forces a re-materialization
    // (`stopApplyingStaticEffects` + `beginApplyingStaticEffects`) against the
    // real production apply path.
    it("(regression) unkicked, later pumped to 3+ +1/+1 counters externally: still does not gain trample", () => {
        const state = enterKicked(false);
        const titan = state.players[0].battlefield.find(
            (c) => c.card.id === kavuTitan.id
        )!;
        expect(titan.staticAbilities).not.toContain("trample");
        titan.counters = { "+1/+1": 3 };
        stopApplyingStaticEffects(state, titan);
        beginApplyingStaticEffects(state, titan);
        expect(titan.staticAbilities).not.toContain("trample");
    });

    it("wire format: trample survives projection", () => {
        const state = enterKicked(true);
        const titan = state.players[0].battlefield.find(
            (c) => c.card.id === kavuTitan.id
        )!;
        const projected = projectPublicState(state, 1, "p1");
        const slimTitan = projected.players[0].battlefield.find(
            (c) => c.id === titan.id
        )!;
        expect(slimTitan.staticAbilities).toContain("trample");
    });
});

// Rooting Kavu's "you may exile it" reads the DYING creature's own identity
// (LKI, `DeadCreatureLKI`), which the DSL `effects[]` path cannot reach at
// all (`diedTrigger`'s own doc comment; the implicit `$source` binding is
// battlefield-scoped and the creature has already left by the time this
// trigger resolves, CR 700.4) — genuinely a `resolve()` protocol card, not
// the old marker's `mayPay` → `exileSelf` → `forEach` DSL sketch (`exileSelf`
// only redirects a resolving SPELL's own destination, CR 608.2m; it is a
// no-op for an ability). Per gre-development.md's own per-Op regime, a bare
// `resolve()` body earns a hand-written test.
describe("Rooting Kavu (dies → may exile it → shuffle graveyard creatures into library, CR 603.2/700.4/701.20, issue #2761)", () => {
    function setup(): { state: GameState; kavu: CardInstanceState } {
        const kavu = makeInstance(rootingKavu.id, {
            id: "kavu",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [kavu] }),
                makePlayer("p2"),
            ],
        });
        return { state, kavu };
    }

    it("accepting: exiles itself and shuffles other graveyard creature cards into the library (leaves noncreature cards behind)", () => {
        const { state, kavu } = setup();
        const otherCreature = makeInstance(quirionElves.id, {
            id: "other-creature",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const noncreature = makeInstance(restock.id, {
            id: "noncreature",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        state.players[0].graveyard.push(otherCreature, noncreature);
        removePermanentTo(state, kavu.id, "graveyard", "destroy");
        processPendingActionTriggers(state);
        expect(state.stack).toHaveLength(1);
        resolveTopOfStack(state);
        applyMayPaySubmit(state, { playerId: "p1", accept: true });

        // Rooting Kavu itself is exiled, not left in the graveyard.
        expect(state.players[0].exile?.some((c) => c.id === kavu.id)).toBe(
            true
        );
        expect(state.players[0].graveyard.some((c) => c.id === kavu.id)).toBe(
            false
        );
        // The other creature card moved from graveyard to library.
        expect(
            state.players[0].graveyard.some((c) => c.id === "other-creature")
        ).toBe(false);
        expect(
            state.players[0].library.some((c) => c.id === "other-creature")
        ).toBe(true);
        // The noncreature card is untouched — still in the graveyard.
        expect(
            state.players[0].graveyard.some((c) => c.id === "noncreature")
        ).toBe(true);
    });

    it("declining: stays in the graveyard, no shuffle", () => {
        const { state, kavu } = setup();
        removePermanentTo(state, kavu.id, "graveyard", "destroy");
        processPendingActionTriggers(state);
        resolveTopOfStack(state);
        applyMayPaySubmit(state, { playerId: "p1", accept: false });
        expect(state.players[0].graveyard.some((c) => c.id === kavu.id)).toBe(
            true
        );
        expect(state.players[0].exile?.some((c) => c.id === kavu.id)).toBe(
            false
        );
    });
});
