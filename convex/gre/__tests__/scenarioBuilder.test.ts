// Pure `buildStateFromScenario` builder (issue #1424, PRD #1423).
//
// Factored out of the `debugSetupScenario` Convex mutation
// (`convex/game.ts`) so it's callable from vitest with no Convex runtime.
// The mutation now delegates its ENTIRE state-construction logic to this
// function — these tests are the source of truth for that logic, no longer
// exercised only indirectly through a Convex mutation test. Representative
// `ScenarioSpec`s cover cards/zones, phase, landCount and rngSeed (the
// acceptance criteria's named axes), plus the base-state-is-not-mutated
// contract the pure signature promises.

import { describe, expect, it } from "vitest";
import {
    assertLiveGameCanContinue,
    assertLoadableIntoLiveGame,
    buildStateFromScenario,
    RESTRICTED_MANA_KEY_DISPOSITION,
    specFromState,
} from "../scenarioBuilder";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { giantGrowth } from "../../cards/sets/lea/green.cards";
import { gaeasTouch } from "../../cards/sets/drk/green.cards";
import { lightningBolt } from "../../cards/sets/lea/red.cards";
const prodigalSorcerer = getDefinition("e4dc1103-7bf1-47f6-9006-d3ed9ccd7a6a");
import { arboria } from "../../cards/sets/leg/green.cards";
import { rasputinDreamweaver } from "../../cards/sets/leg/multicolor.cards";
import { fatalPush } from "../../cards/sets/aer/black.cards";
import { getCardByName } from "../../cards";
import { startingTown } from "../../cards/sets/fin/colorless.cards";
import {
    animateDead,
    simulacrum,
    zombieMaster,
} from "../../cards/sets/lea/black.cards";
import { onceUponATime } from "../../cards/sets/eld/green.cards";
import {
    getDefinition,
    tokenDefinitionId,
    tryGetDefinition,
} from "../../cards";
import { findTokenSpec } from "../../cards/tokenCatalogue";
import { projectFullState, projectPublicState } from "../../gameProjections";
import {
    addCounterToCard,
    animatePermanentAsCreature,
    applyColorOverrideToPermanent,
    buildSpellContext,
    emitSpellCastEvent,
    resolveTopOfStack,
    shouldEnterTapped,
} from "../state";
import { advancePhase } from "../phases";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition, CardType } from "../../cards/types";
import { deriveLayer6 } from "../layer6";
import { getEffectivePower, getEffectiveToughness } from "../layers";
import { getEffectiveColors } from "../../cards/effectiveColors";
import { mishrasFactory } from "../../cards/sets/atq/colorless.cards";
import { creepingTarPit } from "../../cards/sets/wwk/colorless.cards";
import type { ContinuousEffect } from "../continuousEffects";
import type { AnimateSpec } from "../../cards/types";
import {
    NO_TARGETING_SOURCE,
    getLegalActions,
    getLegalTargets,
    raiseTriggerTargetSelection,
} from "../rules";
import { PLACEHOLDER_CARD_ID } from "../constants";
import { collectTriggers } from "../triggers";
import { validateAttackerEligibility } from "../combat";
import type {
    CardInstanceState,
    GameState,
    PendingChoice,
    PlayerState,
} from "../state";
import type { GameEvent } from "../../cards/types";
import {
    normalizeScenarioSpec,
    type ScenarioSpec,
} from "../../debugScenarioSpec";
import { removedKeywordRows } from "../../cards/__tests__/setup.helper";
import { checkStateBasedActions } from "../sba";

// Registry seam (ADR 0114): the hand-written modules are retired.
const fear = () => getDefinition("0cd927be-e63f-4371-a1d8-7a0489cb187e");

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");
const hillGiant = () => getDefinition("0ddb98e8-13fe-4786-83f7-b72c56db135a");
const forest = () => getDefinition("6f1c8cb0-38eb-408b-94e8-16db83999b3b");
const scatheZombies = () =>
    getDefinition("e9be6dcf-5e25-4b8c-9cd0-badf3771f81e");
const shivanDragon = () =>
    getDefinition("fefbf149-f988-4f8b-9f53-56f5878116a6");
const grapeshot = () => getDefinition("4ee33cb6-768e-44a0-b6f4-b8638aa84330");

/** A live position at DECLARE_BLOCKERS with the attack declared and confirmed
 *  and one blocker locked in (CR 508.1 / 509.1) — the class of board
 *  `specFromState` refused outright before issue #3458. Built by hand rather
 *  than through the builder's own combat seed, so the lowering is read against
 *  a state it did not produce. */
function declaredCombatState(): GameState {
    const state = buildStateFromScenario(makeState(), {
        cards: [
            { name: grizzlyBears().name, owner: "me", tapped: true },
            { name: shivanDragon().name, owner: "opp" },
        ],
        phase: "DECLARE_BLOCKERS",
    });
    const attacker = state.players[0].battlefield[0];
    const blocker = state.players[1].battlefield[0];
    attacker.isAttacking = true;
    attacker.hasAttackedThisTurn = true;
    blocker.isBlocking = true;
    blocker.hasBlockedThisTurn = true;
    state.creatureAttackedThisTurn = true;
    state.combat = {
        attackerIds: [attacker.id],
        confirmed: true,
        blockerAssignments: { [blocker.id]: [attacker.id] },
        blockersConfirmed: true,
        blockedAttackerIds: [attacker.id],
    };
    return state;
}

describe("buildStateFromScenario (issue #1424)", () => {
    // CR 122.1 (issue #1969) — a debug scenario must be able to START at a
    // scaled experience total, otherwise the only way to see Otharri make more
    // than one token is to attack twice by hand. Part of the mechanic, not a
    // follow-up: the debug-scenario surface is one of the surfaces a whole
    // mechanic ships on.
    it("seeds experience counters on both seats (CR 122.1)", () => {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [],
            experience: { me: 3, opp: 1 },
        };

        const state = buildStateFromScenario(base, spec);

        expect(state.players[0].experienceCounters).toBe(3);
        expect(state.players[1].experienceCounters).toBe(1);
        // Never confused with the sibling player-counter scalars.
        expect(state.players[0].poisonCounters).toBeUndefined();
        expect(state.players[0].energyCounters).toBeUndefined();
    });

    it("leaves experience counters absent when the spec omits them", () => {
        const state = buildStateFromScenario(makeState(), { cards: [] });
        expect(state.players[0].experienceCounters).toBeUndefined();
        expect(state.players[1].experienceCounters).toBeUndefined();
    });

    // CR 107.14 — the pool an {E} cost is paid from. A rebuild that drops it
    // turns "pay any amount of {E}" into "pay 0", a decision with one answer.
    it("round-trips energy counters on both seats through specFromState (CR 107.14)", () => {
        const base = makeState();
        const state = buildStateFromScenario(base, {
            cards: [],
            energy: { me: 4, opp: 2 },
        });
        expect(state.players[0].energyCounters).toBe(4);
        expect(state.players[1].energyCounters).toBe(2);
        expect(state.players[0].experienceCounters).toBeUndefined();

        const { spec, dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });
        expect(spec.energy).toEqual({ me: 4, opp: 2 });
        expect(dropped.some((note) => note.includes("energyCounters"))).toBe(
            false
        );

        const rebuilt = buildStateFromScenario(base, spec);
        expect(rebuilt.players[0].energyCounters).toBe(4);
        expect(rebuilt.players[1].energyCounters).toBe(2);
    });

    it("leaves energy counters absent when the spec omits them", () => {
        const state = buildStateFromScenario(makeState(), { cards: [] });
        expect(state.players[0].energyCounters).toBeUndefined();
        expect(
            specFromState(state, { mySeatId: state.players[0].id }).spec.energy
        ).toBeUndefined();
    });

    // CR 119.1 (issue #2147) — every blade entry depending on a life total
    // (chump-block vs. race, burn the creature vs. the face, any lethal
    // check) was unpinnable before this: the built board always opened at
    // the base state's default life regardless of what the scenario asked
    // for.
    it("seeds life totals on both seats (CR 119.1)", () => {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [],
            life: { me: 4, opp: 17 },
        };

        const state = buildStateFromScenario(base, spec);

        expect(state.players[0].life).toBe(4);
        expect(state.players[1].life).toBe(17);
    });

    it("seeds only the requested seat, leaving the other at the base default", () => {
        const base = makeState();
        expect(base.players[0].life).toBe(20);
        expect(base.players[1].life).toBe(20);

        const state = buildStateFromScenario(base, {
            cards: [],
            life: { me: 3 },
        });

        expect(state.players[0].life).toBe(3);
        expect(state.players[1].life).toBe(20);
    });

    it("leaves life at the base state's default when the spec omits `life` entirely", () => {
        const state = buildStateFromScenario(makeState(), { cards: [] });
        expect(state.players[0].life).toBe(20);
        expect(state.players[1].life).toBe(20);
    });

    it("honors an explicit 0 life (a degenerate lethal-check position, not 'absent')", () => {
        const state = buildStateFromScenario(makeState(), {
            cards: [],
            life: { me: 0 },
        });
        expect(state.players[0].life).toBe(0);
        expect(state.players[1].life).toBe(20);
    });

    it("places cards into the requested zones for the requested owner", () => {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [
                { name: grizzlyBears().name, owner: "me", zone: "battlefield" },
                { name: grizzlyBears().name, owner: "opp", zone: "hand" },
            ],
        };

        const state = buildStateFromScenario(base, spec);

        expect(state.players[0].battlefield).toHaveLength(1);
        expect(
            (state.players[0].battlefield[0].card as { id: string }).id
        ).toBe(grizzlyBears().id);
        expect(state.players[0].battlefield[0].controllerId).toBe(
            state.players[0].id
        );
        expect(state.players[1].hand).toHaveLength(1);
        expect((state.players[1].hand[0].card as { id: string }).id).toBe(
            grizzlyBears().id
        );
    });

    it("honors `tapped` and `count`, and resets zones the scenario didn't touch", () => {
        const base = makeState({
            players: [
                makePlayer("p1", {
                    // A stale battlefield/graveyard from before the scenario
                    // was applied — must be cleared, not merged.
                    battlefield: [
                        {
                            id: "stale",
                            card: { id: grizzlyBears().id },
                            types: ["Creature"],
                            subtypes: [],
                            staticAbilities: [],
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "battlefield",
                            isTapped: false,
                        },
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        const spec: ScenarioSpec = {
            cards: [
                {
                    name: grizzlyBears().name,
                    owner: "me",
                    zone: "battlefield",
                    tapped: true,
                    count: 3,
                },
            ],
        };

        const state = buildStateFromScenario(base, spec);

        expect(state.players[0].battlefield).toHaveLength(3);
        expect(
            state.players[0].battlefield.every((c) => c.isTapped === true)
        ).toBe(true);
        // The stale pre-scenario instance must be gone, not merged in.
        expect(state.players[0].battlefield.some((c) => c.id === "stale")).toBe(
            false
        );
    });

    it("seeds `landCount` basic lands per player, colour-matched to the placed cards", () => {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [{ name: shivanDragon().name, owner: "me" }],
            landCount: 4,
        };

        const state = buildStateFromScenario(base, spec);

        // 1 Shivan Dragon + 4 lands on "me"'s battlefield; 4 lands on "opp"'s.
        expect(state.players[0].battlefield).toHaveLength(5);
        expect(state.players[1].battlefield).toHaveLength(4);
        const lands = state.players[0].battlefield.filter(
            (c) => (c.card as { id: string }).id !== shivanDragon().id
        );
        expect(lands).toHaveLength(4);
        // Shivan Dragon is mono-red — the seeded basics must be Mountains.
        for (const land of lands) {
            expect(land.subtypes).toContain("Mountain");
        }
    });

    it("sets `phase` and `turn`, seeding combat state for DECLARE_ATTACKERS", () => {
        const base = makeState({ phase: "PRECOMBAT_MAIN", turn: 1 });
        const spec: ScenarioSpec = {
            cards: [],
            phase: "DECLARE_ATTACKERS",
            turn: 5,
        };

        const state = buildStateFromScenario(base, spec);

        expect(state.phase).toBe("DECLARE_ATTACKERS");
        expect(state.turn).toBe(5);
        expect(state.combat).toEqual({
            attackerIds: [],
            confirmed: false,
            blockerAssignments: {},
            blockersConfirmed: false,
        });
    });

    it("clears a stale `combat` inherited from a mid-combat base state when the target phase doesn't re-seed it (issue #1432 review finding #3)", () => {
        const base = makeState({
            phase: "DECLARE_BLOCKERS",
            combat: {
                attackerIds: ["stale-attacker"],
                confirmed: true,
                blockerAssignments: { "stale-attacker": ["stale-blocker"] },
                blockersConfirmed: false,
            },
        });
        const spec: ScenarioSpec = {
            cards: [{ name: grizzlyBears().name, owner: "me" }],
            phase: "PRECOMBAT_MAIN",
        };

        const state = buildStateFromScenario(base, spec);

        expect(state.phase).toBe("PRECOMBAT_MAIN");
        expect(state.combat).toBeUndefined();
    });

    it("clears a stale `combat` even when the spec doesn't override `phase` at all", () => {
        const base = makeState({
            phase: "DECLARE_BLOCKERS",
            combat: {
                attackerIds: ["stale-attacker"],
                confirmed: true,
                blockerAssignments: {},
                blockersConfirmed: false,
            },
        });
        const spec: ScenarioSpec = { cards: [] };

        const state = buildStateFromScenario(base, spec);

        expect(state.combat).toBeUndefined();
    });

    it("pins `rngSeed` and resets `rngCounter` (CR 705 / ADR 0023)", () => {
        const base = makeState({ rngSeed: 42, rngCounter: 7 });
        const spec: ScenarioSpec = { cards: [], rngSeed: 1 };

        const state = buildStateFromScenario(base, spec);

        expect(state.rngSeed).toBe(1);
        expect(state.rngCounter).toBe(0);
    });

    it("leaves `rngSeed` unchanged when the spec omits it", () => {
        const base = makeState({ rngSeed: 42, rngCounter: 7 });
        const spec: ScenarioSpec = { cards: [] };

        const state = buildStateFromScenario(base, spec);

        expect(state.rngSeed).toBe(42);
        expect(state.rngCounter).toBe(7);
    });

    it("does not mutate the base state passed in (pure function contract)", () => {
        const base = makeState();
        const baseSnapshot = structuredClone(base);
        const spec: ScenarioSpec = {
            cards: [{ name: grizzlyBears().name, owner: "me" }],
            landCount: 2,
            phase: "DECLARE_ATTACKERS",
            rngSeed: 9,
        };

        buildStateFromScenario(base, spec);

        expect(base).toEqual(baseSnapshot);
    });

    // #946 (CR 601.3 / 608.2g) — `castableFromExile` stamps a this-turn
    // play/cast-from-exile grant so the Debug panel can stage the affordance
    // directly. CR 305.9 (issue #1689) — the LAND-INCLUSIVE shape (Headliner
    // Scarlett / Expressive Iteration: "you may PLAY that card") is now an
    // explicit opt-in (`castableFromExileIncludesLand: true`) rather than
    // always-on, so the Debug panel can ALSO stage the cast-only shape below.
    it("`castableFromExile` + `castableFromExileIncludesLand` stamps a land-inclusive play/cast-from-exile grant (issue #1689)", () => {
        const base = makeState({ turn: 4 });
        const spec: ScenarioSpec = {
            cards: [
                {
                    name: forest().name,
                    owner: "me",
                    zone: "exile",
                    castableFromExile: true,
                    castableFromExileIncludesLand: true,
                },
            ],
        };

        const state = buildStateFromScenario(base, spec);

        const exiled = state.players[0].exile[0];
        expect(exiled.castableFromExileBy).toBe(state.players[0].id);
        expect(exiled.castableFromExileUntilTurn).toBe(4);
        expect(exiled.castableFromExileIncludesLand).toBe(true);
    });

    // CR 305.9 (issue #1689) — the DEFAULT shape (no
    // `castableFromExileIncludesLand`) is cast-only, mirroring the real-card
    // default (Ice Cauldron / Robber of the Rich / Ragavan): a land staged
    // this way must NOT be stamped land-inclusive, so the Debug panel can
    // reproduce the exact "no action at all" case this issue is about.
    it("`castableFromExile` alone (no includesLand) stamps a CAST-ONLY grant — a land gets no play permission", () => {
        const base = makeState({ turn: 4 });
        const spec: ScenarioSpec = {
            cards: [
                {
                    name: forest().name,
                    owner: "me",
                    zone: "exile",
                    castableFromExile: true,
                },
            ],
        };

        const state = buildStateFromScenario(base, spec);

        const exiled = state.players[0].exile[0];
        expect(exiled.castableFromExileBy).toBe(state.players[0].id);
        expect(exiled.castableFromExileIncludesLand).toBeUndefined();
    });
});

// ---------------------------------------------------------------------------
// Library seeding order — regression.
//
// `libraryCount` used to refill the libraries AFTER the placement loop, by
// assigning `player.library = []` and pushing basics: that silently DELETED
// every card the spec had placed in the `library` zone. Both fields are offered
// side by side in the Debug panel's save form, so the combination is the
// ordinary case ("stack the top of my library, and give me a deck to draw
// from"), and the symptom was a library card that simply never appeared.
// ---------------------------------------------------------------------------

// CR 121.1 / 400.7 (issue #3240) — a scenario PLACES a position, it does not
// replay the turn that reached it. The per-turn player tallies therefore reset
// with the zones. This is not hygiene: the opening hand is dealt through
// `drawCard`, and `finalizeMulligan` walks to UPKEEP via `advancePhase`, never
// `advanceTurn` — so a scenario built without this clear arrives on turn 1
// carrying SEVEN drawn cards, and the first "if you've drawn more than one card
// this turn" trigger fires for 7 on a board where nothing was drawn.
describe("buildStateFromScenario — per-turn player tallies (CR 121.1 / 400.7)", () => {
    it("clears drawnThisTurn and leftGraveyardThisTurn on both seats", () => {
        const base = makeState();
        base.players[0].drawnThisTurn = ["a", "b", "c", "d", "e", "f", "g"];
        base.players[1].drawnThisTurn = ["x"];
        base.players[0].leftGraveyardThisTurn = 3;
        base.players[1].leftGraveyardThisTurn = 1;
        const built = buildStateFromScenario(base, { cards: [] });
        for (const p of built.players) {
            expect(p.drawnThisTurn ?? []).toEqual([]);
            expect(p.leftGraveyardThisTurn ?? 0).toBe(0);
        }
    });

    it("specFromState reports a longer draw tally as dropped — the spec expresses one card, not seven", () => {
        const base = makeState();
        const built = buildStateFromScenario(base, {
            cards: [{ name: "Grizzly Bears", owner: "me", zone: "hand" }],
        });
        built.players[0].drawnThisTurn = ["d1", "d2", "d3"];
        const { dropped } = specFromState(built, { mySeatId: "p1" });
        expect(
            dropped.some((d) => /drawnThisTurn beyond the single/.test(d))
        ).toBe(true);
    });

    // CR 305.2 / 305.2a (issue #3446) — the land drop is the fourth-ranked
    // player-level residue in the lowering sweep (present on 98.5% of Bot
    // decisions), and the one that made "a main-phase decision taken after the
    // land was played" — the most common decision there is — unjudgeable.
    it("seeds lands already played on both seats (CR 305.2)", () => {
        const state = buildStateFromScenario(makeState(), {
            cards: [],
            landsPlayed: { me: 1, opp: 2 },
        });
        expect(state.players[0].landsPlayedThisTurn).toBe(1);
        expect(state.players[1].landsPlayedThisTurn).toBe(2);
    });

    it("clears the loaded game's land drop when the spec omits it", () => {
        const base = makeState();
        base.players[0].landsPlayedThisTurn = 1;
        base.players[1].landsPlayedThisTurn = 1;
        // A scenario PLACES a position: the drop the game being loaded into
        // happened to have spent is not part of what the spec described, so an
        // absent field must mean "no land played", not "whatever was there".
        const built = buildStateFromScenario(base, { cards: [] });
        for (const p of built.players) {
            expect(p.landsPlayedThisTurn ?? 0).toBe(0);
        }
    });

    // THE behavioural claim, read through the legality surface the client and
    // `assertLegalAction` both use — never by reading the field back. Playing a
    // land is a special action gated on the tally (CR 116.2a / 305.2b), so a
    // rebuilt seat that has spent its drop must not be offered one.
    it("offers NO land play to a rebuilt seat whose drop is spent (CR 305.2b)", () => {
        const landInHand = (state: GameState) => {
            const me = state.players[0];
            const card = me.hand.find(
                (c) => (c.card as { id?: string }).id === forest().id
            );
            if (!card) throw new Error("fixture: no land in hand");
            return getLegalActions(state, me, card);
        };
        const board: ScenarioSpec = {
            cards: [{ name: forest().name, owner: "me", zone: "hand" }],
            phase: "PRECOMBAT_MAIN",
        };

        // The control first: with the drop unused the same board offers it, so
        // the assertion below measures the tally and not some other legality
        // of this fixture.
        expect(
            landInHand(buildStateFromScenario(makeState(), board))
        ).toContain("play");
        expect(
            landInHand(
                buildStateFromScenario(makeState(), {
                    ...board,
                    landsPlayed: { me: 1 },
                })
            )
        ).not.toContain("play");

        // And the OTHER seat, so the me→p1 / opp→p2 mapping has a behavioural
        // witness of its own rather than a field read. `activePlayer: "opp"`
        // is what makes the question meaningful at all: a land is unplayable
        // on someone else's turn for a different reason entirely (CR 305.3).
        const oppBoard: ScenarioSpec = {
            cards: [{ name: forest().name, owner: "opp", zone: "hand" }],
            phase: "PRECOMBAT_MAIN",
            activePlayer: "opp",
        };
        const oppLandInHand = (state: GameState) => {
            const opp = state.players[1];
            const card = opp.hand.find(
                (c) => (c.card as { id?: string }).id === forest().id
            );
            if (!card) throw new Error("fixture: no land in opp's hand");
            return getLegalActions(state, opp, card);
        };
        expect(
            oppLandInHand(buildStateFromScenario(makeState(), oppBoard))
        ).toContain("play");
        expect(
            oppLandInHand(
                buildStateFromScenario(makeState(), {
                    ...oppBoard,
                    landsPlayed: { opp: 1 },
                })
            )
        ).not.toContain("play");
    });

    it("markLastDrawn re-seeds the draw tally with exactly that one card", () => {
        const base = makeState();
        base.players[0].drawnThisTurn = ["stale-1", "stale-2"];
        const built = buildStateFromScenario(base, {
            cards: [
                { name: "Grizzly Bears", owner: "me", zone: "hand" },
                { name: "Shivan Dragon", owner: "me", zone: "hand" },
            ],
            markLastDrawn: true,
        });
        const me = built.players[0];
        // "The last card you drew this turn" and "the number of cards you've
        // drawn this turn" are two readings of one fact; they must agree.
        expect(me.lastDrawnCardId).toBe(me.hand[me.hand.length - 1].id);
        expect(me.drawnThisTurn).toEqual([me.lastDrawnCardId]);
    });
});

describe("buildStateFromScenario — library placement + libraryCount", () => {
    it("keeps cards placed in the library when `libraryCount` also seeds filler basics", () => {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [
                {
                    name: shivanDragon().name,
                    owner: "me",
                    zone: "library",
                    position: 1,
                },
            ],
            libraryCount: 10,
        };

        const state = buildStateFromScenario(base, spec);

        const library = state.players[0].library;
        // 10 filler basics + the placed card, which sits on TOP (position 1 =
        // index 0, where `drawCard` reads).
        expect(library).toHaveLength(11);
        expect((library[0].card as { id: string }).id).toBe(shivanDragon().id);
        expect(
            library.filter(
                (c) => (c.card as { id: string }).id === shivanDragon().id
            )
        ).toHaveLength(1);
    });

    it("appends a library card to the BOTTOM of the filler pile when no position is given", () => {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [
                { name: shivanDragon().name, owner: "opp", zone: "library" },
            ],
            libraryCount: 3,
        };

        const state = buildStateFromScenario(base, spec);

        const library = state.players[1].library;
        expect(library).toHaveLength(4);
        expect((library[3].card as { id: string }).id).toBe(shivanDragon().id);
    });

    it("still seeds the requested filler count when no card is placed in the library", () => {
        const base = makeState();
        const spec: ScenarioSpec = { cards: [], libraryCount: 5 };

        const state = buildStateFromScenario(base, spec);

        expect(state.players[0].library).toHaveLength(5);
        expect(state.players[1].library).toHaveLength(5);
    });

    it("splices a library card INTO the inherited deck when `libraryCount` is unset", () => {
        // CR 401.1 — the deck the game began with is the library; with no
        // `libraryCount` the spec does not replace it, so the inherited cards
        // stay and the placed card lands at its requested depth among them.
        const base = makeState();
        base.players[0].library = ["d1", "d2", "d3"].map((id) =>
            makeInstance(grizzlyBears().id, { id, zone: "library" })
        );
        const spec: ScenarioSpec = {
            cards: [
                {
                    name: shivanDragon().name,
                    owner: "me",
                    zone: "library",
                    position: 2,
                },
            ],
        };

        const library = buildStateFromScenario(base, spec).players[0].library;

        expect(library.map((c) => c.id)).toEqual([
            "d1",
            library[1].id,
            "d2",
            "d3",
        ]);
        expect((library[1].card as { id: string }).id).toBe(shivanDragon().id);
    });

    it("`libraryCount: 0` replaces the inherited deck with the named library cards alone", () => {
        const base = makeState();
        base.players[0].library = ["d1", "d2"].map((id) =>
            makeInstance(grizzlyBears().id, { id, zone: "library" })
        );
        const spec: ScenarioSpec = {
            cards: [
                { name: shivanDragon().name, owner: "me", zone: "library" },
            ],
            libraryCount: 0,
        };

        const library = buildStateFromScenario(base, spec).players[0].library;

        expect(library.map((c) => (c.card as { id: string }).id)).toEqual([
            shivanDragon().id,
        ]);
    });
});

// ---------------------------------------------------------------------------
// Tokens on a scenario board (CR 111 / 707.2).
//
// A token has no `CardDefinition`, so it can't be placed by name like a card —
// the entry sets `token: true` and the builder creates it through the engine's
// own `createTokenPermanents`, resolving the shape from the token catalogue.
// ---------------------------------------------------------------------------

describe("buildStateFromScenario — a scenario starts a LIVE game (CR 104, issue #3314)", () => {
    it("clears `gameOver` when loaded into a FINISHED game", () => {
        const base = makeState();
        // CR 104.3c — a solo game whose libraries have run out ends in a draw,
        // and that is exactly the position a scenario is loaded to rescue.
        base.players[0].library = [];
        base.players[1].library = [];
        base.gameOver = {
            winnerId: "p1",
            loserId: "p2",
            reason: "decked",
        };

        const state = buildStateFromScenario(base, {
            cards: [
                { name: grizzlyBears().name, owner: "me", zone: "battlefield" },
            ],
            libraryCount: 10,
        });

        // Without the reset the board is right and the game is dead: every
        // mutation dies on `assertGameNotOver` (`convex/game.ts`).
        expect(state.gameOver).toBeUndefined();
        // The board the spec named is still what was built ...
        expect(state.players[0].battlefield).toHaveLength(1);
        // ... and `libraryCount` is what refills the libraries, which is a
        // SEPARATE axis: it removes the cause of the draw, it never revives a
        // game the flag has already ended.
        expect(state.players[0].library).toHaveLength(10);
        expect(state.players[1].library).toHaveLength(10);
    });

    it("leaves a live game untouched, and does not mutate the base state", () => {
        const base = makeState();
        expect(base.gameOver).toBeUndefined();
        const state = buildStateFromScenario(base, {
            cards: [
                { name: grizzlyBears().name, owner: "me", zone: "battlefield" },
            ],
        });
        expect(state.gameOver).toBeUndefined();
        expect(base.players[0].battlefield).toHaveLength(0);
    });

    it("does not carry a finished game through a capture/rebuild round trip", () => {
        // `specFromState` reports `gameOver` as DROPPED rather than lowering it
        // into the spec; clearing it in the builder is what makes that note
        // true in BOTH directions — neither captured nor carried.
        const finished = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(grizzlyBears().id, { id: "b1" }),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        finished.gameOver = {
            winnerId: "p1",
            loserId: "p2",
            reason: "life",
        };

        const captured = specFromState(finished, { mySeatId: "p1" });
        expect(captured.dropped.join(" ")).toContain("gameOver");
        expect(
            buildStateFromScenario(finished, captured.spec).gameOver
        ).toBeUndefined();
    });
});

describe("buildStateFromScenario — tokens (CR 111 / 707.2)", () => {
    it("creates a token permanent on the battlefield with the catalogue's characteristics", () => {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [{ name: "Wasp", owner: "me", token: true, count: 2 }],
        };

        const state = buildStateFromScenario(base, spec);

        const battlefield = state.players[0].battlefield;
        expect(battlefield).toHaveLength(2);
        for (const token of battlefield) {
            expect(token.isToken).toBe(true);
            expect(token.controllerId).toBe(state.players[0].id);
            expect(token.power).toBe(1);
            expect(token.toughness).toBe(1);
            expect(token.staticAbilities).toContain("flying");
            // The synthesized definition id (CR 707.1) — what the client reads
            // to render the token, art included.
            expect((token.card as { id: string }).id).toBe(
                tokenDefinitionId(findTokenSpec("Wasp")!)
            );
        }
    });

    it("PLACES tokens: a count-replacement source earlier in the spec does not double them, across a capture/rebuild round trip (issue #3230)", () => {
        // CR 614 — Elspeth, Storm Slayer's "twice that many of those tokens are
        // created instead" is a replacement on token CREATION. A staged board
        // creates nothing: it places a snapshot. Before the `placement` opt the
        // builder's `createTokenPermanents` call ran the replacement, so the
        // Wasp below came out as two, and every `specFromState` → rebuild
        // doubled it again.
        const spec: ScenarioSpec = {
            cards: [
                {
                    name: "Elspeth, Storm Slayer",
                    owner: "me",
                    zone: "battlefield",
                    counters: { loyalty: 5 },
                },
                { name: "Wasp", owner: "me", token: true, count: 1 },
            ],
        };
        const wasps = (state: ReturnType<typeof buildStateFromScenario>) =>
            state.players[0].battlefield.filter((c) => c.isToken);

        const first = buildStateFromScenario(makeState(), spec);
        expect(wasps(first)).toHaveLength(1);

        const captured = specFromState(first, {
            mySeatId: first.players[0].id,
        });
        const second = buildStateFromScenario(makeState(), captured.spec);
        expect(wasps(second)).toHaveLength(1);
    });

    it("stages an already-set-up board: a token is NOT summoning sick unless asked (CR 302.6)", () => {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [
                { name: "Wasp", owner: "me", token: true },
                {
                    name: "Wasp",
                    owner: "opp",
                    token: true,
                    summoningSick: true,
                },
            ],
        };

        const state = buildStateFromScenario(base, spec);

        expect(state.players[0].battlefield[0].isSummoningSick).toBe(false);
        expect(state.players[1].battlefield[0].isSummoningSick).toBe(true);
    });

    // Issue #1824 — `isSummoningSick` and `enteredOnTurn` are two halves of
    // the SAME control-continuity clock, and only the latter is read by
    // `hasControlledSinceTurnStart` (which now backs a target filter, not just
    // a choice filter). Staging them inconsistently made a scenario board lie
    // to every continuity-sensitive card on it.
    it("keeps enteredOnTurn consistent with summoningSick for tokens (CR 302.6 / 400.7, issue #1824)", () => {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [
                { name: "Wasp", owner: "me", token: true },
                {
                    name: "Wasp",
                    owner: "opp",
                    token: true,
                    summoningSick: true,
                },
            ],
        };

        const state = buildStateFromScenario(base, spec);

        // Staged as pre-existing: `createTokenPermanents`' entry stamp must be
        // cleared, or the token reads as having entered this turn.
        expect(state.players[0].battlefield[0].enteredOnTurn).toBeUndefined();
        // Staged as just-created: the stamp must be present and be THIS turn.
        expect(state.players[1].battlefield[0].enteredOnTurn).toBe(state.turn);
    });

    it("stamps enteredOnTurn for a summoning-sick NON-token permanent (issue #1824)", () => {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [
                { name: "Grizzly Bears", owner: "me" },
                { name: "Grizzly Bears", owner: "opp", summoningSick: true },
            ],
        };

        const state = buildStateFromScenario(base, spec);

        // Pre-existing board: no stamp, so it reads as controlled since the
        // turn began.
        expect(state.players[0].battlefield[0].enteredOnTurn).toBeUndefined();
        // Explicitly staged as summoning-sick: the stamp must agree with the
        // flag, or `hasControlledSinceTurnStart` contradicts what the UI shows.
        expect(state.players[1].battlefield[0].isSummoningSick).toBe(true);
        expect(state.players[1].battlefield[0].enteredOnTurn).toBe(state.turn);
    });

    it("honors tapped / damage / counters on a token", () => {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [
                {
                    name: "Wasp",
                    owner: "me",
                    token: true,
                    tapped: true,
                    damageMarked: 1,
                    counters: { "+1/+1": 2 },
                },
            ],
        };

        const state = buildStateFromScenario(base, spec);

        const token = state.players[0].battlefield[0];
        expect(token.isTapped).toBe(true);
        expect(token.damageMarked).toBe(1);
        expect(token.counters).toEqual({ "+1/+1": 2 });
    });

    it("keeps a token's own activated abilities reachable (shared Treasure spec)", () => {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [{ name: "Treasure", owner: "me", token: true }],
        };

        const state = buildStateFromScenario(base, spec);

        const token = state.players[0].battlefield[0];
        const def = tryGetDefinition((token.card as { id: string }).id);
        expect(def?.activatedAbilities?.length).toBeGreaterThan(0);
    });

    it("does NOT leave a TOKENS_CREATED trigger event pending (a scenario places a board, it doesn't play one)", () => {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [{ name: "Wasp", owner: "me", token: true }],
        };

        const state = buildStateFromScenario(base, spec);

        expect(state.pendingEvents ?? []).toEqual([]);
    });

    it("attaches an Aura to a TOKEN host (CR 303.4)", () => {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [
                { name: "Wasp", owner: "me", token: true },
                {
                    name: fear().name,
                    owner: "me",
                    attachedTo: "Wasp",
                },
            ],
        };

        const state = buildStateFromScenario(base, spec);

        const battlefield = state.players[0].battlefield;
        const host = battlefield.find((c) => c.isToken)!;
        const aura = battlefield.find(
            (c) => (c.card as { id: string }).id === fear().id
        )!;
        expect(aura.attachedTo).toBe(host.id);
    });

    it("throws on an unknown token key (a spec error, not a silently empty board)", () => {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [{ name: "Not A Token", owner: "me", token: true }],
        };

        expect(() => buildStateFromScenario(base, spec)).toThrow(
            /Unknown token/
        );
    });

    // A stored position names a token by the catalogue KEY the capture wrote
    // (`specFromState`), and a key carries its characteristics suffix only
    // while its name is ambiguous in the pool. Food once had two shapes
    // (`Food (C ability)`, `Food (C ability) #2`) and now has one, keyed `Food`:
    // the old keys must still rebuild that shape, since a Verdict is immutable.
    it.each(["Food (C ability)", "Food (C ability) #2"])(
        "rebuilds a token named by a key its shape no longer carries (%s)",
        (key) => {
            const base = makeState();
            const spec: ScenarioSpec = {
                cards: [{ name: key, owner: "me", token: true }],
            };

            const state = buildStateFromScenario(base, spec);

            const token = state.players[0].battlefield[0];
            expect(token.isToken).toBe(true);
            const def = tryGetDefinition((token.card as { id: string }).id);
            expect(def?.name).toBe("Food");
        }
    );

    it("still throws on a stale key whose characteristics no live shape has", () => {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [{ name: "Food (2/2 G)", owner: "me", token: true }],
        };

        expect(() => buildStateFromScenario(base, spec)).toThrow(
            /Unknown token/
        );
    });

    it("survives the wire projection — the client can still resolve the token's definition", () => {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [{ name: "Wasp", owner: "me", token: true }],
        };

        const state = buildStateFromScenario(base, spec);
        const projected = projectPublicState(state, 1, state.players[0].id);

        const slim = projected.players[0].battlefield[0];
        expect(slim.isToken).toBe(true);
        // The projection strips `card` down to `{ id }`, so the client rebuilds
        // the token's characteristics from the content-derived id alone
        // (`maybeSynthesizeToken`); its art rides as the `sourcePrintId` the
        // instance carries (ADR 0140 §6, issue #4120).
        const synthesized = tryGetDefinition((slim.card as { id: string }).id);
        expect(synthesized?.name).toBe("Wasp");
        expect(slim.sourcePrintId).toBe(findTokenSpec("Wasp")!.sourcePrintId);
        expect(slim.sourcePrintId).toBeDefined();
    });
});

// specFromState — lower a live position into a ScenarioSpec (issue #2148).
// The round-trip property test is the trust mechanism the issue asks for:
// `buildStateFromScenario(base, specFromState(s).spec)` must agree with `s`
// on every field the table in `buildStateFromScenario` consumes. The
// fingerprint helpers below read GROUND TRUTH directly off the GameState
// (never through `specFromState` itself) precisely so deleting a lowered
// field in `lowerCard` shows up as a real mismatch here, not as two
// consistently-wrong sides silently agreeing with each other.

function battlefieldFingerprint(state: GameState, seatIdx: 0 | 1): string[] {
    const bothBattlefields = [
        ...state.players[0].battlefield,
        ...state.players[1].battlefield,
    ];
    return state.players[seatIdx].battlefield
        .map((c) => {
            const host = c.attachedTo
                ? bothBattlefields.find((h) => h.id === c.attachedTo)
                : undefined;
            return JSON.stringify({
                defId: (c.card as { id?: string }).id ?? "",
                isToken: c.isToken ?? false,
                tapped: c.isTapped,
                counters: c.counters ?? {},
                damageMarked: c.damageMarked ?? 0,
                attackedLastTurn: c.attackedDuringLastTurn ?? false,
                summoningSick: c.isSummoningSick ?? false,
                faceDown: c.faceDown ?? false,
                copiedFrom: c.copiedFrom ?? null,
                attachedToDefId: host
                    ? ((host.card as { id?: string }).id ?? "")
                    : null,
            });
        })
        .sort();
}

function zoneFingerprint(
    state: GameState,
    seatIdx: 0 | 1,
    zone: "hand" | "graveyard" | "exile"
): string[] {
    const player = state.players[seatIdx];
    const list =
        zone === "hand"
            ? player.hand
            : zone === "graveyard"
              ? player.graveyard
              : player.exile;
    return list
        .map((c) =>
            JSON.stringify({
                defId: (c.card as { id?: string }).id ?? "",
                castableFromExile:
                    zone === "exile"
                        ? Boolean(c.castableFromExileBy)
                        : undefined,
                includesLand:
                    zone === "exile"
                        ? Boolean(c.castableFromExileIncludesLand)
                        : undefined,
                faceDownExile:
                    zone === "exile"
                        ? Boolean(c.knownTo?.includes(player.id))
                        : undefined,
            })
        )
        .sort();
}

describe("specFromState (issue #2148)", () => {
    function buildComprehensiveState(): {
        base: GameState;
        state: GameState;
    } {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [
                {
                    name: grizzlyBears().name,
                    owner: "me",
                    tapped: true,
                    counters: { "+1/+1": 2 },
                    damageMarked: 1,
                    attackedLastTurn: true,
                },
                {
                    name: fear().name,
                    owner: "me",
                    attachedTo: grizzlyBears().name,
                },
                { name: shivanDragon().name, owner: "me", faceDown: true },
                {
                    name: forest().name,
                    owner: "me",
                    copyOf: shivanDragon().name,
                },
                {
                    name: "Wasp",
                    owner: "me",
                    token: true,
                    tapped: true,
                    counters: { "+1/+1": 1 },
                    summoningSick: true,
                },
                { name: fear().name, owner: "me", attachedTo: "Wasp" },
                { name: grizzlyBears().name, owner: "opp", tapped: true },
                {
                    name: shivanDragon().name,
                    owner: "opp",
                    summoningSick: true,
                },
                { name: forest().name, owner: "me", zone: "hand" },
                { name: fear().name, owner: "me", zone: "hand" },
                { name: shivanDragon().name, owner: "me", zone: "graveyard" },
                {
                    name: grizzlyBears().name,
                    owner: "me",
                    zone: "exile",
                    castableFromExile: true,
                    castableFromExileIncludesLand: true,
                },
                { name: fear().name, owner: "opp", zone: "hand" },
                { name: forest().name, owner: "opp", zone: "graveyard" },
                {
                    name: shivanDragon().name,
                    owner: "opp",
                    zone: "exile",
                    castableFromExile: true,
                },
            ],
            turn: 5,
            phase: "POSTCOMBAT_MAIN",
            rngSeed: 777,
            poison: { me: 3, opp: 2 },
            life: { me: 12, opp: 8 },
            experience: { me: 2, opp: 1 },
            landsPlayed: { me: 1, opp: 2 },
            markLastDrawn: true,
            companion: { name: shivanDragon().name, owner: "me", used: false },
        };
        const state = buildStateFromScenario(base, spec);
        return { base, state };
    }

    it("round-trips battlefield/hand/graveyard/exile, tapped, counters, attachments, damage, phase, turn, poison, life, experience, lands played and companion", () => {
        const { base, state } = buildComprehensiveState();
        const mySeatId = state.players[0].id;

        const { spec: lowered, dropped } = specFromState(state, {
            mySeatId,
        });
        const rebuilt = buildStateFromScenario(base, lowered);

        // Nothing in this position is genuinely unlowerable — `dropped` must
        // stay empty. It must be silent EXACTLY when nothing was silently
        // lost (the flip side of the feature: see the `dropped`-reporting
        // tests below for the case where it must NOT be empty).
        expect(dropped).toEqual([]);

        expect(battlefieldFingerprint(rebuilt, 0)).toEqual(
            battlefieldFingerprint(state, 0)
        );
        expect(battlefieldFingerprint(rebuilt, 1)).toEqual(
            battlefieldFingerprint(state, 1)
        );
        for (const zone of ["hand", "graveyard", "exile"] as const) {
            expect(zoneFingerprint(rebuilt, 0, zone)).toEqual(
                zoneFingerprint(state, 0, zone)
            );
            expect(zoneFingerprint(rebuilt, 1, zone)).toEqual(
                zoneFingerprint(state, 1, zone)
            );
        }

        expect(rebuilt.turn).toBe(state.turn);
        expect(rebuilt.phase).toBe(state.phase);
        expect(rebuilt.players[0].poisonCounters).toBe(
            state.players[0].poisonCounters
        );
        expect(rebuilt.players[1].poisonCounters).toBe(
            state.players[1].poisonCounters
        );
        expect(rebuilt.players[0].life).toBe(state.players[0].life);
        expect(rebuilt.players[1].life).toBe(state.players[1].life);
        expect(rebuilt.players[0].experienceCounters).toBe(
            state.players[0].experienceCounters
        );
        expect(rebuilt.players[1].experienceCounters).toBe(
            state.players[1].experienceCounters
        );
        // CR 305.2 (issue #3446) — the land drop survives the round trip on
        // BOTH seats, and `dropped` above is empty, so it is no longer the
        // live-only player state that refused a post-drop capture. Asserted
        // against the fixture's own numbers, not against `state`: a comparison
        // of the two builds stays green when NEITHER carries the tally, which
        // is exactly the regression this guards.
        expect(state.players[0].landsPlayedThisTurn).toBe(1);
        expect(state.players[1].landsPlayedThisTurn).toBe(2);
        expect(rebuilt.players[0].landsPlayedThisTurn).toBe(1);
        expect(rebuilt.players[1].landsPlayedThisTurn).toBe(2);
        expect(
            (rebuilt.players[0].companion!.instance.card as { id?: string }).id
        ).toBe(
            (state.players[0].companion!.instance.card as { id?: string }).id
        );
        expect(rebuilt.players[0].companion?.used).toBe(
            state.players[0].companion?.used
        );

        // markLastDrawn — resolved by definition id since instance ids
        // differ across the two builds.
        const lastDrawnDefId = (s: GameState): string | undefined => {
            const p = s.players[0];
            const card = p.hand.find((c) => c.id === p.lastDrawnCardId);
            return card ? ((card.card as { id?: string }).id ?? "") : undefined;
        };
        expect(lastDrawnDefId(state)).toBe(fear().id);
        expect(lastDrawnDefId(rebuilt)).toBe(lastDrawnDefId(state));
    });

    it('maps the requested seat to "me" regardless of live player order (the mirroring trap the issue names)', () => {
        const base = makeState();
        const state = buildStateFromScenario(base, {
            cards: [
                { name: grizzlyBears().name, owner: "me", tapped: true },
                { name: shivanDragon().name, owner: "opp" },
            ],
        });

        const { spec, dropped } = specFromState(state, {
            mySeatId: state.players[1].id,
        });

        // What was "opp" (Shivan Dragon) in the live state is "me" now.
        expect(
            spec.cards.filter((c) => c.owner === "me").map((c) => c.name)
        ).toEqual([shivanDragon().name]);
        expect(
            spec.cards.filter((c) => c.owner === "opp").map((c) => c.name)
        ).toEqual([grizzlyBears().name]);
        // CR 102.1 (issue #3454) — the active player (players[0], "p1") is no
        // longer "me", and the spec now CARRIES that instead of reporting it
        // as a loss: it is lowered in the same mirrored frame as the cards.
        expect(spec.activePlayer).toBe("opp");
        expect(dropped.some((d) => d.startsWith("active player"))).toBe(false);
    });

    it("throws when mySeatId matches neither player", () => {
        const state = buildStateFromScenario(makeState(), { cards: [] });
        expect(() => specFromState(state, { mySeatId: "nonexistent" })).toThrow(
            /matches neither player/
        );
    });

    it("LOWERS the stack and the floating mana beside it", () => {
        const base = makeState();
        const state = buildStateFromScenario(base, {
            cards: [{ name: grizzlyBears().name, owner: "me" }],
        });
        state.stack.push({
            ...makeInstance(grizzlyBears().id, {
                controllerId: state.players[0].id,
                ownerId: state.players[0].id,
                zone: "hand",
            }),
            castById: state.players[0].id,
        });
        state.players[0].manaPool.R = 2;

        const { spec, dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        // CR 405.1 (issue #3513) — the stack used to be reported here, as one
        // `dropped[]` note that took out every RESPONSE decision. It is
        // LOWERED now, by the same rule the pool below follows: in the spec,
        // and OUT of `dropped`.
        expect(spec.stack).toEqual([
            {
                kind: "spell",
                name: grizzlyBears().name,
                controller: "me",
            },
        ]);
        expect(dropped.some((d) => d.startsWith("stack:"))).toBe(false);
        // CR 106.4 (issue #3460) — the pool used to be reported here beside the
        // stack. It is LOWERED now, so it must be in the spec and OUT of
        // `dropped`: a fact the spec carries while still confessing to losing it
        // reads as an unjudgeable position in the lowering sweep (PR #3465).
        expect(spec.manaPool).toEqual({ me: { R: 2 } });
        expect(dropped.some((d) => d.includes("mana pool"))).toBe(false);
    });

    // CR 500.8 (issues #2886, #12484) — an owed extra combat is turn-structure
    // state. It used to be REPORTED, never carried (ADR 0111: a preset scenario
    // captured the PRE-ATTACK setup); `spec.turnStructure` carries it now, so
    // nothing is dropped and nothing is refused.
    // Each field on its OWN case, never both at once.
    it("carries an OWED extra combat phase in the spec rather than dropping it", () => {
        const base = makeState();
        const state = buildStateFromScenario(base, {
            cards: [{ name: grizzlyBears().name, owner: "me" }],
        });
        state.extraPhases = [{ kind: "combat" }];

        const { spec, dropped, notCaptured } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        expect(spec.turnStructure).toEqual({
            extraPhases: [{ kind: "combat" }],
        });
        expect(dropped.some((d) => d.includes("extra phases"))).toBe(false);
        expect(dropped.some((d) => d.includes("extraPhases"))).toBe(false);
        expect(notCaptured).toEqual([]);
    });

    it("does NOT name extra phases when only a Pass-Turn intent is standing", () => {
        const base = makeState();
        const state = buildStateFromScenario(base, {
            cards: [{ name: grizzlyBears().name, owner: "me" }],
        });
        state.queuedEndTurn = [state.players[0].id];

        const { spec, dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        // The intent lowers (issue #12480) rather than being dropped.
        expect(spec.queuedEndTurn).toEqual(["me"]);
        expect(dropped.some((d) => d.includes("turn-scheduling"))).toBe(false);
        expect(dropped.some((d) => d.includes("extra phases"))).toBe(false);
    });

    it("carries a turn ALREADY in an extra combat in the spec rather than dropping it", () => {
        const base = makeState();
        const state = buildStateFromScenario(base, {
            cards: [{ name: grizzlyBears().name, owner: "me" }],
        });
        state.extraCombatsThisTurn = 1;

        const { spec, dropped, notCaptured } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        expect(spec.turnStructure).toEqual({ extraCombatsThisTurn: 1 });
        expect(dropped.some((d) => d.includes("extra phases"))).toBe(false);
        expect(dropped.some((d) => d.includes("extraCombatsThisTurn"))).toBe(
            false
        );
        expect(notCaptured).toEqual([]);
    });

    // CR 508.1 / 509.1 / 506.4 (issue #3458, PRD #3397) — a DECLARED combat.
    // Both of these used to be `dropped[]` notes ("a scenario spec can only
    // seed an EMPTY DECLARE_ATTACKERS combat object" and its phase sibling),
    // which took out every blocking decision and every post-declaration
    // response — the class PRD #3397 most needs rows for.
    it("round-trips a declared attack with its blocks through the spec (CR 508.1 / 509.1)", () => {
        const declared = declaredCombatState();

        const { spec, dropped } = specFromState(declared, {
            mySeatId: declared.players[0].id,
        });

        expect(spec.combat).toEqual({
            attackers: [grizzlyBears().name],
            confirmed: true,
            blockers: [{ blocker: shivanDragon().name, blocking: [0] }],
            blockersConfirmed: true,
            // CR 506.4 / 508.4 — the per-turn record names the current
            // attacker and blocker too: being IN the declaration does not
            // imply the flag (a creature put onto the battlefield attacking is
            // "attacking" but per CR 508.4 never "attacked"), so it is lowered
            // as the complete list rather than the declaration's complement.
            attackedThisTurn: { me: [grizzlyBears().name] },
            blockedThisTurn: { opp: [shivanDragon().name] },
        });
        // The loss it replaces is gone, and no other combat note took its
        // place.
        expect(dropped.filter((d) => d.startsWith("combat:"))).toEqual([]);

        const rebuilt = buildStateFromScenario(makeState(), spec);
        const rebuiltAttacker = rebuilt.players[0].battlefield[0];
        const rebuiltBlocker = rebuilt.players[1].battlefield[0];
        expect(rebuilt.phase).toBe("DECLARE_BLOCKERS");
        expect(rebuilt.combat?.attackerIds).toEqual([rebuiltAttacker.id]);
        expect(rebuilt.combat?.confirmed).toBe(true);
        expect(rebuilt.combat?.blockerAssignments).toEqual({
            [rebuiltBlocker.id]: [rebuiltAttacker.id],
        });
        expect(rebuilt.combat?.blockersConfirmed).toBe(true);
        // CR 509.1h — the blocked record, re-derived at seed time through the
        // engine's own `recordBlockedAttackers`.
        expect(rebuilt.combat?.blockedAttackerIds).toEqual([
            rebuiltAttacker.id,
        ]);
        // CR 508.1k / 509.1g — the per-permanent flags, which a hand-written
        // combat literal is exactly how you forget (issue #1195).
        expect(rebuiltAttacker.isAttacking).toBe(true);
        expect(rebuiltBlocker.isBlocking).toBe(true);
        // CR 506.4 — and the per-turn record, which is NOT implied by being in
        // the declaration: the builder marks it from `attackedThisTurn` /
        // `blockedThisTurn`, so a lowering that took them to be the
        // declaration's complement would lose the flag on every attacker.
        expect(rebuiltAttacker.hasAttackedThisTurn).toBe(true);
        expect(rebuiltBlocker.hasBlockedThisTurn).toBe(true);
        expect(rebuilt.creatureAttackedThisTurn).toBe(true);
    });

    it("keeps two identical attackers apart, and the blocker declared against the second (CR 509.1a)", () => {
        const base = makeState();
        const state = buildStateFromScenario(base, {
            cards: [
                { name: grizzlyBears().name, owner: "me", count: 2 },
                { name: shivanDragon().name, owner: "opp" },
            ],
            phase: "DECLARE_BLOCKERS",
        });
        const [first, second] = state.players[0].battlefield;
        const blocker = state.players[1].battlefield[0];
        state.combat = {
            attackerIds: [first.id, second.id],
            confirmed: true,
            blockerAssignments: { [blocker.id]: [second.id] },
            blockersConfirmed: false,
        };

        const { spec } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        // A name could not say WHICH Bears is blocked, so the edge is an index
        // into the attacker list — the one reference in the spec that isn't a
        // name.
        expect(spec.combat?.attackers).toEqual([
            grizzlyBears().name,
            grizzlyBears().name,
        ]);
        expect(spec.combat?.blockers).toEqual([
            { blocker: shivanDragon().name, blocking: [1] },
        ]);

        const rebuilt = buildStateFromScenario(makeState(), spec);
        const rebuiltBlocker = rebuilt.players[1].battlefield[0];
        expect(rebuilt.combat?.blockerAssignments[rebuiltBlocker.id]).toEqual([
            rebuilt.combat?.attackerIds[1],
        ]);
    });

    // CR 508.1a — two Bears, told apart only by a counter, and only
    // the SECOND in the role. A bare name binds the first untaken copy, so
    // the rebuild would hand the role to the bench Bears with the counter on
    // the wrong creature — and `describeMove` renders both as one sentence,
    // so no candidate-list comparison could see it. The entry names the copy
    // by its position among the same-named permanents instead.
    function twoBearsSecondMarked(phase: ScenarioSpec["phase"]): GameState {
        return buildStateFromScenario(makeState(), {
            cards: [
                { name: grizzlyBears().name, owner: "me" },
                {
                    name: grizzlyBears().name,
                    owner: "me",
                    counters: { "+1/+1": 1 },
                    tapped: true,
                },
                { name: shivanDragon().name, owner: "opp", count: 2 },
            ],
            phase,
        });
    }

    it("names the second of two same-named permanents by position when only it attacks (CR 508.1a)", () => {
        const state = twoBearsSecondMarked("DECLARE_BLOCKERS");
        const attacker = state.players[0].battlefield[1];
        attacker.isAttacking = true;
        state.combat = {
            attackerIds: [attacker.id],
            confirmed: true,
            blockerAssignments: {},
            blockersConfirmed: false,
        };

        const { spec, dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        expect(dropped.filter((d) => d.startsWith("combat:"))).toEqual([]);
        expect(spec.combat?.attackers).toEqual([
            { name: grizzlyBears().name, nth: 1 },
        ]);
        const rebuilt = buildStateFromScenario(makeState(), spec);
        const [bench, marked] = rebuilt.players[0].battlefield;
        expect(rebuilt.combat?.attackerIds).toEqual([marked.id]);
        expect(marked.counters?.["+1/+1"]).toBe(1);
        expect(marked.isAttacking).toBe(true);
        expect(bench.isAttacking).toBeFalsy();
    });

    it("names the second of two same-named blockers by position when only it blocks (CR 509.1a)", () => {
        const state = buildStateFromScenario(makeState(), {
            cards: [
                { name: shivanDragon().name, owner: "me" },
                { name: grizzlyBears().name, owner: "opp" },
                {
                    name: grizzlyBears().name,
                    owner: "opp",
                    counters: { "+1/+1": 1 },
                },
            ],
            phase: "DECLARE_BLOCKERS",
        });
        const attacker = state.players[0].battlefield[0];
        const blocker = state.players[1].battlefield[1];
        attacker.isAttacking = true;
        blocker.isBlocking = true;
        blocker.hasBlockedThisTurn = true;
        state.combat = {
            attackerIds: [attacker.id],
            confirmed: true,
            blockerAssignments: { [blocker.id]: [attacker.id] },
            blockersConfirmed: true,
            blockedAttackerIds: [attacker.id],
        };

        const { spec, dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        expect(dropped.filter((d) => d.startsWith("combat:"))).toEqual([]);
        expect(spec.combat?.blockers).toEqual([
            { blocker: { name: grizzlyBears().name, nth: 1 }, blocking: [0] },
        ]);
        const rebuilt = buildStateFromScenario(makeState(), spec);
        const [bench, marked] = rebuilt.players[1].battlefield;
        expect(Object.keys(rebuilt.combat?.blockerAssignments ?? {})).toEqual([
            marked.id,
        ]);
        expect(marked.counters?.["+1/+1"]).toBe(1);
        expect(marked.hasBlockedThisTurn).toBe(true);
        expect(bench.hasBlockedThisTurn).toBeFalsy();
    });

    it("keeps the attacked-this-turn record on the copy that attacked (CR 508.1a)", () => {
        const state = twoBearsSecondMarked("POSTCOMBAT_MAIN");
        state.players[0].battlefield[1].hasAttackedThisTurn = true;
        state.creatureAttackedThisTurn = true;

        const { spec, dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        expect(dropped.filter((d) => d.startsWith("combat:"))).toEqual([]);
        expect(spec.combat?.attackedThisTurn).toEqual({
            me: [{ name: grizzlyBears().name, nth: 1 }],
        });
        const rebuilt = buildStateFromScenario(makeState(), spec);
        const [bench, marked] = rebuilt.players[0].battlefield;
        expect(marked.hasAttackedThisTurn).toBe(true);
        expect(bench.hasAttackedThisTurn).toBeFalsy();
    });

    it("leaves a list bare names when they already bind back", () => {
        // The positional form is the exception: two attacking Bears, or the
        // FIRST of two, are bound right by bare names and stay that way.
        const state = twoBearsSecondMarked("DECLARE_BLOCKERS");
        const attacker = state.players[0].battlefield[0];
        attacker.isAttacking = true;
        state.combat = {
            attackerIds: [attacker.id],
            confirmed: true,
            blockerAssignments: {},
            blockersConfirmed: false,
        };

        const { spec } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        expect(spec.combat?.attackers).toEqual([grizzlyBears().name]);
    });

    it("round-trips an attack on the second of two same-named planeswalkers (CR 508.1b)", () => {
        const state = buildStateFromScenario(makeState(), {
            cards: [
                { name: grizzlyBears().name, owner: "me" },
                { name: "Wrenn and Six", owner: "opp", count: 2 },
            ],
            phase: "DECLARE_BLOCKERS",
        });
        const attacker = state.players[0].battlefield[0];
        const [, second] = state.players[1].battlefield;
        attacker.isAttacking = true;
        state.combat = {
            attackerIds: [attacker.id],
            attackTargets: { [attacker.id]: second.id },
            confirmed: true,
            blockerAssignments: {},
            blockersConfirmed: false,
        };

        const { spec, dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        expect(dropped.filter((d) => d.startsWith("combat:"))).toEqual([]);
        expect(spec.combat?.attackTargets).toEqual([
            { attacker: 0, target: "Wrenn and Six", nth: 1 },
        ]);
        const rebuilt = buildStateFromScenario(makeState(), spec);
        const rebuiltAttacker = rebuilt.players[0].battlefield[0];
        expect(rebuilt.combat?.attackTargets).toEqual({
            [rebuiltAttacker.id]: rebuilt.players[1].battlefield[1].id,
        });
    });

    it("throws on an attack target that is not a planeswalker or battle (CR 508.1b)", () => {
        expect(() =>
            buildStateFromScenario(makeState(), {
                cards: [
                    { name: grizzlyBears().name, owner: "me" },
                    { name: shivanDragon().name, owner: "opp" },
                ],
                phase: "DECLARE_BLOCKERS",
                combat: {
                    attackers: [grizzlyBears().name],
                    confirmed: true,
                    attackTargets: [
                        { attacker: 0, target: shivanDragon().name },
                    ],
                },
            })
        ).toThrow(/508\.1b/);
    });

    it("throws on an nth no untaken permanent answers to", () => {
        expect(() =>
            buildStateFromScenario(makeState(), {
                cards: [{ name: grizzlyBears().name, owner: "me", count: 2 }],
                phase: "DECLARE_BLOCKERS",
                combat: {
                    attackers: [
                        { name: grizzlyBears().name, nth: 1 },
                        { name: grizzlyBears().name, nth: 1 },
                    ],
                    confirmed: true,
                },
            })
        ).toThrow(/nth 1/);
    });

    it("carries the per-turn attacked/blocked record past the combat that made it (CR 506.4)", () => {
        const base = makeState();
        const state = buildStateFromScenario(base, {
            cards: [
                { name: grizzlyBears().name, owner: "me" },
                { name: shivanDragon().name, owner: "opp" },
            ],
            phase: "POSTCOMBAT_MAIN",
        });
        // Combat is OVER: `state.combat` is gone and only the per-permanent
        // record is left, which is what Erg Raiders and Whirling Dervish read.
        state.players[0].battlefield[0].hasAttackedThisTurn = true;
        state.players[1].battlefield[0].hasBlockedThisTurn = true;
        state.creatureAttackedThisTurn = true;

        const { spec, dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        expect(spec.combat).toEqual({
            attackedThisTurn: { me: [grizzlyBears().name] },
            blockedThisTurn: { opp: [shivanDragon().name] },
        });
        expect(
            dropped.filter((d) => d.includes("hasAttackedThisTurn"))
        ).toEqual([]);

        const rebuilt = buildStateFromScenario(makeState(), spec);
        // No combat object: the record outlives the combat, and rebuilding one
        // at POSTCOMBAT_MAIN would be a position no game reaches.
        expect(rebuilt.combat).toBeUndefined();
        expect(rebuilt.players[0].battlefield[0].hasAttackedThisTurn).toBe(
            true
        );
        expect(rebuilt.players[1].battlefield[0].hasBlockedThisTurn).toBe(true);
        expect(rebuilt.creatureAttackedThisTurn).toBe(true);
    });

    it("rebuilds an OPEN declare-attackers step as itself, not as no combat at all", () => {
        const base = makeState();
        const state = buildStateFromScenario(base, {
            cards: [{ name: grizzlyBears().name, owner: "me" }],
            phase: "DECLARE_ATTACKERS",
        });

        const { spec } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        expect(spec.combat).toEqual({
            attackers: [],
            confirmed: false,
            blockers: [],
            blockersConfirmed: false,
        });
        expect(buildStateFromScenario(makeState(), spec).combat).toEqual({
            attackerIds: [],
            confirmed: false,
            blockerAssignments: {},
            blockersConfirmed: false,
        });
    });

    it("throws rather than rebuilding a combat one attacker short", () => {
        expect(() =>
            buildStateFromScenario(makeState(), {
                cards: [{ name: grizzlyBears().name, owner: "me" }],
                phase: "DECLARE_ATTACKERS",
                // Two Bears named, one on the battlefield: a silently shorter
                // attack is a different position under the same label, and the
                // verdict quiz would report it far from the cause.
                combat: {
                    attackers: [grizzlyBears().name, grizzlyBears().name],
                    confirmed: true,
                },
            })
        ).toThrow(/as an attacker/);
    });

    it("throws when a blocker names an attacker the combat does not have", () => {
        expect(() =>
            buildStateFromScenario(makeState(), {
                cards: [
                    { name: grizzlyBears().name, owner: "me" },
                    { name: shivanDragon().name, owner: "opp" },
                ],
                phase: "DECLARE_BLOCKERS",
                combat: {
                    attackers: [grizzlyBears().name],
                    confirmed: true,
                    blockers: [{ blocker: shivanDragon().name, blocking: [1] }],
                },
            })
        ).toThrow(/attacker #1/);
    });

    it("reports a combat key no disposition row lowers, rather than losing it", () => {
        const declared = declaredCombatState();
        // The generic residue scan over the combat object: a key the
        // disposition table does not call lowered is NAMED, never dropped
        // silently.
        (declared.combat as Record<string, unknown>).unloweredFact = true;

        const { dropped } = specFromState(declared, {
            mySeatId: declared.players[0].id,
        });

        expect(dropped).toContain(
            "combat: live-only state not captured (unloweredFact)"
        );
    });

    it("reports an OPEN declaration's exert choice on a creature that is not attacking (CR 508.1g)", () => {
        const declared = declaredCombatState();
        declared.combat!.confirmed = false;
        // The blocker's id: no attacker slot names it, so no `exerted` index
        // can say it, and the confirmation would pay a cost the spec lost.
        declared.combat!.exertedIds = [declared.players[1].battlefield[0].id];

        const { spec, dropped } = specFromState(declared, {
            mySeatId: declared.players[0].id,
        });

        expect(spec.combat?.exerted).toBeUndefined();
        expect(dropped.some((d) => d.includes("an exert choice"))).toBe(true);
    });

    it("lowers a CONFIRMED declaration's paid exert record without the creature that left (CR 508.1g)", () => {
        const declared = declaredCombatState();
        const attacker = declared.players[0].battlefield[0];
        declared.combat!.exertedIds = [attacker.id, "gone-creature"];

        const { spec, dropped } = specFromState(declared, {
            mySeatId: declared.players[0].id,
        });

        expect(spec.combat?.exerted).toEqual([0]);
        expect(dropped.filter((d) => d.startsWith("combat:"))).toEqual([]);
    });

    it("reports a parked mana attack tax the board does not charge (CR 508.1h)", () => {
        const declared = declaredCombatState();
        declared.combat!.confirmed = false;
        // No taxing permanent is on the board, so the rebuild's own charge
        // would park nothing: the cost cannot be re-derived.
        declared.combat!.pendingAttackManaTax = {
            playerId: declared.players[0].id,
            cost: { generic: 2 },
            reason: "Creatures can't attack you unless their controller pays {2}",
            tappedLandIds: [],
        };

        const { spec, dropped } = specFromState(declared, {
            mySeatId: declared.players[0].id,
        });

        expect(spec.combat?.attackTax).toBeUndefined();
        expect(
            dropped.some((d) => d.includes("the parked mana attack tax"))
        ).toBe(true);
    });

    it("reports a parked land-sacrifice attack tax the board does not charge (CR 508.1h)", () => {
        const declared = declaredCombatState();
        declared.combat!.confirmed = false;
        // No taxing permanent is on the board: the rebuild's own charge
        // would ask for no land at all.
        declared.combat!.pendingAttackSacrifice = {
            playerId: declared.players[0].id,
            reason: "Green creatures can't attack unless their controller sacrifices a land",
            requirements: [{ filter: { types: ["Land"] }, count: 1 }],
            picked: [],
        };

        const { spec, dropped } = specFromState(declared, {
            mySeatId: declared.players[0].id,
        });

        expect(spec.combat?.attackTax).toBeUndefined();
        expect(
            dropped.some((d) =>
                d.includes("the parked land-sacrifice attack tax")
            )
        ).toBe(true);
    });

    it("reports an attacker left blocked with no blocker assigned (CR 509.1h)", () => {
        const declared = declaredCombatState();
        // The blocker was removed from combat; CR 509.1h keeps its attacker
        // BLOCKED, and re-deriving blocked status from the assignments cannot
        // reach that.
        declared.combat!.blockerAssignments = {};

        const { dropped } = specFromState(declared, {
            mySeatId: declared.players[0].id,
        });

        expect(
            dropped.some((d) => d.includes("recorded as blocked (CR 509.1h)"))
        ).toBe(true);
    });

    it("reports non-empty libraries as dropped (library contents are out of scope for a spec)", () => {
        const base = makeState();
        const state = buildStateFromScenario(base, { cards: [] });
        state.players[0].library.push(
            makeInstance(forest().id, {
                controllerId: state.players[0].id,
                ownerId: state.players[0].id,
                zone: "library",
            })
        );

        const { dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        expect(dropped.some((d) => d.startsWith("me's library:"))).toBe(true);
    });

    it("LOWERS a continuous effect (e.g. a temporary P/T buff) rather than reporting the whole registry (issue #3488)", () => {
        const base = makeState();
        const state = buildStateFromScenario(base, {
            cards: [{ name: grizzlyBears().name, owner: "me" }],
        });
        // CR 613.4c (ADR 0082, PRD #2064 S6) — an until-end-of-turn pump is a
        // Continuous Effects Registry entry, so what it leaves is on the GAME
        // state rather than on the permanent. Until issue #3488 the spec had no
        // field for one and `continuousEffects` was deliberately absent from
        // `GAME_STATE_ALLOWLIST`, so the whole registry surfaced as one blunt
        // line. It is carried now — this case is kept, inverted, as the pin on
        // that line never coming back.
        state.continuousEffects = [
            {
                id: "ce-1",
                layer: 7,
                sublayer: "7c",
                timestamp: 1,
                expiry: {
                    kind: "duration",
                    duration: { phase: "end-of-turn" },
                    controllerId: state.players[0].id,
                },
                affected: {
                    kind: "instances",
                    instanceIds: [state.players[0].battlefield[0].id],
                },
                payload: { kind: "pt-modify", power: 3, toughness: 3 },
                characteristicDefining: false,
            },
        ];

        const { spec, dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        expect(
            dropped.some(
                (d) =>
                    d.startsWith("game state:") &&
                    d.includes("live-only state not captured") &&
                    d.includes("continuousEffects")
            )
        ).toBe(false);
        expect(spec.continuousEffects).toEqual([
            {
                layer: 7,
                sublayer: "7c",
                affected: { me: [grizzlyBears().name] },
                controller: "me",
                duration: { phase: "end-of-turn" },
                payload: { kind: "pt-modify", power: 3, toughness: 3 },
            },
        ]);
    });

    // Review finding on issue #2148/PR #2866: `dropped[]` was exhaustive only
    // for `CardInstanceState` (via `CARD_STATE_ALLOWLIST` +
    // `reportCardResidue`) — `GameState`/`PlayerState` were instead a
    // hand-enumerated ~25-check list that `buildStateFromScenario` restores
    // NONE of the rest of, so any of the ~40 other live fields vanished
    // silently while the Debug panel affirmatively claimed a faithful
    // capture. This reproduces the reviewer's own disproof scratch test
    // (landsPlayedThisTurn/energyCounters/maxHandSizeOverride/skipNextTurn/
    // spellsCastThisTurn per player, plus the global turn-scoped flags) as a
    // real suite test, now that `reportGameStateResidue`/
    // `reportPlayerStateResidue` (the same allowlist-scan shape as the card
    // level) cover them.
    it("reports player- and game-level turn-scoped bookkeeping the spec has no field for, rather than a silent faithful-capture claim (review finding on #2866)", () => {
        const base = makeState();
        const state = buildStateFromScenario(base, {
            cards: [{ name: grizzlyBears().name, owner: "me" }],
            phase: "PRECOMBAT_MAIN",
        });
        const me = state.players[0];
        me.landsPlayedThisTurn = 1;
        me.energyCounters = 5;
        me.maxHandSizeOverride = "unlimited";
        me.skipNextTurn = 1;
        me.spellsCastThisTurn = 3;
        state.landPlayLocked = true;
        state.cannotCastSpellsThisTurn = [{ playerId: me.id }];
        state.skipDrawStepThisTurn = [me.id];
        state.pendingExtraCleanupStep = true;
        state.preventAllCombatDamageThisTurn = true;

        const { spec, dropped } = specFromState(state, { mySeatId: me.id });

        // `landsPlayedThisTurn` used to head this list — it was the issue's
        // own named failure mode. Issue #3446 gave the spec a `landsPlayed`
        // field, so it is now CAPTURED rather than reported; the assertion
        // that it round-trips lives with the other lowered fields below.
        const gameStateResidue = dropped.find((d) =>
            d.startsWith("game state: live-only state not captured")
        );
        const playerResidue = dropped.find((d) =>
            d.startsWith("me: live-only player state not captured")
        );
        expect(gameStateResidue).toBeDefined();
        expect(gameStateResidue).toContain("pendingExtraCleanupStep");
        // …and the skipped draw step and skipped turns are no longer among
        // them: issue #12484 gave the spec `turnStructure` (CR 504.1 /
        // 614.10), so they are carried rather than reported.
        expect(gameStateResidue).not.toContain("skipDrawStepThisTurn");
        expect(spec.turnStructure).toEqual({
            skipDrawStepThisTurn: ["me"],
            skipNextTurn: { me: 1 },
        });
        // Every player field is carried now (the library is reported on its
        // own line), so no player residue line stands.
        expect(playerResidue).toBeUndefined();
        // …and the player restrictions are no longer among them: issue #12478
        // gave the spec `cannotCastSpellsThisTurn` and re-derives the land
        // lock cache from the board (CR 601.3 / 101.2).
        for (const field of ["landPlayLocked", "cannotCastSpellsThisTurn"]) {
            expect(gameStateResidue).not.toContain(field);
        }
        expect(spec.cannotCastSpellsThisTurn).toEqual([{ player: "me" }]);
        // …and the Fog is no longer among them: issue #12476 gave the spec
        // `damageShields`, so it is carried rather than reported (CR 615).
        expect(gameStateResidue).not.toContain(
            "preventAllCombatDamageThisTurn"
        );
        expect(spec.damageShields).toEqual({
            preventAllCombatDamageThisTurn: true,
        });
        // CR 402.2 — the hand size override is the spec's own per-seat field.
        expect(spec.maxHandSizeOverride).toEqual({ me: "unlimited" });
        // …and `spellsCastThisTurn`: issue #3449 gave the spec a field for it,
        // so it is carried rather than reported.
        expect(spec.spellsCastThisTurn).toEqual({ me: 3, opp: 0 });
        // `energyCounters` likewise: the spec's `energy` pair (CR 107.14).
        expect(spec.energy).toEqual({ me: 5 });
    });

    it("reports a Continuous Effects Registry entry as unrepresentable (PRD #2064 S3)", () => {
        // `ScenarioSpec` has no field for `state.continuousEffects`, and S3 is
        // the registry's first producer — so a live position carrying one CAN
        // be lowered, but not faithfully. The generic top-level residue scan is
        // what says so; this pins that it keeps saying so rather than the entry
        // going quietly missing from a saved scenario.
        const bear = makeInstance(grizzlyBears().id, { id: "bear" });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [bear] }),
                makePlayer("p2"),
            ],
        });
        state.continuousEffects = [
            {
                id: "ce-1",
                layer: 6,
                timestamp: 1,
                expiry: {
                    kind: "counter",
                    permanentId: "bear",
                    counterType: "paralyzation",
                },
                affected: { kind: "instances", instanceIds: ["bear"] },
                payload: {
                    kind: "keyword-grant",
                    keyword: "does-not-untap",
                },
                characteristicDefining: false,
            },
        ];

        const { dropped } = specFromState(state, { mySeatId: "p1" });
        expect(dropped.some((d) => d.includes("continuousEffects"))).toBe(true);
    });

    it("does NOT report a duration-scoped keyword strip as dangling residue (PRD #2064 S3)", () => {
        // `removedKeywords` is derived output now, and a duration-scoped strip
        // (Shelkin Brownie) is stamped with the `"indefinite"` sentinel because
        // no source produced it. The dangling test asks "is this sourceId still
        // on a battlefield?", which no sentinel can answer — without the skip
        // every such strip reported as unrecoverable on every save.
        const bear = makeInstance(grizzlyBears().id, {
            id: "bear",
            staticAbilities: ["flying"],
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [bear] }),
                makePlayer("p2"),
            ],
        });
        const ctx = buildSpellContext(
            state,
            pushSpell(state, grizzlyBears().id, "p1")
        );
        ctx.removeStaticAbilities(
            { type: "permanent", id: "bear" },
            (kw) => kw === "flying",
            { phase: "end-of-turn" }
        );
        expect(removedKeywordRows(state, bear)).toEqual([
            expect.objectContaining({ sourceId: "indefinite" }),
        ]);

        const { dropped } = specFromState(state, { mySeatId: "p1" });
        expect(
            dropped.some((d) => d.includes("removedKeywords stripped by"))
        ).toBe(false);
    });

    it("reports abilitiesSuppressedBy sourced from a permanent that has already left the battlefield (dangling sourceId), unlike a still-present source which is rebuild behaviour and stays silent", () => {
        const base = makeState();
        const state = buildStateFromScenario(base, {
            cards: [{ name: grizzlyBears().name, owner: "me" }],
        });
        const bear = state.players[0].battlefield[0];
        // No permanent on either battlefield has this id — simulates a
        // stripper source that has since left play, the one shape
        // `beginApplyingStaticEffects` cannot replay on reload.
        bear.abilitiesSuppressedBy = [{ sourceId: "gone-forever", seq: 1 }];

        const { dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        expect(
            dropped.some((d) => d.includes("abilitiesSuppressedBy a source"))
        ).toBe(true);
    });

    it("does NOT flag abilitiesSuppressedBy sourced from a still-present battlefield permanent — beginApplyingStaticEffects re-derives it on reload (no false positive)", () => {
        const base = makeState();
        const state = buildStateFromScenario(base, {
            cards: [
                { name: grizzlyBears().name, owner: "me" },
                { name: shivanDragon().name, owner: "me" },
            ],
        });
        const [bear, dragon] = state.players[0].battlefield;
        bear.abilitiesSuppressedBy = [{ sourceId: dragon.id, seq: 1 }];

        const { dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        expect(
            dropped.some((d) => d.includes("removedKeywords stripped by"))
        ).toBe(false);
        expect(
            dropped.some((d) => d.includes("abilitiesSuppressedBy a source"))
        ).toBe(false);
    });

    // Review finding on issue #2148/PR #2866, round 2 (low severity): the
    // three `granted*` arrays are `auraId`-keyed exactly like
    // `removedKeywords`/`abilitiesSuppressedBy` are `sourceId`-keyed — a
    // dangling `auraId` (its aura has left both battlefields) is the same
    // un-replayable shape `reportDanglingStripperResidue` already catches
    // for the stripper arrays, one field over.
    it("reports grantedActivatedAbilities/grantedTriggeredAbilities sourced from an aura that has already left the battlefield (dangling auraId)", () => {
        const base = makeState();
        const state = buildStateFromScenario(base, {
            cards: [{ name: grizzlyBears().name, owner: "me" }],
        });
        const bear = state.players[0].battlefield[0];
        // No permanent on either battlefield has this id — simulates an aura
        // that has since left play, the one shape `beginApplyingStaticEffects`
        // cannot replay on reload.
        bear.grantedActivatedAbilities = [
            {
                sourceCardId: fear().id,
                abilityId: "a1",
                auraId: "gone-forever",
            },
        ];
        bear.grantedTriggeredAbilities = [
            {
                sourceCardId: fear().id,
                abilityId: "t1",
                auraId: "gone-forever",
            },
        ];

        const { dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        for (const field of [
            "grantedActivatedAbilities",
            "grantedTriggeredAbilities",
        ]) {
            expect(
                dropped.some(
                    (d) =>
                        d.includes(field) &&
                        d.includes("no longer on either battlefield")
                )
            ).toBe(true);
        }
    });

    it("does NOT flag grantedActivatedAbilities/grantedTriggeredAbilities sourced from a still-present battlefield aura — beginApplyingStaticEffects re-derives it on reload (no false positive)", () => {
        const base = makeState();
        const state = buildStateFromScenario(base, {
            cards: [
                { name: grizzlyBears().name, owner: "me" },
                { name: shivanDragon().name, owner: "me" },
            ],
        });
        const [bear, dragon] = state.players[0].battlefield;
        bear.grantedActivatedAbilities = [
            { sourceCardId: fear().id, abilityId: "a1", auraId: dragon.id },
        ];
        bear.grantedTriggeredAbilities = [
            { sourceCardId: fear().id, abilityId: "t1", auraId: dragon.id },
        ];

        const { dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        for (const field of [
            "grantedActivatedAbilities",
            "grantedTriggeredAbilities",
        ]) {
            expect(
                dropped.some(
                    (d) =>
                        d.includes(field) &&
                        d.includes("no longer on either battlefield")
                )
            ).toBe(false);
        }
    });

    // Review finding on issue #2148/PR #2866, round 2: the round-1 allowlist
    // fix was correct in isolation but broke the ONLY production consumer —
    // `debug-copy-scenario.tsx` never calls `specFromState` on a raw engine
    // `GameState`; it feeds it `getFullState`'s `projectFullState` result
    // (`FullGameState`), which adds a non-optional top-level `seq` that
    // `GAME_STATE_ALLOWLIST` didn't know about. A test built on a hand-built
    // `GameState` (every other test in this file) cannot see that class of
    // bug — it has to cross the real projection boundary, per
    // `.claude/rules/gre-development.md` § Proof-of-failure / SURFACE
    // assertions.
    it("reports nothing dropped for a clean position bridged through the REAL production path — projectFullState, not a hand-built GameState", () => {
        const { state } = buildComprehensiveState();
        const mySeatId = state.players[0].id;

        const projected = projectFullState(state, 42);

        const { dropped } = specFromState(projected as unknown as GameState, {
            mySeatId,
        });

        expect(dropped).toEqual([]);
    });

    it("does not report the live-choice wire-projection fields (librarySearch/libraryPeek/revealedHand) as dropped while a search-library choice is on the stack", () => {
        const base = makeState();
        const state = buildStateFromScenario(base, {
            cards: [{ name: grizzlyBears().name, owner: "me" }],
        });
        const me = state.players[0];
        state.pendingChoices = [
            {
                stackItemId: "stack-1",
                step: 0,
                choiceId: "c1",
                playerId: me.id,
                kind: "search-library",
                zone: "library",
                zoneOwnerId: me.id,
                count: 1,
                prompt: "Search your library for a card.",
            } as PendingChoice,
        ];

        const projected = projectFullState(state, 1);
        // Sanity: the choice really did expose the library face-up on the
        // wire, so this test is exercising the field it claims to.
        expect(projected.players[0].librarySearch).toBeDefined();

        const { dropped } = specFromState(projected as unknown as GameState, {
            mySeatId: me.id,
        });

        for (const field of ["librarySearch", "libraryPeek", "revealedHand"]) {
            expect(dropped.some((d) => d.includes(field))).toBe(false);
        }
        // The choice itself is genuinely unlowerable (no checkpointed object
        // on the stack raised it, issue #5525) and SHOULD still be reported —
        // this test only guards against the spurious extra.
        expect(
            dropped.some(
                (d) => d.startsWith("stack:") && d.includes("awaiting input")
            )
        ).toBe(true);
    });
});

// CR 113.6c (issue #3278) — a scenario-placed zone-conditional card.
//
// `debugSetupScenario` (`convex/game.ts`) PERSISTS whatever this builder
// returns, with no action in between, so leaving the materialisation to the
// next state-based-action sweep writes a wrong state to the database: a Grist
// placed in a graveyard is a bare Planeswalker card there until something
// happens to sweep, and the first thing a scenario is loaded to do is a READ.
describe("scenario-placed off-battlefield characteristics (CR 113.6c)", () => {
    const GRIST = "Grist, the Hunger Tide";

    it("materialises the zone characteristics on a graveyard card, with no SBA entry in between", () => {
        const state = buildStateFromScenario(makeState(), {
            cards: [{ name: GRIST, owner: "me", zone: "graveyard" }],
        });

        const grist = state.players[0].graveyard.find(
            (c) =>
                tryGetDefinition((c.card as { id?: string }).id!)?.name ===
                GRIST
        );
        expect(grist).toBeDefined();
        // Printed Planeswalker — Grist; a 1/1 Insect creature everywhere but
        // the battlefield, ADDITIVELY (CR 205.1b).
        expect(grist!.types).toContain("Planeswalker");
        expect(grist!.types).toContain("Creature");
        expect(grist!.subtypes).toContain("Grist");
        expect(grist!.subtypes).toContain("Insect");
        expect(grist!.power).toBe(1);
        expect(grist!.toughness).toBe(1);
    });

    it("makes it a legal Animate Dead target as the first read after setup", () => {
        // The acceptance shape from the issue: "enchant creature card in a
        // graveyard" offers a scenario-placed Grist immediately. This is the
        // FAMILY B half — `getLegalTargets`' graveyard branch reads the
        // INSTANCE's `types`, so it is right only if the builder wrote them.
        const state = buildStateFromScenario(makeState(), {
            cards: [{ name: GRIST, owner: "me", zone: "graveyard" }],
        });
        const gristId = state.players[0].graveyard.find(
            (c) =>
                tryGetDefinition((c.card as { id?: string }).id!)?.name ===
                GRIST
        )!.id;

        const offered = getLegalTargets(
            state,
            animateDead().targetRequirement!,
            NO_TARGETING_SOURCE,
            state.players[0].id
        );

        expect(offered.map((t) => t.id)).toContain(gristId);
    });

    it("leaves a BATTLEFIELD copy on its printed line", () => {
        // The negative half: CR 113.6c switches the ability off on the
        // battlefield, so the sweep must not reach a battlefield permanent.
        const state = buildStateFromScenario(makeState(), {
            cards: [{ name: GRIST, owner: "me" }],
        });

        const grist = state.players[0].battlefield.find(
            (c) =>
                tryGetDefinition((c.card as { id?: string }).id!)?.name ===
                GRIST
        )!;
        expect(grist.types).toEqual(["Planeswalker"]);
        expect(grist.subtypes ?? []).not.toContain("Insect");
        expect(grist.power).toBeUndefined();
    });
});

// ---- CR 102.1 / 117.1 / 117.4 (issue #3454) -------------------------------
//
// The turn holder and the priority holder decide WHICH decision a rebuilt
// position poses. Before the spec could carry them, every position captured
// with priority on the opponent's turn rebuilt as the judged seat's own turn —
// offering the sorcery-speed moves it did not have (CR 307.1), while `pass`
// existed in both lists, so the pick still resolved and nothing downstream
// noticed the answer was to another question. The verdict quiz refused that
// whole class rather than file it (PRD #3397).
describe("buildStateFromScenario — turn holder, priority and passCount (issue #3454)", () => {
    /** A board where "me" holds a land, a creature and an instant, with mana
     *  to cast any of them. The TIMING half of this fixture is exercised in
     *  `scenarioBuilderTiming.bot.test.ts` — that assertion needs
     *  `enumerateMoves`, which is a bot-only module (`bot-suite-boundary`). */
    const TIMING_BOARD: ScenarioSpec = {
        cards: [
            { name: forest().name, owner: "me", zone: "hand" },
            { name: grizzlyBears().name, owner: "me", zone: "hand" },
            { name: grizzlyBears().name, owner: "opp", zone: "battlefield" },
        ],
        landCount: 4,
    };

    it("sets the turn holder the spec names, leaving priority with the judged seat", () => {
        const state = buildStateFromScenario(makeState(), {
            ...TIMING_BOARD,
            activePlayer: "opp",
            priority: "me",
            passCount: 1,
        });

        expect(state.activePlayerId).toBe(state.players[1].id);
        expect(state.priorityPlayerId).toBe(state.players[0].id);
        expect(state.passCount).toBe(1);
    });

    // THE behavioural claim (CR 307.1): on the opponent's turn the judged seat
    // may only act at instant speed. A rebuild that got the turn holder wrong
    // fails HERE, loudly, rather than by quietly offering a bigger list.
    it("leaves the base state's turn holder alone, and starts a fresh priority round, when the spec omits all three", () => {
        // The pre-#3454 contract every stored spec and every blade entry was
        // written against: absent means unchanged, exactly as `phase` is.
        const base = makeState();
        base.activePlayerId = base.players[1].id;
        base.priorityPlayerId = base.players[0].id;
        base.passCount = 1;

        const state = buildStateFromScenario(base, { cards: [] });

        expect(state.activePlayerId).toBe(state.players[1].id);
        expect(state.priorityPlayerId).toBe(state.players[1].id);
        expect(state.passCount).toBe(0);

        // …and the SAME base with the field present moves the turn holder, so
        // this block proves the field rather than only the absence (a test
        // that stays green with the feature reverted is not evidence).
        const claimed = buildStateFromScenario(base, {
            cards: [],
            activePlayer: "me",
        });
        expect(claimed.activePlayerId).toBe(claimed.players[0].id);
    });

    it("round-trips a position taken on the opponent's turn through specFromState", () => {
        const live = buildStateFromScenario(makeState(), TIMING_BOARD);
        live.activePlayerId = live.players[1].id;
        live.priorityPlayerId = live.players[0].id;
        live.passCount = 1;

        const { spec, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });

        expect(spec.activePlayer).toBe("opp");
        expect(spec.priority).toBe("me");
        expect(spec.passCount).toBe(1);
        // Both notes are gone: the spec carries the fact, so it is no longer a
        // loss to report.
        expect(dropped.some((d) => d.startsWith("active player"))).toBe(false);
        expect(dropped.some((d) => d.startsWith("priority:"))).toBe(false);

        const rebuilt = buildStateFromScenario(makeState(), spec);
        expect(rebuilt.activePlayerId).toBe(rebuilt.players[1].id);
        expect(rebuilt.priorityPlayerId).toBe(rebuilt.players[0].id);
        expect(rebuilt.passCount).toBe(1);
    });

    it("lowers the quiet case explicitly rather than as an absence", () => {
        // Mirrors `life`: "me is active, fresh round" is a real position, and a
        // captured spec must REBUILD it rather than inherit whatever game it is
        // loaded into.
        const { spec } = specFromState(
            buildStateFromScenario(makeState(), { cards: [] }),
            { mySeatId: makeState().players[0].id }
        );
        expect(spec.activePlayer).toBe("me");
        expect(spec.priority).toBe("me");
        expect(spec.passCount).toBe(0);
    });
});

// ---- CR 602.5 / 400.7 (issue #3448) ---------------------------------------
//
// `activationsThisTurn` is what makes "activate this ability only once each
// turn" stick (CR 602.5). Before the spec could carry it, every rebuilt card
// came back with its per-turn activations unspent, so a position whose
// once-each-turn ability had already been used rebuilt with that ability legal
// again — an extra candidate, which is precisely the mismatch the verdict quiz
// refuses a decision on (PRD #3397).
//
// The field is NOT battlefield-only. The engine keeps the tally on a card that
// has LEFT play and clears it on the way back in
// (`resetBattlefieldTransientState`, CR 400.7 — what re-enters is a new object
// with a fresh quota), which is why the quiz's capture saw a cracked fetchland
// in the graveyard still carrying one. That is live state, not an engine bug,
// so the spec lowers it in every zone.
//
// The BEHAVIOURAL half — that the rebuilt position offers no activation of the
// spent ability — lives in `scenarioBuilderActivations.bot.test.ts`, because
// it reads `enumerateMoves` (a bot-only module, `bot-suite-boundary.test.ts`).
describe("buildStateFromScenario — per-turn activation tallies (issue #3448)", () => {
    /** Gaea's Touch's `oncePerTurn` ability (CR 602.5 "only once each turn").
     *  The tally is keyed by ability id, exactly as the engine keys it. */
    const ABILITY = "gaeas-touch-forest";

    function permanent(state: GameState, seat: 0 | 1) {
        return state.players[seat].battlefield.find(
            (c) => (c.card as { id?: string }).id === gaeasTouch().id
        );
    }

    it("places the declared tally on a battlefield permanent (CR 602.5)", () => {
        const state = buildStateFromScenario(makeState(), {
            cards: [
                {
                    name: gaeasTouch().name,
                    owner: "me",
                    activations: { [ABILITY]: 1 },
                },
                { name: gaeasTouch().name, owner: "opp" },
            ],
        });

        expect(permanent(state, 0)?.activationsThisTurn).toEqual({
            [ABILITY]: 1,
        });
        // The seat that declared nothing keeps a fresh quota — the field is
        // per-INSTANCE, never a board-wide stamp.
        expect(permanent(state, 1)?.activationsThisTurn).toBeUndefined();
    });

    it("round-trips the tally in every lowerable zone and on a token, dropping nothing (CR 400.7)", () => {
        const base = makeState();
        const spec: ScenarioSpec = {
            cards: [
                {
                    name: gaeasTouch().name,
                    owner: "me",
                    activations: { [ABILITY]: 1 },
                },
                // A token carries the same field: it is placed through the
                // token primitive rather than `makeInstance`, a separate seam
                // that would silently drop the tally now that the residue
                // reporter allowlists it. The ability id is opaque to the
                // builder (as a counter TYPE is), so any key round-trips.
                {
                    name: "Wasp",
                    owner: "me",
                    token: true,
                    activations: { [ABILITY]: 3 },
                },
                {
                    name: gaeasTouch().name,
                    owner: "opp",
                    zone: "graveyard",
                    activations: { [ABILITY]: 2 },
                },
                // All four lowerable zones, because the allowlist entry this
                // change adds is what STOPS `reportCardResidue` naming the key:
                // with the safety net gone, a zone `lowerCard` forgot would be
                // a silent drop rather than a `dropped[]` line.
                {
                    name: gaeasTouch().name,
                    owner: "me",
                    zone: "hand",
                    activations: { [ABILITY]: 4 },
                },
                {
                    name: gaeasTouch().name,
                    owner: "me",
                    zone: "exile",
                    activations: { [ABILITY]: 5 },
                },
            ],
        };
        const state = buildStateFromScenario(base, spec);

        const { spec: lowered, dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        // The whole point: nothing here is unlowerable any more. A graveyard
        // card carrying a tally used to read as `live-only state not captured
        // (activationsThisTurn)`.
        expect(dropped).toEqual([]);
        expect(
            lowered.cards.find((c) => c.owner === "me" && !c.token)?.activations
        ).toEqual({ [ABILITY]: 1 });
        expect(lowered.cards.find((c) => c.token)?.activations).toEqual({
            [ABILITY]: 3,
        });
        expect(
            lowered.cards.find((c) => c.zone === "graveyard")?.activations
        ).toEqual({ [ABILITY]: 2 });
        expect(
            lowered.cards.find((c) => c.zone === "hand")?.activations
        ).toEqual({ [ABILITY]: 4 });
        expect(
            lowered.cards.find((c) => c.zone === "exile")?.activations
        ).toEqual({ [ABILITY]: 5 });

        const rebuilt = buildStateFromScenario(base, lowered);
        expect(permanent(rebuilt, 0)?.activationsThisTurn).toEqual({
            [ABILITY]: 1,
        });
        expect(
            rebuilt.players[0].battlefield.find((c) => c.isToken)
                ?.activationsThisTurn
        ).toEqual({ [ABILITY]: 3 });
        expect(rebuilt.players[1].graveyard[0]?.activationsThisTurn).toEqual({
            [ABILITY]: 2,
        });
        expect(rebuilt.players[0].hand[0]?.activationsThisTurn).toEqual({
            [ABILITY]: 4,
        });
        expect(rebuilt.players[0].exile[0]?.activationsThisTurn).toEqual({
            [ABILITY]: 5,
        });
    });

    it("drops a count of zero — an absent key already says 'not activated'", () => {
        const state = buildStateFromScenario(makeState(), {
            cards: [
                {
                    name: gaeasTouch().name,
                    owner: "me",
                    activations: { [ABILITY]: 0 },
                },
            ],
        });

        // Kept, a zero would rebuild into a spec `specFromState` never writes,
        // so the round trip would stop being a fixed point.
        expect(permanent(state, 0)?.activationsThisTurn).toBeUndefined();
        const { spec } = specFromState(state, {
            mySeatId: state.players[0].id,
        });
        expect(spec.cards[0]?.activations).toBeUndefined();
    });
});

describe("buildStateFromScenario — what has already been cast (issue #3449)", () => {
    // The three tallies a rebuild used to open at zero. Each test asserts on
    // the DECISION the rebuilt position poses (a legal action, a copy count),
    // never on the field itself: a field that survives the round trip but
    // changes no move is a field the verdict quiz cannot use.

    it("seeds both per-seat tallies and the storm count (CR 601.2i / 702.40a)", () => {
        const state = buildStateFromScenario(makeState(), {
            cards: [],
            spellsCastThisTurn: { me: 2, opp: 1 },
            spellsCastThisGame: { me: 6, opp: 4 },
            stormCount: 5,
        });

        expect(state.players[0].spellsCastThisTurn).toBe(2);
        expect(state.players[1].spellsCastThisTurn).toBe(1);
        expect(state.players[0].spellsCastThisGame).toBe(6);
        expect(state.players[1].spellsCastThisGame).toBe(4);
        // The game-level Storm tally is its OWN number, never the sum of the
        // two seats — 5 is a value that sum (3) cannot produce, so a
        // sum-derived implementation reds here.
        expect(state.spellsCastThisTurn).toBe(5);
    });

    it("keeps the storm count independent of the per-seat tallies", () => {
        const state = buildStateFromScenario(makeState(), {
            cards: [],
            spellsCastThisTurn: { me: 2, opp: 2 },
            stormCount: 1,
        });
        expect(state.spellsCastThisTurn).toBe(1);
    });

    it("drops a seat's per-type split when the spec re-seeds that seat's total (CR 205.2b)", () => {
        const base = makeState();
        base.players[0].spellTypesCastThisTurn = { Creature: 1 };
        base.players[1].spellTypesCastThisTurn = { Instant: 2 };

        const state = buildStateFromScenario(base, {
            cards: [],
            spellsCastThisTurn: { me: 0 },
        });

        // The live game's "one creature spell" must not outlive a spec that
        // says this seat has cast nothing; the unseeded seat keeps its split.
        expect(state.players[0].spellTypesCastThisTurn).toBeUndefined();
        expect(state.players[1].spellTypesCastThisTurn).toEqual({
            Instant: 2,
        });
    });

    it("leaves all three alone when the spec omits them", () => {
        const base = makeState();
        base.players[0].spellsCastThisGame = 5;
        base.spellsCastThisTurn = 2;

        const state = buildStateFromScenario(base, { cards: [] });

        // Absent means UNCHANGED, this builder's standing convention for every
        // optional field (`phase`, `turn`), so a spec written before #3449
        // keeps the meaning it has always had.
        expect(state.players[0].spellsCastThisGame).toBe(5);
        expect(state.spellsCastThisTurn).toBe(2);

        // …and an explicit 0 is a real claim, not "absent": it is exactly the
        // state Once Upon a Time's free cast needs on a live game that has
        // already seen spells.
        const zeroed = buildStateFromScenario(base, {
            cards: [],
            spellsCastThisGame: { me: 0 },
            stormCount: 0,
        });
        expect(zeroed.players[0].spellsCastThisGame).toBe(0);
        expect(zeroed.spellsCastThisTurn).toBe(0);
    });

    // ACCEPTANCE CRITERION — the lifetime tally gates a COST (CR 118.9), so it
    // gates legality. Asserted on the enumerated action with no mana anywhere:
    // only the free alternative cost can make "cast" legal at all.
    it("denies Once Upon a Time's free cast to a seat that has already cast this game (CR 118.9)", () => {
        const board: ScenarioSpec = {
            cards: [{ name: onceUponATime().name, owner: "me", zone: "hand" }],
        };

        const fresh = buildStateFromScenario(makeState(), board);
        const freshCard = fresh.players[0].hand[0];
        expect(getLegalActions(fresh, fresh.players[0], freshCard)).toContain(
            "cast"
        );

        const spent = buildStateFromScenario(makeState(), {
            ...board,
            spellsCastThisGame: { me: 1 },
        });
        const spentCard = spent.players[0].hand[0];
        expect(
            getLegalActions(spent, spent.players[0], spentCard)
        ).not.toContain("cast");
    });

    // ACCEPTANCE CRITERION — a storm spell cast in a rebuilt position makes
    // one copy per spell cast before it this turn (CR 702.40a), so the seeded
    // count has to reach `emitSpellCastEvent`'s `priorSpellCount`.
    it("makes a storm spell copy itself once per seeded storm count (CR 702.40a)", () => {
        const state = buildStateFromScenario(makeState(), {
            cards: [],
            stormCount: 3,
        });

        const gs = pushSpell(state, grapeshot().id, state.players[0].id, [
            { type: "player", id: state.players[1].id },
        ]);
        emitSpellCastEvent(state, gs);

        const trigger = state.stack[state.stack.length - 1];
        expect(trigger.triggeredAbilityId).toBe("storm");
        expect(trigger.castCopiesRemaining).toBe(3);

        // Drain: the trigger creates three copies, then each copy and the
        // original resolve one at a time (CR 608.3) — 4 damage in total.
        while (state.stack.length > 0) resolveTopOfStack(state);
        expect(state.players[1].life).toBe(16);
    });

    it("round-trips all three through specFromState with nothing dropped", () => {
        const live = buildStateFromScenario(makeState(), { cards: [] });
        live.players[0].spellsCastThisTurn = 2;
        live.players[1].spellsCastThisTurn = 1;
        live.players[0].spellsCastThisGame = 6;
        live.players[1].spellsCastThisGame = 4;
        live.spellsCastThisTurn = 3;

        const { spec, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });

        expect(spec.spellsCastThisTurn).toEqual({ me: 2, opp: 1 });
        expect(spec.spellsCastThisGame).toEqual({ me: 6, opp: 4 });
        expect(spec.stormCount).toBe(3);
        expect(dropped.filter((d) => d.includes("spellsCast"))).toEqual([]);

        const rebuilt = buildStateFromScenario(makeState(), spec);
        expect(rebuilt.players[0].spellsCastThisTurn).toBe(2);
        expect(rebuilt.players[1].spellsCastThisTurn).toBe(1);
        expect(rebuilt.players[0].spellsCastThisGame).toBe(6);
        expect(rebuilt.players[1].spellsCastThisGame).toBe(4);
        expect(rebuilt.spellsCastThisTurn).toBe(3);
    });

    it("lowers the quiet case explicitly rather than as an absence", () => {
        const quiet = buildStateFromScenario(makeState(), { cards: [] });
        const { spec } = specFromState(quiet, {
            mySeatId: quiet.players[0].id,
        });
        // Mirrors `life` / `activePlayer`: an omitted field leaves the REBUILD
        // BASE untouched, and `debugSetupScenario` rebuilds onto the live game.
        // So a genuine "nothing has been cast" capture written as an absence
        // and loaded mid-turn would inherit that game's storm count and make
        // every storm spell in the scenario copy itself (CR 702.40a).
        expect(spec.spellsCastThisTurn).toEqual({ me: 0, opp: 0 });
        expect(spec.spellsCastThisGame).toEqual({ me: 0, opp: 0 });
        expect(spec.stormCount).toBe(0);

        // And the rebuild CLEARS a dirty base rather than inheriting it —
        // the whole point of writing the zero.
        const dirty = makeState();
        dirty.players[0].spellsCastThisGame = 4;
        dirty.spellsCastThisTurn = 2;
        const rebuilt = buildStateFromScenario(dirty, spec);
        expect(rebuilt.players[0].spellsCastThisGame).toBe(0);
        expect(rebuilt.spellsCastThisTurn).toBe(0);
    });
});

// ---------------------------------------------------------------------------
// Issue #3453 (PRD #3397) — the RETROSPECTIVE per-turn tallies: what has
// already happened this turn that a card still reads. Before these fields the
// rebuild opened at zero on all of them, so a decision taken after the damage
// / the life gain / the death was judged on a board where none of it had
// happened.
// ---------------------------------------------------------------------------

describe("buildStateFromScenario — retrospective per-turn tallies (issue #3453)", () => {
    // CR 120.3a / 119.3 / 700.4 / 508.1a — all five seeded from the spec, in
    // the engine's own shape (a `playerId → amount` record where the engine
    // keys by player).
    it("seeds damage taken, artifact damage, life gained, deaths and the attack flag", () => {
        const built = buildStateFromScenario(makeState(), {
            cards: [],
            damageDealtToPlayerThisTurn: { me: 4, opp: 1 },
            artifactDamageToPlayerThisTurn: { me: 2 },
            lifeGainedThisTurn: { me: 3, opp: 0 },
            deathsThisTurn: 2,
            creatureAttackedThisTurn: true,
        });
        expect(built.damageDealtToPlayerThisTurn).toEqual({ p1: 4, p2: 1 });
        expect(built.artifactDamageToPlayerThisTurn).toEqual({ p1: 2 });
        expect(built.lifeGainedThisTurn).toEqual({ p1: 3 });
        expect(built.deathsThisTurn).toBe(2);
        expect(built.creatureAttackedThisTurn).toBe(true);
    });

    // `debugSetupScenario` rebuilds onto the LIVE game, so an omitted tally
    // must mean "nothing happened", not "inherit the game I am loaded into".
    it("clears a live game's tallies when the spec names none", () => {
        const base = makeState();
        base.damageDealtToPlayerThisTurn = { p1: 7 };
        base.artifactDamageToPlayerThisTurn = { p1: 7 };
        base.lifeGainedThisTurn = { p2: 9 };
        base.deathsThisTurn = 3;
        base.creatureAttackedThisTurn = true;
        base.abilityResolutionCounts = { "stale:ability": 4 };
        base.lastKnownCopiable = {
            stale: { defId: grizzlyBears().id, turn: 1 },
        };
        base.cleanupBookkeepingTurn = 1;
        const built = buildStateFromScenario(base, { cards: [] });
        expect(built.damageDealtToPlayerThisTurn).toBeUndefined();
        expect(built.artifactDamageToPlayerThisTurn).toBeUndefined();
        expect(built.lifeGainedThisTurn).toBeUndefined();
        expect(built.deathsThisTurn).toBeUndefined();
        expect(built.creatureAttackedThisTurn).toBeUndefined();
        expect(built.abilityResolutionCounts).toBeUndefined();
        // CR 608.2h / 111.12 (ADR 0086) and CR 514.3a — the two allowlisted
        // ledgers: both are keyed to a board the rebuild has replaced, so the
        // correct rebuilt value is "none" and the engine re-stamps them.
        expect(built.lastKnownCopiable).toBeUndefined();
        expect(built.cleanupBookkeepingTurn).toBeUndefined();
    });

    it("round-trips every tally through specFromState with no game-state residue", () => {
        const live = buildStateFromScenario(makeState(), {
            cards: [{ name: "Grizzly Bears", owner: "me" }],
        });
        live.damageDealtToPlayerThisTurn = { p1: 5, p2: 2 };
        live.artifactDamageToPlayerThisTurn = { p1: 3 };
        live.lifeGainedThisTurn = { p1: 6 };
        live.deathsThisTurn = 4;
        live.creatureAttackedThisTurn = true;
        // The two allowlisted ledgers are present on the live state too — the
        // point of this case is that neither reads as residue any more.
        live.lastKnownCopiable = {
            gone: { defId: grizzlyBears().id, turn: live.turn },
        };
        live.cleanupBookkeepingTurn = live.turn - 1;

        const { spec, dropped } = specFromState(live, { mySeatId: "p1" });
        expect(dropped.filter((d) => d.startsWith("game state:"))).toEqual([]);
        const rebuilt = buildStateFromScenario(makeState(), spec);
        expect(rebuilt.damageDealtToPlayerThisTurn).toEqual({ p1: 5, p2: 2 });
        expect(rebuilt.artifactDamageToPlayerThisTurn).toEqual({ p1: 3 });
        expect(rebuilt.lifeGainedThisTurn).toEqual({ p1: 6 });
        expect(rebuilt.deathsThisTurn).toBe(4);
        expect(rebuilt.creatureAttackedThisTurn).toBe(true);
    });

    // The behavioural half: a card that READS the tally must do in the rebuild
    // what it did live. Simulacrum — "You gain life equal to the damage dealt
    // to you this turn" (CR 120.3a).
    it("Simulacrum reads the rebuilt damage tally, not zero", () => {
        const built = buildStateFromScenario(makeState(), {
            cards: [{ name: "Grizzly Bears", owner: "me" }],
            life: { me: 13, opp: 20 },
            damageDealtToPlayerThisTurn: { me: 4 },
        });
        const bear = built.players[0].battlefield[0];
        pushSpell(built, simulacrum().id, "p1", [
            { type: "permanent", id: bear.id },
        ]);
        resolveTopOfStack(built);
        checkStateBasedActions(built);
        // 13 + 4 life, and the 2-toughness bear took 4 and died to SBAs.
        expect(built.players[0].life).toBe(17);
        expect(
            built.players[0].battlefield.find((c) => c.id === bear.id)
        ).toBeUndefined();
    });

    // CR 603.4 — Crested Sunmare's "if you gained life this turn" is checked
    // at trigger time, so a rebuild that lost the tally does not trigger at
    // all: the decision would not even be offered.
    it("Crested Sunmare's intervening-if arms only in a rebuild carrying the life-gain tally", () => {
        const spec: ScenarioSpec = {
            cards: [{ name: "Crested Sunmare", owner: "me" }],
            phase: "END_STEP",
        };
        const withGain = buildStateFromScenario(makeState(), {
            ...spec,
            lifeGainedThisTurn: { me: 3 },
        });
        const without = buildStateFromScenario(makeState(), spec);
        const endStep = {
            type: "PHASE_BEGIN" as const,
            phase: "END_STEP" as const,
            activePlayerId: "p1",
        } as GameEvent;
        expect(collectTriggers(withGain, [endStep]).length).toBe(1);
        expect(collectTriggers(without, [endStep]).length).toBe(0);
    });

    // CR 608.2 / 514.2 — the per-card half. Scythecat Cub's landfall trigger
    // doubles the counters on its SECOND resolution this turn; a rebuild that
    // lost the tally makes every resolution the first one. Driven through the
    // real machinery (`collectTriggers` + the CR 603.3d target announcement),
    // never a hand-built stack item.
    it("Scythecat Cub takes its second-resolution branch in a rebuild seeded with a count of 1", () => {
        const landEntered = {
            type: "PERMANENT_ENTERED" as const,
            instanceId: "land1",
            controllerId: "p1",
            cardId: forest().id,
            types: ["Land"],
        } as GameEvent;
        // The Cub alone on the battlefield is the sole legal "creature you
        // control", so the mandatory target auto-selects (CR 603.3d) and the
        // doubling lands on the Cub's own three counters.
        const cubEntry = {
            name: "Scythecat Cub",
            owner: "me" as const,
            counters: { "+1/+1": 3 },
        };
        const seeded = buildStateFromScenario(makeState(), {
            cards: [
                {
                    ...cubEntry,
                    abilityResolutions: { "scythecat-cub-landfall": 1 },
                },
            ],
        });
        const cub = seeded.players[0].battlefield[0];
        expect(seeded.abilityResolutionCounts).toEqual({
            [`${cub.id}:scythecat-cub-landfall`]: 1,
        });
        seeded.stack.push(...collectTriggers(seeded, [landEntered]));
        expect(raiseTriggerTargetSelection(seeded)).toBe(false);
        expect(resolveTopOfStack(seeded)).not.toBeNull();
        // Second resolution: "double the number of +1/+1 counters" — 3 → 6.
        expect(
            seeded.players[0].battlefield.find((c) => c.id === cub.id)
                ?.counters?.["+1/+1"]
        ).toBe(6);

        // The same board WITHOUT the tally resolves as a FIRST resolution: +1.
        const fresh = buildStateFromScenario(makeState(), {
            cards: [cubEntry],
        });
        const freshCub = fresh.players[0].battlefield[0];
        fresh.stack.push(...collectTriggers(fresh, [landEntered]));
        expect(raiseTriggerTargetSelection(fresh)).toBe(false);
        expect(resolveTopOfStack(fresh)).not.toBeNull();
        expect(
            fresh.players[0].battlefield.find((c) => c.id === freshCub.id)
                ?.counters?.["+1/+1"]
        ).toBe(4);
    });

    // The tally is keyed by an instance id the rebuild reassigns, so the round
    // trip is only lossless because it rides on the CARD and is re-keyed.
    it("round-trips an ability resolution tally onto the rebuilt instance id", () => {
        // The live board's allocator starts high on purpose: `allocInstanceId`
        // counts from `nextInstanceId`, so a live and a rebuilt board built
        // from the same base would hand the Cub the SAME id and the re-keying
        // this whole design exists for would never be exercised.
        const liveBase = makeState();
        liveBase.nextInstanceId = 40;
        const live = buildStateFromScenario(liveBase, {
            cards: [{ name: "Scythecat Cub", owner: "me" }],
        });
        const liveCub = live.players[0].battlefield[0];
        live.abilityResolutionCounts = {
            [`${liveCub.id}:scythecat-cub-landfall`]: 2,
        };
        const { spec, dropped } = specFromState(live, { mySeatId: "p1" });
        expect(dropped.filter((d) => d.startsWith("game state:"))).toEqual([]);
        expect(spec.cards[0].abilityResolutions).toEqual({
            "scythecat-cub-landfall": 2,
        });
        const rebuilt = buildStateFromScenario(makeState(), spec);
        const rebuiltCub = rebuilt.players[0].battlefield[0];
        expect(rebuiltCub.id).not.toBe(liveCub.id);
        expect(rebuilt.abilityResolutionCounts).toEqual({
            [`${rebuiltCub.id}:scythecat-cub-landfall`]: 2,
        });
    });

    // Finding #3 of this issue's review: the three seams the comments claim
    // and nothing exercised — the TOKEN placement path (a separate seam from
    // `makeInstance`), the non-battlefield zones (the dies-trigger shape the
    // design exists for), and the zero-count skip.
    it("round-trips a resolution tally in every lowerable zone and on a token, and drops a zero", () => {
        const ability = "some-trigger";
        const built = buildStateFromScenario(makeState(), {
            cards: [
                {
                    name: gaeasTouch().name,
                    owner: "me",
                    abilityResolutions: { [ability]: 1 },
                },
                {
                    name: "Wasp",
                    owner: "me",
                    token: true,
                    abilityResolutions: { [ability]: 3 },
                },
                {
                    name: gaeasTouch().name,
                    owner: "opp",
                    zone: "graveyard",
                    abilityResolutions: { [ability]: 2 },
                },
                {
                    name: gaeasTouch().name,
                    owner: "me",
                    zone: "hand",
                    abilityResolutions: { [ability]: 4 },
                },
                {
                    name: gaeasTouch().name,
                    owner: "me",
                    zone: "exile",
                    abilityResolutions: { [ability]: 5 },
                },
                // A zero says exactly what an absent key says, so it is not
                // written — otherwise the round trip stops being a fixed point.
                {
                    name: shivanDragon().name,
                    owner: "me",
                    abilityResolutions: { [ability]: 0 },
                },
            ],
        });
        expect(
            Object.values(built.abilityResolutionCounts ?? {}).sort()
        ).toEqual([1, 2, 3, 4, 5]);

        const { spec, dropped } = specFromState(built, { mySeatId: "p1" });
        expect(dropped.filter((d) => d.startsWith("game state:"))).toEqual([]);
        expect(
            dropped.filter((d) => d.startsWith("abilityResolutionCounts:"))
        ).toEqual([]);
        // Every entry came back on ITS OWN card, including the token's and the
        // graveyard / hand / exile ones; the zero came back on none.
        const byName = new Map(
            spec.cards.map((c) => [
                `${c.owner}:${c.zone ?? "battlefield"}:${c.name}`,
                c,
            ])
        );
        expect(
            byName.get("me:battlefield:Gaea's Touch")?.abilityResolutions
        ).toEqual({
            [ability]: 1,
        });
        expect(byName.get("me:battlefield:Wasp")?.abilityResolutions).toEqual({
            [ability]: 3,
        });
        expect(
            byName.get("opp:graveyard:Gaea's Touch")?.abilityResolutions
        ).toEqual({
            [ability]: 2,
        });
        expect(byName.get("me:hand:Gaea's Touch")?.abilityResolutions).toEqual({
            [ability]: 4,
        });
        expect(byName.get("me:exile:Gaea's Touch")?.abilityResolutions).toEqual(
            {
                [ability]: 5,
            }
        );
        expect(
            byName.get("me:battlefield:Shivan Dragon")?.abilityResolutions
        ).toBeUndefined();
    });

    // The allowlist entry covers the shape that round-trips; a tally whose
    // source is in NO lowered zone has no card to ride on, and would otherwise
    // vanish without a word.
    it("reports an ability resolution tally whose source is in no lowered zone", () => {
        const live = buildStateFromScenario(makeState(), { cards: [] });
        live.abilityResolutionCounts = { "ghost-instance:some-ability": 1 };
        const { dropped } = specFromState(live, { mySeatId: "p1" });
        expect(
            dropped.some((d) =>
                /abilityResolutionCounts: 1 tally\(ies\) whose trigger source/.test(
                    d
                )
            )
        ).toBe(true);
    });

    // CR 514.3a — the one position where the cleanup marker is load-bearing.
    it("reports a capture taken inside the CR 514.3a extra cleanup step", () => {
        const live = buildStateFromScenario(makeState(), { cards: [] });
        live.phase = "CLEANUP";
        live.cleanupBookkeepingTurn = live.turn;
        const { dropped } = specFromState(live, { mySeatId: "p1" });
        expect(
            dropped.some((d) =>
                /^cleanupBookkeepingTurn: captured inside/.test(d)
            )
        ).toBe(true);
        // …and NOT when the marker is a previous turn's, which is every
        // ordinary mid-game capture.
        live.phase = "PRECOMBAT_MAIN";
        live.cleanupBookkeepingTurn = live.turn - 1;
        expect(
            specFromState(live, { mySeatId: "p1" }).dropped.some((d) =>
                d.startsWith("cleanupBookkeepingTurn:")
            )
        ).toBe(false);
    });
});

describe("buildStateFromScenario — per-seat turn history (issue #3450)", () => {
    // The four facts the lowering used to drop. As with #3449, each
    // behavioural test asserts on the DECISION the rebuilt position poses —
    // an enumerated attack, a creature that dies or does not — never on the
    // field itself: a value that survives the round trip but changes no move
    // is a value the verdict quiz cannot use.

    it("seeds both qualifying-action flags, turnsTaken and revolt", () => {
        const state = buildStateFromScenario(makeState(), {
            cards: [],
            qualifyingActionThisTurn: { me: true },
            qualifyingActionLastTurn: { opp: true },
            turnsTaken: { me: 4, opp: 3 },
            revolt: { opp: true },
        });

        expect(state.players[0].qualifyingActionThisTurn).toBe(true);
        expect(state.players[1].qualifyingActionThisTurn).toBeUndefined();
        expect(state.players[1].qualifyingActionLastTurn).toBe(true);
        expect(state.players[0].qualifyingActionLastTurn).toBeUndefined();
        expect(state.players[0].turnsTaken).toBe(4);
        expect(state.players[1].turnsTaken).toBe(3);
        expect(state.players[1].permanentYouControlledLeftThisTurn).toBe(true);
        expect(
            state.players[0].permanentYouControlledLeftThisTurn
        ).toBeUndefined();
    });

    // The three FLAGS are cleared before seeding, the `landsPlayed` treatment
    // (issue #3446): a scenario places a position rather than replaying the
    // turns that reached it, and `debugSetupScenario` builds onto the LIVE
    // game. Without the clear a spec that says nothing would inherit that
    // game's Arboria history and its Revolt.
    it("clears the three flags the spec does not set, and leaves turnsTaken alone", () => {
        const base = makeState();
        base.players[0].qualifyingActionThisTurn = true;
        base.players[0].qualifyingActionLastTurn = true;
        base.players[1].qualifyingActionLastTurn = true;
        base.players[0].permanentYouControlledLeftThisTurn = true;
        base.players[0].turnsTaken = 7;

        const state = buildStateFromScenario(base, { cards: [] });

        expect(state.players[0].qualifyingActionThisTurn).toBeUndefined();
        expect(state.players[0].qualifyingActionLastTurn).toBeUndefined();
        expect(state.players[1].qualifyingActionLastTurn).toBeUndefined();
        expect(
            state.players[0].permanentYouControlledLeftThisTurn
        ).toBeUndefined();
        // `turnsTaken` is a LIFETIME count, like `spellsCastThisGame`: not
        // cleared, which is why `specFromState` lowers it unconditionally.
        expect(state.players[0].turnsTaken).toBe(7);
    });

    // Landfall, an ability word (CR 207.2c) — the same per-turn family: a
    // rebuilt position must not inherit the loaded game's "a land entered
    // under your control this turn".
    it("clears the landfall flag the spec does not set", () => {
        const base = makeState();
        base.players[0].landEnteredUnderYourControlThisTurn = true;
        base.players[1].landEnteredUnderYourControlThisTurn = true;

        const state = buildStateFromScenario(base, { cards: [] });

        expect(
            state.players[0].landEnteredUnderYourControlThisTurn
        ).toBeUndefined();
        expect(
            state.players[1].landEnteredUnderYourControlThisTurn
        ).toBeUndefined();
    });

    // ACCEPTANCE CRITERION — Landfall, an ability word (CR 207.2c). "If you
    // had a land enter the battlefield under your control this turn" (Searing
    // Blaze) reads the per-turn flag through the `landEnteredThisTurn`
    // predicate. Asserted on the BRANCH a probe spell takes for each seat,
    // never on the field: the spec pair is worth carrying only if the rebuilt
    // position resolves the spell differently. The `me` land on the
    // battlefield is placed before the post-placement clear, so it proves
    // the seat-flag comes from the spec alone.
    it("seeds landfall so the landEnteredThisTurn predicate reads true for that seat only", () => {
        const probeId = "test-scenario-landfall-probe-11248";
        const probe = {
            id: probeId,
            name: "Scenario Landfall Probe",
            types: ["Sorcery"] as CardType[],
            subtypes: [],
            manaCost: {},
            staticAbilities: [],
            effects: [
                {
                    op: "if",
                    predicate: { landEnteredThisTurn: "controller" },
                    then: [{ op: "gainLife", player: "controller", amount: 3 }],
                    else: [{ op: "gainLife", player: "controller", amount: 1 }],
                },
            ],
        } as unknown as CardDefinition;
        const gains = (spec: ScenarioSpec): [number, number] =>
            withTemporaryDefinition(probe, () => {
                const state = buildStateFromScenario(makeState(), spec);
                return state.players.map((player) => {
                    const before = player.life;
                    pushSpell(state, probeId, player.id);
                    resolveTopOfStack(state);
                    return player.life - before;
                }) as [number, number];
            });
        const board: ScenarioSpec = {
            cards: [{ name: forest().name, owner: "me", zone: "battlefield" }],
        };

        expect(gains({ ...board, landfall: { me: true } })).toEqual([3, 1]);
        expect(gains({ ...board, landfall: { opp: true } })).toEqual([1, 3]);
        expect(gains(board)).toEqual([1, 1]);
    });

    it("lowers the landfall flag through specFromState and rebuilds it", () => {
        const live = buildStateFromScenario(makeState(), { cards: [] });
        live.players[1].landEnteredUnderYourControlThisTurn = true;

        const { spec, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });

        expect(spec.landfall).toEqual({ opp: true });
        expect(dropped.join(" ")).not.toContain(
            "landEnteredUnderYourControlThisTurn"
        );
        const rebuilt = buildStateFromScenario(makeState(), spec);
        expect(rebuilt.players[1].landEnteredUnderYourControlThisTurn).toBe(
            true
        );
        expect(
            rebuilt.players[0].landEnteredUnderYourControlThisTurn
        ).toBeUndefined();

        // A board with no land entered lowers no pair: false is what the
        // builder's clear already leaves.
        const quiet = specFromState(
            buildStateFromScenario(makeState(), { cards: [] }),
            { mySeatId: live.players[0].id }
        ).spec;
        expect(quiet.landfall).toBeUndefined();
    });

    // ACCEPTANCE CRITERION — Arboria (CR 508.1c): "Creatures can't attack a
    // player unless that player cast a spell or put a nontoken permanent onto
    // the battlefield during their last turn." Asserted through
    // `validateAttackerEligibility`, the authority the Bot's own
    // `enumerateAttackerMoves` filters its candidates on — reached directly
    // rather than through that wrapper because `gre/moves` is a bot-only
    // module and this file is an APPLICATION test
    // (`bot-suite-boundary.test.ts`). The whole failure this field closes is
    // a rebuild offering attacks the Bot never had.
    it("makes no attacker eligible against a defender who took no qualifying action last turn (CR 508.1c)", () => {
        const board: ScenarioSpec = {
            cards: [
                { name: arboria().name, owner: "me", zone: "battlefield" },
                { name: grizzlyBears().name, owner: "me", zone: "battlefield" },
            ],
        };
        const bearEligible = (spec: ScenarioSpec): boolean => {
            const state = buildStateFromScenario(makeState(), spec);
            const bear = state.players[0].battlefield.find(
                (c) => (c.card as { id: string }).id === grizzlyBears().id
            );
            expect(bear).toBeDefined();
            return validateAttackerEligibility(
                bear as NonNullable<typeof bear>,
                state.players[1].battlefield,
                state
            ).eligible;
        };

        expect(bearEligible(board)).toBe(false);
        // …and the same board with the DEFENDER's flag set admits the attack.
        expect(
            bearEligible({
                ...board,
                qualifyingActionLastTurn: { opp: true },
            })
        ).toBe(true);
        // The flag is read off the DEFENDER, never the attacker: "me" having
        // acted last turn does not open the attack on "opp".
        expect(
            bearEligible({ ...board, qualifyingActionLastTurn: { me: true } })
        ).toBe(false);
    });

    // ACCEPTANCE CRITERION — Revolt, an ability word (CR 207.2c). Fatal Push
    // destroys a mana-value-4 creature only with a permanent having left its
    // controller's battlefield this turn. Asserted on the OUTCOME rather than
    // on target legality: the card's `targetRequirement` is a plain
    // `Creature`, so the flag moves the destroy threshold (2 -> 4) at
    // RESOLUTION, never what the spell may be pointed at.
    it("lets Fatal Push kill a mana-value-4 creature only with revolt seeded", () => {
        const board: ScenarioSpec = {
            cards: [
                { name: fatalPush().name, owner: "me", zone: "hand" },
                { name: hillGiant().name, owner: "opp", zone: "battlefield" },
            ],
        };

        const kill = (spec: ScenarioSpec): boolean => {
            const state = buildStateFromScenario(makeState(), spec);
            const giant = state.players[1].battlefield[0];
            pushSpell(state, fatalPush().id, state.players[0].id, [
                { type: "permanent", id: giant.id },
            ]);
            while (state.stack.length > 0) resolveTopOfStack(state);
            return !state.players[1].battlefield.some((c) => c.id === giant.id);
        };

        expect(kill({ ...board, revolt: { me: true } })).toBe(true);
        expect(kill(board)).toBe(false);
        // The flag is the CONTROLLER's own: the opponent's revolt does not
        // raise Fatal Push's threshold.
        expect(kill({ ...board, revolt: { opp: true } })).toBe(false);
    });

    // The fourth field earns its own DECISION too, so the block's claim holds
    // for all four: Starting Town "enters tapped unless it's your first,
    // second, or third turn of the game" (CR 614.1c), a predicate reading
    // `turnsTaken` and nothing else (`cards/sets/fin/colorless.cards.ts`). Asserted
    // through `shouldEnterTapped`, the shared ETB oracle every placement site
    // calls.
    it("decides Starting Town's entry tapped or untapped off the seeded turnsTaken (CR 614.1c)", () => {
        const entersTapped = (turnsTaken: number): boolean => {
            const state = buildStateFromScenario(makeState(), {
                cards: [],
                turnsTaken: { me: turnsTaken },
            });
            const town = makeInstance(startingTown().id, {
                controllerId: state.players[0].id,
                ownerId: state.players[0].id,
                zone: "battlefield",
            });
            return shouldEnterTapped(state, town);
        };

        expect(entersTapped(3)).toBe(false);
        expect(entersTapped(4)).toBe(true);
    });

    it("round-trips all four through specFromState with nothing dropped", () => {
        const live = buildStateFromScenario(makeState(), { cards: [] });
        live.players[0].qualifyingActionThisTurn = true;
        live.players[0].qualifyingActionLastTurn = true;
        live.players[1].qualifyingActionLastTurn = true;
        live.players[1].permanentYouControlledLeftThisTurn = true;
        live.players[0].turnsTaken = 4;
        live.players[1].turnsTaken = 3;

        const { spec, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });

        expect(spec.qualifyingActionThisTurn).toEqual({ me: true });
        expect(spec.qualifyingActionLastTurn).toEqual({ me: true, opp: true });
        expect(spec.revolt).toEqual({ opp: true });
        expect(spec.turnsTaken).toEqual({ me: 4, opp: 3 });
        for (const field of [
            "qualifyingActionThisTurn",
            "qualifyingActionLastTurn",
            "permanentYouControlledLeftThisTurn",
            "turnsTaken",
        ]) {
            expect(dropped.join(" ")).not.toContain(field);
        }

        // …and the rebuild reaches the same four values, which is what makes
        // the round trip a round trip rather than a lowering.
        const rebuilt = buildStateFromScenario(makeState(), spec);
        expect(rebuilt.players[0].qualifyingActionThisTurn).toBe(true);
        expect(rebuilt.players[0].qualifyingActionLastTurn).toBe(true);
        expect(rebuilt.players[1].qualifyingActionLastTurn).toBe(true);
        expect(rebuilt.players[1].permanentYouControlledLeftThisTurn).toBe(
            true
        );
        expect(rebuilt.players[0].turnsTaken).toBe(4);
        expect(rebuilt.players[1].turnsTaken).toBe(3);

        // A board carrying none of the three flags lowers none of them — the
        // spec stays minimal, because false is what the builder's clear
        // already leaves.
        const quiet = specFromState(
            buildStateFromScenario(makeState(), { cards: [] }),
            { mySeatId: live.players[0].id }
        ).spec;
        expect(quiet.qualifyingActionThisTurn).toBeUndefined();
        expect(quiet.qualifyingActionLastTurn).toBeUndefined();
        expect(quiet.revolt).toBeUndefined();
        // `turnsTaken` IS always explicit: the builder does not clear it, so
        // an absence would inherit the loaded game's count.
        expect(quiet.turnsTaken).toEqual({ me: 0, opp: 0 });
    });
});

// ---- CR 106.4 / 603.3 / 502.1 (issue #3451) --------------------------------
//
// A family of per-card TAP STATE survived no round trip, and it fires on almost
// every mid-turn capture: any land that has paid for a spell was named in
// `dropped[]`. It splits cleanly in two, and the split is the whole design.
//
// LOWERED — the two tap-IRREVERSIBILITY markers (`manaCommitted`,
// `tapTriggerCommitted`) and the CR 502.1 untap-step snapshot
// (`startedTurnUntapped`). Each is a fact the rebuild cannot re-derive: the
// first two say the standalone untap-to-refund toggle must refuse this source,
// the third is read by "if ~ started the turn untapped" upkeep triggers
// (Rasputin Dreamweaver) and is independent of `tapped` in both directions.
//
// ALLOWLISTED — the tap's UNDO BOOKKEEPING (`chosenMana`, `tapBonusMana`,
// `manaPaidThisTap`, `lifePaidThisTap`, `exertedThisTap`, `manaCounterRemoval`).
// Those six exist so a reversal can give back exactly what a tap took, and what
// it gives back lands in the MANA POOL — the one thing `specFromState` cannot
// lower at all. Every rebuild opens with an empty pool, so there is nothing to
// take back; lowering them would let a rebuilt untap MINT life, counters and
// cost mana this position never paid.
describe("buildStateFromScenario — per-card tap state (issue #3451)", () => {
    const RASPUTIN = rasputinDreamweaver().name;

    function find(state: GameState, seat: 0 | 1, defId: string) {
        return state.players[seat].battlefield.find(
            (c) => (c.card as { id?: string }).id === defId
        );
    }

    it("stamps the trio on a battlefield permanent and on a token (CR 106.4/603.3/502.1)", () => {
        const state = buildStateFromScenario(makeState(), {
            cards: [
                {
                    name: forest().name,
                    owner: "me",
                    tapped: true,
                    manaCommitted: true,
                },
                {
                    name: getCardByName("City of Brass").name,
                    owner: "me",
                    tapped: true,
                    tapTriggerCommitted: true,
                },
                { name: RASPUTIN, owner: "me", startedTurnUntapped: true },
                // The token path is a separate placement seam
                // (`createTokenPermanents`, never `makeInstance`), and a token
                // is as tappable a mana source as a card — a Treasure spent on
                // a spell is `manaCommitted` exactly like the Forest above.
                {
                    name: "Wasp",
                    owner: "me",
                    token: true,
                    tapped: true,
                    manaCommitted: true,
                    startedTurnUntapped: true,
                },
                // The seat that declared nothing keeps the engine defaults:
                // every one of these is per-INSTANCE, never a board-wide stamp.
                { name: forest().name, owner: "opp", tapped: true },
            ],
        });

        expect(find(state, 0, forest().id)?.manaCommitted).toBe(true);
        expect(
            find(state, 0, getCardByName("City of Brass").id)
                ?.tapTriggerCommitted
        ).toBe(true);
        expect(
            find(state, 0, rasputinDreamweaver().id)?.startedTurnUntapped
        ).toBe(true);
        const token = state.players[0].battlefield.find((c) => c.isToken);
        expect(token?.manaCommitted).toBe(true);
        expect(token?.startedTurnUntapped).toBe(true);
        expect(token?.isTapped).toBe(true);

        const oppForest = find(state, 1, forest().id);
        expect(oppForest?.isTapped).toBe(true);
        expect(oppForest?.manaCommitted).toBeUndefined();
        expect(oppForest?.tapTriggerCommitted).toBeUndefined();
        expect(oppForest?.startedTurnUntapped).toBeUndefined();
    });

    it("round-trips all three and drops nothing", () => {
        const base = makeState();
        const live = buildStateFromScenario(base, {
            cards: [
                {
                    name: forest().name,
                    owner: "me",
                    tapped: true,
                    manaCommitted: true,
                },
                {
                    name: getCardByName("City of Brass").name,
                    owner: "opp",
                    tapped: true,
                    tapTriggerCommitted: true,
                },
                // Untapped AND started the turn untapped: the ordinary shape,
                // and the one that proves the flag is not just an echo of
                // `tapped` — see the discriminating case below it.
                { name: RASPUTIN, owner: "me", startedTurnUntapped: true },
                // Tapped NOW but it started the turn untapped (something tapped
                // it since): a shape no derivation from `tapped` can produce.
                {
                    name: grizzlyBears().name,
                    owner: "me",
                    tapped: true,
                    startedTurnUntapped: true,
                },
            ],
        });

        const { spec: lowered, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });
        expect(dropped).toEqual([]);

        const myForest = lowered.cards.find((c) => c.name === forest().name);
        expect(myForest?.manaCommitted).toBe(true);
        expect(myForest?.tapTriggerCommitted).toBeUndefined();
        expect(
            lowered.cards.find(
                (c) => c.name === getCardByName("City of Brass").name
            )?.tapTriggerCommitted
        ).toBe(true);
        expect(
            lowered.cards.find((c) => c.name === RASPUTIN)?.startedTurnUntapped
        ).toBe(true);
        const bears = lowered.cards.find((c) => c.name === grizzlyBears().name);
        expect(bears?.tapped).toBe(true);
        expect(bears?.startedTurnUntapped).toBe(true);

        const rebuilt = buildStateFromScenario(base, lowered);
        expect(find(rebuilt, 0, forest().id)?.manaCommitted).toBe(true);
        expect(
            find(rebuilt, 1, getCardByName("City of Brass").id)
                ?.tapTriggerCommitted
        ).toBe(true);
        expect(
            find(rebuilt, 0, rasputinDreamweaver().id)?.startedTurnUntapped
        ).toBe(true);
        const rebuiltBears = find(rebuilt, 0, grizzlyBears().id);
        expect(rebuiltBears?.isTapped).toBe(true);
        expect(rebuiltBears?.startedTurnUntapped).toBe(true);
    });

    it("lowers the MANA POOL, never the six undo records that exist to refill it", () => {
        const base = makeState();
        const live = buildStateFromScenario(base, {
            cards: [{ name: forest().name, owner: "me", tapped: true }],
        });
        const tapped = live.players[0].battlefield[0];
        // The complete undo-bookkeeping family, as a live tap-for-mana leaves
        // it: the produced mana, a Wild-Growth-style bonus, the cost mana this
        // activation itself paid, the painland life, the Arena-of-Glory exert
        // and a Mana Battery's removed charge counters.
        tapped.chosenMana = { G: 1 };
        tapped.tapBonusMana = { G: 1 };
        tapped.manaPaidThisTap = { U: 1 };
        tapped.lifePaidThisTap = 1;
        tapped.exertedThisTap = true;
        tapped.manaCounterRemoval = { type: "charge", count: 2 };
        // …and the pool those records would refund INTO.
        live.players[0].manaPool.G = 2;

        const { spec: lowered, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });

        // Nothing is lost on this board at all since issue #3460 lowered the
        // pool — and the argument for allowlisting the six did not rest on the
        // pool being unlowerable, it rests on the rebuild having no TAP to
        // reverse. The pool arrives as captured; no undo ledger arrives with it.
        expect(dropped).toEqual([]);
        expect(lowered.manaPool).toEqual({ me: { G: 2 } });

        // And the rebuild carries none of the six, so its untap-toggle is a
        // plain untap: no life, no counters and no cost mana minted out of
        // nothing — and the pool it would have minted INTO is the captured one,
        // neither topped up nor emptied.
        const rebuilt = buildStateFromScenario(base, lowered);
        const rebuiltForest = find(rebuilt, 0, forest().id);
        expect(rebuiltForest?.isTapped).toBe(true);
        expect(rebuiltForest?.chosenMana).toBeUndefined();
        expect(rebuiltForest?.tapBonusMana).toBeUndefined();
        expect(rebuiltForest?.manaPaidThisTap).toBeUndefined();
        expect(rebuiltForest?.lifePaidThisTap).toBeUndefined();
        expect(rebuiltForest?.exertedThisTap).toBeUndefined();
        expect(rebuiltForest?.manaCounterRemoval).toBeUndefined();
        expect(rebuilt.players[0].manaPool.G).toBe(2);
    });

    // CR 502.1 / 603.4 — the behavioural half for `startedTurnUntapped`: the
    // rebuilt Rasputin's upkeep trigger has to make the same intervening-if
    // decision the captured one did. Driven through `collectTriggers`, which is
    // where the intervening-if is evaluated (CR 603.4), never a hand-built
    // stack item.
    it("a rebuilt Rasputin's upkeep trigger reads the staged snapshot (CR 502.1)", () => {
        const base = makeState();
        const upkeep = {
            type: "PHASE_BEGIN",
            phase: "UPKEEP",
            activePlayerId: base.players[0].id,
        } as unknown as GameEvent;
        const fires = (startedTurnUntapped: boolean): boolean => {
            const live = buildStateFromScenario(base, {
                cards: [{ name: RASPUTIN, owner: "me", startedTurnUntapped }],
                phase: "UPKEEP",
            });
            const { spec: lowered, dropped } = specFromState(live, {
                mySeatId: live.players[0].id,
            });
            expect(dropped).toEqual([]);
            const rebuilt = buildStateFromScenario(base, lowered);
            return collectTriggers(rebuilt, [upkeep]).some(
                (t) => t.triggeredAbilityId === "rasputin-upkeep-regrow"
            );
        };

        expect(fires(true)).toBe(true);
        // The discriminating half: a capture taken after something tapped and
        // untapped Rasputin during the turn rebuilds with the trigger SILENT,
        // exactly as the live position had it.
        expect(fires(false)).toBe(false);
    });
});

// CR 106.4 / 106.6 (issue #3460, PRD #3397) — FLOATING MANA. The pool decides
// what is castable this instant, so before this widening a mid-turn position
// captured after tapping out rebuilt several mana poorer: every move the
// floating mana could pay for dropped out of the rebuilt candidate list, which
// is the mismatch the verdict quiz refuses on, and in the case where the two
// lists happened to match anyway, the verdict was filed on a different board.
//
// The BEHAVIOURAL half — what the rebuilt position actually lets the seat cast
// — lives in `scenarioBuilderMana.bot.test.ts`: it reads the candidate list
// through `candidateMoves`, a bot-only module (`bot-suite-boundary.test.ts`).
describe("scenario spec — floating mana (issue #3460)", () => {
    const BOARD: ScenarioSpec = {
        cards: [{ name: grizzlyBears().name, owner: "me", zone: "hand" }],
    };

    it("lowers a floating pool on either seat, reporting neither as dropped (CR 106.4)", () => {
        const live = buildStateFromScenario(makeState(), BOARD);
        live.players[0].manaPool = { G: 1, W: 2 };
        // A zero entry is what an emptied pool leaves (CR 106.4), so it is not
        // a fact to carry: it must not reach the spec.
        live.players[1].manaPool = { U: 1, B: 0 };

        const { spec, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });

        expect(spec.manaPool).toEqual({ me: { G: 1, W: 2 }, opp: { U: 1 } });
        expect(dropped.filter((d) => /mana pool/i.test(d))).toEqual([]);

        const rebuilt = buildStateFromScenario(makeState(), spec);
        expect(rebuilt.players[0].manaPool).toEqual({ G: 1, W: 2 });
        expect(rebuilt.players[1].manaPool).toEqual({ U: 1 });
    });

    it("lowers restricted mana with its restriction and its riders (CR 106.6)", () => {
        const live = buildStateFromScenario(makeState(), BOARD);
        const units: NonNullable<PlayerState["restrictedMana"]> = [
            { color: "G", amount: 2, restriction: "creature-spell" },
            { color: "R", amount: 1, cantBeCounteredRider: true },
        ];
        live.players[0].restrictedMana = units;

        const { spec, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });

        expect(spec.restrictedMana).toEqual({ me: units });
        expect(dropped.filter((d) => /restricted/i.test(d))).toEqual([]);

        const rebuilt = buildStateFromScenario(makeState(), spec);
        expect(rebuilt.players[0].restrictedMana).toEqual(units);
        expect(rebuilt.players[1].restrictedMana).toBeUndefined();
    });

    it("reports an INSTANCE-keyed unit rather than lowering it (Ice Cauldron, CR 106.6)", () => {
        const live = buildStateFromScenario(makeState(), BOARD);
        live.players[0].restrictedMana = [
            // The permission names an instance id, and every rebuild allocates
            // fresh ones — there is no object on the rebuilt board for it to
            // point at, so the unit is reported instead.
            { color: "U", amount: 1, castableCardId: "instance-that-moves" },
            { color: "G", amount: 1, restriction: "creature-spell" },
        ];

        const { spec, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });

        expect(spec.restrictedMana?.me).toEqual([
            { color: "G", amount: 1, restriction: "creature-spell" },
        ]);
        expect(dropped.some((d) => d.includes("names a card INSTANCE"))).toBe(
            true
        );
    });

    it("keeps the spend restriction in the rebuild (CR 106.6)", () => {
        // The claim is BEHAVIOURAL and read off the legality gate, not off the
        // pool: restricted mana that rebuilt as fungible would make a spell
        // castable that the judged seat could not cast. Two mana spendable only
        // on a creature spell — the Bears are payable, Giant Growth (an Instant
        // needing only {G}) is not.
        const state = buildStateFromScenario(makeState(), {
            cards: [
                { name: grizzlyBears().name, owner: "me", zone: "hand" },
                { name: giantGrowth().name, owner: "me", zone: "hand" },
                {
                    name: grizzlyBears().name,
                    owner: "opp",
                    zone: "battlefield",
                },
            ],
            landCount: 0,
            restrictedMana: {
                me: [{ color: "G", amount: 2, restriction: "creature-spell" }],
            },
        });
        const me = state.players[0];
        const bears = me.hand.find((c) => c.card.id === grizzlyBears().id)!;
        const growth = me.hand.find((c) => c.card.id === giantGrowth().id)!;

        expect(getLegalActions(state, me, bears)).toContain("cast");
        expect(getLegalActions(state, me, growth)).not.toContain("cast");

        // The discriminating half: with the SAME two mana unrestricted, the
        // instant becomes payable — so the assertion above is about the
        // restriction, not about the board being short of mana.
        const fungible = buildStateFromScenario(makeState(), {
            cards: [
                { name: grizzlyBears().name, owner: "me", zone: "hand" },
                { name: giantGrowth().name, owner: "me", zone: "hand" },
                {
                    name: grizzlyBears().name,
                    owner: "opp",
                    zone: "battlefield",
                },
            ],
            landCount: 0,
            manaPool: { me: { G: 2 } },
        });
        const loose = fungible.players[0];
        expect(
            getLegalActions(
                fungible,
                loose,
                loose.hand.find((c) => c.card.id === giantGrowth().id)!
            )
        ).toContain("cast");
    });

    it("lowers or reports EVERY field of a restricted-mana unit (CR 106.6)", () => {
        // The `satisfies Record<keyof RestrictedMana, …>` on
        // `RESTRICTED_MANA_KEY_DISPOSITION` reds `tsc` when the engine gains a
        // unit field with no classification. This is the other half: a field
        // classified `lowered` that the mapper does not actually copy would
        // otherwise be lost in silence, because `restrictedMana` is a blanket
        // allowlist entry and the residue detector no longer names it.
        const live = buildStateFromScenario(makeState(), BOARD);
        live.players[0].restrictedMana = [
            {
                color: "G",
                amount: 2,
                restriction: "chosen-type-creature-spell",
                // Issue #9388 — the chosen creature type a
                // `chosen-type-creature-spell` unit is keyed on.
                chosenCreatureType: "Elf",
                cantBeCounteredRider: true,
                hasteRider: true,
                // CR 702.189a (issue #3235) — the LIFETIME field. The fixture
                // must carry every `lowered`-classified key or this guard
                // cannot tell "the mapper drops it" from "the fixture never
                // had it": a unit built without the field lowers without it
                // whether or not the mapper knows the field exists.
                persistsUntil: "end-of-combat",
            },
        ];
        live.players[1].restrictedMana = [
            { color: "U", amount: 1, castableCardId: "instance-that-moves" },
        ];

        const { spec, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });
        const loweredKeys = Object.keys(spec.restrictedMana?.me?.[0] ?? {});

        for (const [key, disposition] of Object.entries(
            RESTRICTED_MANA_KEY_DISPOSITION
        )) {
            if (disposition === "lowered") {
                expect(loweredKeys).toContain(key);
            } else {
                expect(loweredKeys).not.toContain(key);
                expect(
                    dropped.some((d) => d.includes("names a card INSTANCE"))
                ).toBe(true);
            }
        }
    });

    it("reports an instance-keyed unit even at amount 0 (CR 106.6)", () => {
        // The thing lost is the PERMISSION, not the mana, so the amount filter
        // must not swallow the report.
        const live = buildStateFromScenario(makeState(), BOARD);
        live.players[0].restrictedMana = [
            { color: "U", amount: 0, castableCardId: "instance-that-moves" },
        ];

        const { spec, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });

        expect(spec.restrictedMana).toBeUndefined();
        expect(dropped.some((d) => d.includes("names a card INSTANCE"))).toBe(
            true
        );
    });

    it("refuses a mana type the engine cannot spend (CR 105.1)", () => {
        // Fail closed and LOUD: the tolerant load path drops such a key for a
        // stored row, and a hand-written spec never passes through it, so the
        // builder is the only place a "Green" can be caught before it becomes
        // five mana nothing can spend.
        expect(() =>
            buildStateFromScenario(makeState(), {
                ...BOARD,
                manaPool: { me: { Green: 5 } },
            })
        ).toThrow(/not a mana type the engine can spend/);
        expect(() =>
            buildStateFromScenario(makeState(), {
                ...BOARD,
                restrictedMana: { opp: [{ color: "g", amount: 1 }] },
            })
        ).toThrow(/not a mana type the engine can spend/);
    });

    it("clears the pool the LOADED game was holding when the spec names none (CR 106.4)", () => {
        // `debugSetupScenario` rebuilds onto the live game, so without the
        // clear a captured position with an empty pool could not be placed at
        // all — it would inherit whatever that game happened to hold.
        const base = makeState();
        base.players[0].manaPool = { G: 3 };
        base.players[1].restrictedMana = [{ color: "R", amount: 1 }];

        const rebuilt = buildStateFromScenario(base, BOARD);

        expect(rebuilt.players[0].manaPool).toEqual({});
        expect(rebuilt.players[1].restrictedMana).toBeUndefined();
    });

    it("places neither a non-positive pool entry nor an empty unit (CR 106.4)", () => {
        // The engine's payment path clamps at zero (`payManaCostForSpell`
        // spends `min(pool, required)`), so a non-positive amount is a state it
        // never produced and the builder never places.
        const rebuilt = buildStateFromScenario(makeState(), {
            ...BOARD,
            manaPool: { me: { G: 0, W: -1, U: 2 } },
            restrictedMana: { me: [{ color: "R", amount: 0 }] },
        });

        expect(rebuilt.players[0].manaPool).toEqual({ U: 2 });
        expect(rebuilt.players[0].restrictedMana).toBeUndefined();
    });
});

describe("scenario spec — a hand of cards the Bot could not see (issue #3452)", () => {
    // CR 400.2 — the hand is a HIDDEN zone, so a position captured from one
    // seat's view can count the other's hand and never name it. Before this
    // field the lowering dropped those cards, and every in-play verdict was
    // judged on a board where that seat held an EMPTY hand.

    const hiddenCards = (state: GameState, seat: 0 | 1) =>
        state.players[seat].hand.filter(
            (card) => (card.card as { id?: string }).id === PLACEHOLDER_CARD_ID
        );

    it("seeds each seat's count, symmetrically", () => {
        // The lowering only ever produces a hidden hand on the seat the Bot
        // could not see, but the spec shape does not encode that asymmetry —
        // a hand-written blade entry may seed either side, and the builder
        // treats both identically.
        const state = buildStateFromScenario(makeState(), {
            cards: [],
            hiddenHand: { me: 2, opp: 5 },
        });

        expect(state.players[0].hand).toHaveLength(2);
        expect(state.players[1].hand).toHaveLength(5);
        expect(hiddenCards(state, 0)).toHaveLength(2);
        expect(hiddenCards(state, 1)).toHaveLength(5);
        for (const card of [...state.players[0].hand]) {
            expect(card.ownerId).toBe(state.players[0].id);
            expect(card.controllerId).toBe(state.players[0].id);
            expect(card.zone).toBe("hand");
            expect(card.types).toEqual([]);
        }
        // Distinct instances: ids key the search's choice candidates and its
        // dominance memo, so two placeholders sharing one id would collapse
        // into one card everywhere downstream.
        const ids = new Set(
            [...state.players[0].hand, ...state.players[1].hand].map(
                (c) => c.id
            )
        );
        expect(ids.size).toBe(7);
    });

    it("ADDS them to the cards the spec names in the same hand, keeping markLastDrawn on a named one", () => {
        // The `libraryCount` ordering (seed first, place second): seeding after
        // placement would either delete what the spec placed by name or push a
        // placeholder to the end of "me"'s hand, where `markLastDrawn`
        // (CR 121.1) reads the last entry.
        const state = buildStateFromScenario(makeState(), {
            cards: [
                { name: grizzlyBears().name, owner: "me", zone: "hand" },
                { name: giantGrowth().name, owner: "me", zone: "hand" },
            ],
            hiddenHand: { me: 3 },
            markLastDrawn: true,
        });

        expect(state.players[0].hand).toHaveLength(5);
        expect(hiddenCards(state, 0)).toHaveLength(3);
        const lastDrawn = state.players[0].hand.find(
            (c) => c.id === state.players[0].lastDrawnCardId
        );
        expect(lastDrawn).toBeDefined();
        expect((lastDrawn!.card as { id: string }).id).not.toBe(
            PLACEHOLDER_CARD_ID
        );
    });

    it("offers no legal action on a seeded placeholder, for either seat", () => {
        // The safety invariant, verified rather than assumed: `getLegalActions`
        // checks the sentinel id explicitly (`gre/rules.ts`), so a placeholder
        // is never castable. It cannot be TARGETED either, structurally:
        // `TargetRequirement.zone` is `"battlefield" | "graveyard"`, so no
        // requirement in the catalogue can name a card in a hand at all.
        const state = buildStateFromScenario(makeState(), {
            cards: [],
            hiddenHand: { me: 1, opp: 1 },
            landCount: 4,
        });

        // Asked of the card's OWN controller, which is the seat that would
        // otherwise be offered the cast: a built scenario does yield "cast"
        // for a real hand card with the lands to pay for it, so an empty list
        // here is the sentinel guard and not an accident of the fixture.
        for (const seat of [0, 1] as const) {
            for (const card of state.players[seat].hand) {
                expect(
                    getLegalActions(state, state.players[seat], card)
                ).toEqual([]);
            }
        }
    });

    it("round-trips: N hidden cards lower to N and rebuild as N", () => {
        const first = buildStateFromScenario(makeState(), {
            cards: [{ name: grizzlyBears().name, owner: "opp", zone: "hand" }],
            hiddenHand: { me: 4, opp: 2 },
        });
        const { spec, dropped } = specFromState(first, {
            mySeatId: first.players[0].id,
        });

        expect(spec.hiddenHand).toEqual({ me: 4, opp: 2 });
        // Counted, never dropped — the note this field replaced.
        expect(dropped.some((note) => /hand/i.test(note))).toBe(false);
        // The NAMED card still lowers by name alongside the count.
        expect(
            spec.cards.filter((c) => c.zone === "hand" && c.owner === "opp")
        ).toHaveLength(1);

        const second = buildStateFromScenario(makeState(), spec);
        expect(hiddenCards(second, 0)).toHaveLength(4);
        expect(hiddenCards(second, 1)).toHaveLength(2);
        expect(second.players[1].hand).toHaveLength(3);
    });

    it("refuses to load into a LIVE game, and only there", () => {
        // A placeholder is safe in a position rebuilt to be EVALUATED and
        // unsafe in one a client renders and the turn structure plays out:
        // the hand card reads a `CardDefinition` at render time, CR 514.1's
        // cleanup discard counts the slot, and a hand pick or reveal reads
        // characteristics it has none of. The two loaders that PERSIST refuse
        // it; the builder itself does not, because the quiz rebuilds one on
        // every judged decision.
        const spec: ScenarioSpec = { cards: [], hiddenHand: { opp: 4 } };
        expect(() => assertLoadableIntoLiveGame(spec)).toThrow(/hiddenHand/);
        expect(() => buildStateFromScenario(makeState(), spec)).not.toThrow();

        // Not a blanket refusal of the FIELD — a spec that seeds nothing
        // loads, so a captured position whose hands were fully visible is
        // unaffected whatever the field's shape.
        expect(() =>
            assertLoadableIntoLiveGame({ cards: [], hiddenHand: {} })
        ).not.toThrow();
        expect(() =>
            assertLoadableIntoLiveGame({ cards: [], hiddenHand: { me: 0 } })
        ).not.toThrow();
        expect(() => assertLoadableIntoLiveGame({ cards: [] })).not.toThrow();
    });

    it("marks the last NAMED hand card as drawn, never a hidden one (CR 121.1)", () => {
        // The editor-authorable combination no round trip produces:
        // `markLastDrawn` with a hand that is ONLY hidden cards. Marking one
        // would stamp an identity-less card as "the last card you drew this
        // turn", and the lowering would then drop the mark with no note.
        const onlyHidden = buildStateFromScenario(makeState(), {
            cards: [],
            hiddenHand: { me: 3 },
            markLastDrawn: true,
        });
        expect(onlyHidden.players[0].lastDrawnCardId).toBeUndefined();
        expect(onlyHidden.players[0].drawnThisTurn ?? []).toEqual([]);

        const mixed = buildStateFromScenario(makeState(), {
            cards: [{ name: grizzlyBears().name, owner: "me", zone: "hand" }],
            hiddenHand: { me: 3 },
            markLastDrawn: true,
        });
        const marked = mixed.players[0].hand.find(
            (c) => c.id === mixed.players[0].lastDrawnCardId
        );
        expect((marked!.card as { id: string }).id).toBe(grizzlyBears().id);
    });

    it("omits the field when no hand holds an unknown card", () => {
        // The `landsPlayed` convention rather than `life`'s: the builder clears
        // both hands before seeding, so an absence round-trips to the same
        // position and a spec captured from a perfect-information state (every
        // headless self-play one) stays exactly what it was.
        const state = buildStateFromScenario(makeState(), {
            cards: [{ name: grizzlyBears().name, owner: "me", zone: "hand" }],
        });
        const { spec } = specFromState(state, {
            mySeatId: state.players[0].id,
        });

        expect(spec.hiddenHand).toBeUndefined();
    });
});

describe("scenario spec — an animated permanent (issue #3459)", () => {
    const FACTORY_ANIMATION: AnimateSpec = {
        power: 2,
        toughness: 2,
        subtype: "Assembly-Worker",
        additionalTypes: ["Artifact"],
        duration: { phase: "end-of-turn" },
    };

    /** A LIVE position with one animated permanent, animated the way the
     *  engine animates: through the primitive itself
     *  (`animatePermanentAsCreature`, the exact call the `animate` Op's
     *  resolution makes), never by writing the record by hand. So the lowering
     *  below reads a board the spec did not build. */
    function animatedBoard(
        def: { id: string; name: string },
        animation: AnimateSpec,
        extra?: Partial<ScenarioSpec>
    ): { state: GameState; card: CardInstanceState } {
        const state = buildStateFromScenario(makeState(), {
            cards: [{ name: def.name, owner: "me", zone: "battlefield" }],
            turn: 5,
            ...extra,
        });
        const card = state.players[0].battlefield.find(
            (c) => (c.card as { id?: string }).id === def.id
        );
        expect(card).toBeDefined();
        const target = card as CardInstanceState;
        animatePermanentAsCreature(
            state,
            target,
            animation,
            target.controllerId
        );
        return { state, card: target };
    }

    function findByDefId(
        state: GameState,
        seat: 0 | 1,
        defId: string
    ): CardInstanceState | undefined {
        return state.players[seat].battlefield.find(
            (c) => (c.card as { id?: string }).id === defId
        );
    }

    function roundTrip(live: GameState): {
        spec: ScenarioSpec;
        dropped: string[];
        rebuilt: GameState;
    } {
        const { spec, dropped } = specFromState(live, {
            mySeatId: live.players[0].id,
        });
        return {
            spec,
            dropped,
            rebuilt: buildStateFromScenario(makeState(), spec),
        };
    }

    // ACCEPTANCE CRITERION — an animated manland is a creature on the rebuilt
    // board AND the rebuilt position offers the attack with it. Before this
    // field the rebuild restored the printed type line, so the candidate list
    // had no attack and every verdict about the decision was refused.
    it("round-trips an animated Mishra's Factory as an attacking creature (CR 208.2/611.1)", () => {
        const { state: live, card } = animatedBoard(
            mishrasFactory(),
            FACTORY_ANIMATION,
            { phase: "DECLARE_ATTACKERS" }
        );
        expect(card.types).toContain("Creature");

        const { spec, rebuilt } = roundTrip(live);
        expect(spec.cards[0].animated).toEqual(FACTORY_ANIMATION);

        const factory = findByDefId(rebuilt, 0, mishrasFactory().id);
        expect(factory).toBeDefined();
        const rebuiltFactory = factory as CardInstanceState;
        expect(rebuiltFactory.types).toContain("Creature");
        expect(rebuiltFactory.types).toContain("Artifact");
        expect(rebuiltFactory.types).toContain("Land");
        expect(rebuiltFactory.subtypes).toContain("Assembly-Worker");
        expect(rebuiltFactory.power).toBe(2);
        expect(rebuiltFactory.toughness).toBe(2);
        // The same authority the Bot's own attacker enumeration filters on
        // (`enumerateAttackerMoves` → `validateAttackerEligibility`), reached
        // directly because `gre/moves` is a bot-only module.
        expect(
            validateAttackerEligibility(
                rebuiltFactory,
                rebuilt.players[1].battlefield,
                rebuilt
            ).eligible
        ).toBe(true);
    });

    // ACCEPTANCE CRITERION — the rebuilt animation EXPIRES. Asserted by walking
    // the rebuilt game through the engine's own phase progression
    // (`advancePhase` → CLEANUP → `tickAllDurations`), never by reading the spec
    // field back and never by calling `revertAnimation` by hand: a lowered
    // animation that rebuilt as a literal override would pass both of those and
    // still teach the fit that a manland is permanently a creature.
    it("ends the rebuilt animation at its stated boundary (CR 611.2 / 514.2)", () => {
        const { state: live } = animatedBoard(
            mishrasFactory(),
            FACTORY_ANIMATION,
            {
                phase: "END_STEP",
            }
        );
        const { rebuilt } = roundTrip(live);
        const factory = findByDefId(rebuilt, 0, mishrasFactory().id);
        expect(factory?.types).toContain("Creature");

        rebuilt.phase = "END_STEP";
        advancePhase(rebuilt);

        const after = findByDefId(rebuilt, 0, mishrasFactory().id);
        expect(after).toBeDefined();
        expect(after?.types).not.toContain("Creature");
        expect(after?.types).not.toContain("Artifact");
        expect(after?.subtypes).not.toContain("Assembly-Worker");
        expect(after?.animation).toBeUndefined();
    });

    // ACCEPTANCE CRITERION — an INDEFINITE animation (CR 611.2a, earthbend: no
    // duration clause) must survive the same walk. A field that only knew
    // "until end of turn" would be indistinguishable from the case above.
    it("keeps an INDEFINITE animation through cleanup (CR 611.2a)", () => {
        const { state: live } = animatedBoard(
            forest(),
            { power: 0, toughness: 0, grantedAbilities: ["haste"] },
            { phase: "END_STEP" }
        );
        const { spec, rebuilt } = roundTrip(live);
        expect(spec.cards[0].animated?.duration).toBeUndefined();

        rebuilt.phase = "END_STEP";
        advancePhase(rebuilt);

        const after = findByDefId(rebuilt, 0, forest().id);
        expect(after?.types).toContain("Creature");
        expect(after?.power).toBe(0);
        expect(
            deriveLayer6(rebuilt, after as CardInstanceState).staticAbilities
        ).toContain("haste");
    });

    // ACCEPTANCE CRITERION — a COLOURED manland keeps both the clauses the
    // record had to widen for: the layer-5 colours (CR 613.1e / 105.3) and the
    // layer-6 keyword grants (CR 611.2a). Read through the engine's own
    // effective-characteristic functions, never off the animation record.
    it("round-trips a coloured manland's colours and granted keywords (CR 613.1e / 611.2a)", () => {
        const animation: AnimateSpec = {
            power: 3,
            toughness: 2,
            subtype: "Elemental",
            colors: ["U", "B"],
            grantedAbilities: ["flying", "vigilance"],
            duration: { phase: "end-of-turn" },
        };
        const { state: live } = animatedBoard(creepingTarPit(), animation);
        expect(getEffectiveColors(live.players[0].battlefield[0])).toEqual([
            "U",
            "B",
        ]);

        const { spec, rebuilt } = roundTrip(live);
        expect(spec.cards[0].animated).toEqual(animation);

        const tarPit = findByDefId(rebuilt, 0, creepingTarPit().id);
        expect(tarPit).toBeDefined();
        const rebuiltTarPit = tarPit as CardInstanceState;
        expect(getEffectiveColors(rebuiltTarPit)).toEqual(["U", "B"]);
        const keywords = deriveLayer6(rebuilt, rebuiltTarPit).staticAbilities;
        expect(keywords).toContain("flying");
        expect(keywords).toContain("vigilance");
        // And the colour goes with the animation, not past it (CR 613.1e —
        // the override carries the animation's own duration).
        rebuilt.phase = "END_STEP";
        advancePhase(rebuilt);
        const after = findByDefId(rebuilt, 0, creepingTarPit().id);
        expect(getEffectiveColors(after as CardInstanceState)).not.toEqual([
            "U",
            "B",
        ]);
    });

    // ACCEPTANCE CRITERION — nothing about the animation, and nothing about the
    // two colour-override fields it writes, is reported as not captured on a
    // board whose only continuous effect IS the animation.
    it("reports no animation or colour-override residue for an animated board", () => {
        const { state: live } = animatedBoard(creepingTarPit(), {
            power: 3,
            toughness: 2,
            subtype: "Elemental",
            colors: ["U", "B"],
            duration: { phase: "end-of-turn" },
        });
        const { dropped } = roundTrip(live);
        // Pinned as an EQUALITY, not a filter: a filter over the strings this
        // slice knows about would also pass if some NEW line appeared beside
        // them. An animated coloured manland owes NOTHING — its layer-4 and
        // layer-7b halves are derived from the record rather than stored, and it
        // grants no keyword, so not even the blunt game-level
        // `continuousEffects` line fires (that one belongs to the registry
        // entries the sibling slice of PRD #3397 owns).
        expect(dropped).toEqual([]);
    });

    // ACCEPTANCE CRITERION — the colour allowlisting is CONDITIONAL. The same
    // two fields on a permanent the spec lowers no animation for are residue,
    // because `applyColorOverrideToPermanent` is the `setColor` Op's primitive
    // too and the rebuild regenerates nothing for it.
    it("lowers a setColor-sourced override on a non-animated permanent as its own colour set, not the animation's (CR 105.3, issue #12830)", () => {
        const live = buildStateFromScenario(makeState(), {
            cards: [
                { name: grizzlyBears().name, owner: "me", zone: "battlefield" },
            ],
        });
        const bear = live.players[0].battlefield[0];
        applyColorOverrideToPermanent(bear, ["U"], undefined, 1);

        const { spec, dropped, rebuilt } = roundTrip(live);
        expect(dropped.some((d) => /colorOverride/.test(d))).toBe(false);
        expect(spec.cards[0].animated).toBeUndefined();
        expect(spec.cards[0].overlays).toEqual({
            colorSets: [{ colors: ["U"] }],
        });
        expect(rebuilt.players[0].battlefield[0].colorOverride).toEqual(["U"]);
    });

    // ACCEPTANCE CRITERION — the declared CR 613.7 loss (decision 4 on the
    // issue): re-executing the animation re-mints its stamp, so a competing
    // layer 2-5 / 7b entry on the same permanent is reported rather than
    // silently reordered.
    it("declares the CR 613.7 order loss when another layer 2-5 / 7b entry names the permanent", () => {
        const { state: live, card } = animatedBoard(
            mishrasFactory(),
            FACTORY_ANIMATION
        );
        const competing: ContinuousEffect = {
            id: "ce-test-1",
            layer: 7,
            sublayer: "7b",
            timestamp: 1,
            affected: { kind: "instances", instanceIds: [card.id] },
            expiry: { kind: "indefinite", controllerId: card.controllerId },
            payload: { kind: "pt-set", power: 1, toughness: 1 },
            characteristicDefining: false,
        };
        live.continuousEffects = [...(live.continuousEffects ?? []), competing];

        const { dropped } = roundTrip(live);
        expect(dropped.some((d) => /CR 613\.7 timestamp/.test(d))).toBe(true);
    });

    // LAYER 6 is in the same scan even though the issue's decision 4 named only
    // layers 2-5 and 7b: an animate clause's granted keyword IS a layer-6 entry,
    // and its order against an ability-stripper decides whether the keyword
    // exists at all on the rebuilt board.
    it("declares the order loss for a competing layer-6 entry too (CR 613.1f / 613.7)", () => {
        const { state: live, card } = animatedBoard(
            mishrasFactory(),
            FACTORY_ANIMATION
        );
        const stripper: ContinuousEffect = {
            id: "ce-test-2",
            layer: 6,
            timestamp: 1,
            affected: { kind: "instances", instanceIds: [card.id] },
            expiry: { kind: "indefinite", controllerId: card.controllerId },
            payload: { kind: "ability-loss" },
            characteristicDefining: false,
        };
        live.continuousEffects = [...(live.continuousEffects ?? []), stripper];

        const { dropped } = roundTrip(live);
        expect(dropped.some((d) => /CR 613\.7 timestamp/.test(d))).toBe(true);
    });

    // The drift report must stay honest THROUGH the new baseline: a second
    // layer-7 effect on an animated permanent is still not spec-expressible.
    it("keeps reporting a characteristic the animation does NOT account for", () => {
        const { state: live, card } = animatedBoard(
            mishrasFactory(),
            FACTORY_ANIMATION
        );
        // A materialised pump on top of the animation (CR 613.4c) — the
        // rebuilt board restores the animation's 2/2 and nothing else.
        card.power = 4;

        const { dropped } = roundTrip(live);
        expect(dropped.some((d) => /power.*lowered animation/.test(d))).toBe(
            true
        );
    });

    // The tolerant load path (ADR 0044): a stored row is never rebuilt at the
    // printed values just because one field of its animation is malformed.
    it("drops a malformed animate call whole rather than rebuilding half of it", () => {
        const rebuilt = buildStateFromScenario(
            makeState(),
            normalizeScenarioSpec({
                cards: [
                    {
                        name: mishrasFactory().name,
                        owner: "me",
                        zone: "battlefield",
                        // No toughness: not an animation (CR 208.2).
                        animated: { power: 2, subtype: "Assembly-Worker" },
                    },
                    {
                        name: forest().name,
                        owner: "me",
                        zone: "battlefield",
                        animated: {
                            power: 1,
                            toughness: 1,
                            // Neither a permanent type (CR 300.1) nor a colour:
                            // both members are dropped, the call survives.
                            additionalTypes: ["Instant"],
                            colors: ["Q"],
                        },
                    },
                ],
            })
        );
        expect(
            findByDefId(rebuilt, 0, mishrasFactory().id)?.types
        ).not.toContain("Creature");
        const animatedForest = findByDefId(rebuilt, 0, forest().id);
        expect(animatedForest?.types).toEqual(["Land", "Creature"]);
        expect(animatedForest?.colorOverride).toBeUndefined();
    });
});

describe("scenario spec — the Continuous Effects Registry (issue #3488)", () => {
    /** A live board with ONE Grizzly Bears on "me"'s battlefield, plus a
     *  SpellContext for a Giant Growth that has already been put on the stack —
     *  the shape every case below starts from, because every registry entry
     *  this slice lowers is written by a resolving spell (CR 611.2a). The stack
     *  is emptied afterwards: the spell has RESOLVED, which is the whole reason
     *  its effect cannot be walked back to. */
    function boardWithResolvingSpell() {
        const state = buildStateFromScenario(makeState(), {
            cards: [{ name: grizzlyBears().name, owner: "me" }],
            phase: "PRECOMBAT_MAIN",
        });
        const bear = state.players[0].battlefield[0];
        const ctx = buildSpellContext(
            state,
            pushSpell(state, giantGrowth().id, state.players[0].id)
        );
        const target = { type: "permanent", id: bear.id } as const;
        return { state, bear, ctx, target };
    }

    /** CR 514.2 — walk the game through the engine's OWN phase progression
     *  until the turn rolls over, so an `end-of-turn` duration is ended by the
     *  boundary tick that ends one in a real game. Never `tickAllDurations` by
     *  hand and never the spec read back: the acceptance criterion is that the
     *  REBUILT game ends the effect, not that the field survived. */
    function advanceThroughCleanup(state: GameState): void {
        const startingTurn = state.turn;
        for (let i = 0; i < 40 && state.turn === startingTurn; i++) {
            advancePhase(state);
        }
        expect(state.turn).toBeGreaterThan(startingTurn);
    }

    it("round-trips a resolved pump and ends it at its stated boundary (CR 611.2a / 613.4c)", () => {
        const { state, bear, ctx, target } = boardWithResolvingSpell();
        ctx.addTemporaryPTBuff(target, 3, 3, { phase: "end-of-turn" });
        state.stack = [];
        expect(getEffectivePower(state, bear)).toBe(5);

        const { spec, dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });
        // The blunt whole-field line this replaced.
        expect(dropped.some((d) => d.includes("continuousEffects"))).toBe(
            false
        );
        // Referenced by PRESENTED NAME, per seat — never by an instance id the
        // rebuild reassigns.
        expect(spec.continuousEffects).toEqual([
            {
                layer: 7,
                sublayer: "7c",
                affected: { me: [grizzlyBears().name] },
                controller: "me",
                duration: { phase: "end-of-turn" },
                payload: { kind: "pt-modify", power: 3, toughness: 3 },
            },
        ]);

        const rebuilt = buildStateFromScenario(makeState(), spec);
        const rebuiltBear = rebuilt.players[0].battlefield[0];
        // Read through the engine's effective-characteristic path, never by
        // inspecting a field: the pump is a registry entry, not a stored P/T.
        expect(getEffectivePower(rebuilt, rebuiltBear)).toBe(5);
        expect(getEffectiveToughness(rebuilt, rebuiltBear)).toBe(5);

        advanceThroughCleanup(rebuilt);
        expect(getEffectivePower(rebuilt, rebuiltBear)).toBe(2);
        expect(getEffectiveToughness(rebuilt, rebuiltBear)).toBe(2);
    });

    it("round-trips an until-end-of-turn keyword grant and ends it the same way (CR 613.1f)", () => {
        const { state, bear, ctx, target } = boardWithResolvingSpell();
        ctx.grantStaticAbility(target, "flying", { phase: "end-of-turn" });
        state.stack = [];
        expect(bear.staticAbilities).toContain("flying");

        const { spec, dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });
        expect(dropped.some((d) => d.includes("continuousEffects"))).toBe(
            false
        );
        expect(spec.continuousEffects).toEqual([
            {
                layer: 6,
                affected: { me: [grizzlyBears().name] },
                controller: "me",
                duration: { phase: "end-of-turn" },
                payload: { kind: "keyword-grant", keyword: "flying" },
            },
        ]);

        const rebuilt = buildStateFromScenario(makeState(), spec);
        const rebuiltBear = rebuilt.players[0].battlefield[0];
        // `staticAbilities` is the COMPOSED multiset the ~90 consult sites
        // read; a seeded entry the derivation never ran over would be invisible
        // to combat however correct the registry row was.
        expect(rebuiltBear.staticAbilities).toContain("flying");

        advanceThroughCleanup(rebuilt);
        expect(rebuilt.players[0].battlefield[0].staticAbilities).not.toContain(
            "flying"
        );
    });

    it("round-trips an INDEFINITE entry, which no boundary ends (CR 611.2a)", () => {
        const { state, ctx, target } = boardWithResolvingSpell();
        // CR 613.4b — a layer-7b base-P/T set with no duration stated: it
        // "lasts until the end of the game", so it is an `indefinite` expiry
        // and the spec carries it as an ABSENT `duration`.
        ctx.setBasePT(target, 5, 5, "indefinite");
        state.stack = [];

        const { spec } = specFromState(state, {
            mySeatId: state.players[0].id,
        });
        expect(spec.continuousEffects).toEqual([
            {
                layer: 7,
                sublayer: "7b",
                affected: { me: [grizzlyBears().name] },
                controller: "me",
                payload: { kind: "pt-set", power: 5, toughness: 5 },
            },
        ]);

        const rebuilt = buildStateFromScenario(makeState(), spec);
        const rebuiltBear = rebuilt.players[0].battlefield[0];
        expect(getEffectivePower(rebuilt, rebuiltBear)).toBe(5);
        advanceThroughCleanup(rebuilt);
        expect(getEffectivePower(rebuilt, rebuiltBear)).toBe(5);
    });

    it("does NOT lower a counter-borne grant — the rebuild re-derives it from the counters the spec already carries (CR 122.1b)", () => {
        const state = buildStateFromScenario(makeState(), {
            cards: [{ name: grizzlyBears().name, owner: "me" }],
        });
        addCounterToCard(state, state.players[0].battlefield[0], "flying", 1);

        const { spec, dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });
        // Minimality: restating the grant would rebuild a shape
        // `specFromState` never writes, and the counter is already lowered.
        expect(spec.continuousEffects).toBeUndefined();
        expect(spec.cards[0].counters).toEqual({ flying: 1 });
        expect(dropped.some((d) => d.includes("continuousEffects"))).toBe(
            false
        );

        const rebuilt = buildStateFromScenario(makeState(), spec);
        const rebuiltBear = rebuilt.players[0].battlefield[0];
        expect(rebuiltBear.staticAbilities).toContain("flying");
        // Re-DERIVED, not restated: the rebuilt entry carries the same
        // `counter` expiry a live one does, so removing the last counter ends
        // it exactly as it would have live.
        expect(rebuilt.continuousEffects).toEqual([
            expect.objectContaining({
                expiry: {
                    kind: "counter",
                    permanentId: rebuiltBear.id,
                    counterType: "flying",
                },
            }),
        ]);
    });

    it("REPORTS a keyword counter on a card outside the battlefield, which the rebuild does not reproduce (CR 122.1b)", () => {
        // CR 122.1b is "a keyword counter on a permanent OR ON A CARD IN A ZONE
        // OTHER THAN THE BATTLEFIELD", and `addCounterToCard` is zone-agnostic
        // — but `buildStateFromScenario` seeds `counters` onto battlefield
        // placements only, so the counter itself does not survive and the
        // replay has nothing to read. Reported by the counter it names rather
        // than swallowed by the expiry KIND, which is the difference between a
        // known gap and a silent one.
        const state = buildStateFromScenario(makeState(), {
            cards: [
                { name: grizzlyBears().name, owner: "me", zone: "graveyard" },
            ],
        });
        addCounterToCard(state, state.players[0].graveyard[0], "flying", 1);
        expect(state.continuousEffects).toHaveLength(1);

        const { spec, dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });
        expect(spec.continuousEffects).toBeUndefined();
        expect(dropped).toContainEqual(
            expect.stringContaining('borne by a "flying" counter')
        );
        // The battlefield twin of the same board says nothing, so the report
        // is about the ZONE and not about counters in general.
        const onBoard = buildStateFromScenario(makeState(), {
            cards: [{ name: grizzlyBears().name, owner: "me" }],
        });
        addCounterToCard(
            onBoard,
            onBoard.players[0].battlefield[0],
            "flying",
            1
        );
        expect(
            specFromState(onBoard, { mySeatId: onBoard.players[0].id }).dropped
        ).toEqual([]);
    });

    it("does NOT lower a source-expiry grant — beginApplyingStaticEffects re-derives it (CR 604.1)", () => {
        const state = buildStateFromScenario(makeState(), {
            cards: [
                { name: zombieMaster().name, owner: "me" },
                { name: scatheZombies().name, owner: "me" },
            ],
        });
        const zombie = state.players[0].battlefield.find(
            (c) => (c.card as { id: string }).id === scatheZombies().id
        )!;
        expect(zombie.staticAbilities).toContain("swampwalk");

        const { spec, dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });
        expect(spec.continuousEffects).toBeUndefined();
        expect(dropped.some((d) => d.includes("continuousEffects"))).toBe(
            false
        );

        const rebuilt = buildStateFromScenario(makeState(), spec);
        const rebuiltZombie = rebuilt.players[0].battlefield.find(
            (c) => (c.card as { id: string }).id === scatheZombies().id
        )!;
        expect(rebuiltZombie.staticAbilities).toContain("swampwalk");
    });

    it("round-trips an entry on the OPPONENT's board, controller and boundary and all (CR 611.2c)", () => {
        // Every other case here is `me`-on-`me`. The seat mapping has four
        // independent arms — which battlefield a name is resolved on, whose id
        // the controller becomes, whose boundary the duration counts, and the
        // inverse of each — and a swapped ternary in any of them would stay
        // green on a one-sided board.
        const state = buildStateFromScenario(makeState(), {
            cards: [{ name: grizzlyBears().name, owner: "opp" }],
            phase: "PRECOMBAT_MAIN",
        });
        const [me, opp] = state.players;
        const bear = opp.battlefield[0];
        // CR 611.2c — the controller of the effect is the seat whose spell
        // made it, NOT the affected permanent's controller.
        const ctx = buildSpellContext(
            state,
            pushSpell(state, giantGrowth().id, me.id)
        );
        ctx.addTemporaryPTBuff(
            { type: "permanent", id: bear.id } as const,
            3,
            3,
            {
                phase: "end-of-turn",
                player: "opponent",
            }
        );
        state.stack = [];

        const { spec } = specFromState(state, { mySeatId: me.id });
        expect(spec.continuousEffects).toEqual([
            {
                layer: 7,
                sublayer: "7c",
                affected: { opp: [grizzlyBears().name] },
                controller: "me",
                duration: { phase: "end-of-turn", player: "opp" },
                payload: { kind: "pt-modify", power: 3, toughness: 3 },
            },
        ]);

        const rebuilt = buildStateFromScenario(makeState(), spec);
        const rebuiltBear = rebuilt.players[1].battlefield[0];
        expect(rebuilt.players[0].battlefield).toEqual([]);
        expect(getEffectivePower(rebuilt, rebuiltBear)).toBe(5);
        expect(rebuilt.continuousEffects).toEqual([
            expect.objectContaining({
                expiry: {
                    kind: "duration",
                    duration: {
                        phase: "end-of-turn",
                        playerId: rebuilt.players[1].id,
                    },
                    controllerId: rebuilt.players[0].id,
                },
            }),
        ]);
    });

    it("refuses an entry a NAME cannot be exact about — two same-named permanents, one of them affected", () => {
        // A repeated name names a second instance, which makes a name exact
        // within ONE list. It is not exact ACROSS entries: the builder resolves
        // each entry against a fresh allocation, so both would bind the FIRST
        // bear and the pump would rebuild on the wrong body — with nothing
        // downstream able to see it.
        const state = buildStateFromScenario(makeState(), {
            cards: [{ name: grizzlyBears().name, owner: "me", count: 2 }],
            phase: "PRECOMBAT_MAIN",
        });
        const [me] = state.players;
        const second = me.battlefield[1];
        const ctx = buildSpellContext(
            state,
            pushSpell(state, giantGrowth().id, me.id)
        );
        ctx.addTemporaryPTBuff(
            { type: "permanent", id: second.id } as const,
            3,
            3,
            {
                phase: "end-of-turn",
            }
        );
        state.stack = [];

        const { spec, dropped } = specFromState(state, { mySeatId: me.id });
        expect(spec.continuousEffects).toBeUndefined();
        expect(dropped).toContainEqual(
            expect.stringContaining(`1 of the 2 "${grizzlyBears().name}"`)
        );

        // The discriminating half: an entry naming EVERY instance of the name
        // is exact, and IS lowered — the refusal is about ambiguity, not about
        // the board holding two of something.
        const both = buildStateFromScenario(makeState(), {
            cards: [{ name: grizzlyBears().name, owner: "me", count: 2 }],
            phase: "PRECOMBAT_MAIN",
        });
        const bothCtx = buildSpellContext(
            both,
            pushSpell(both, giantGrowth().id, both.players[0].id)
        );
        for (const card of both.players[0].battlefield) {
            bothCtx.addTemporaryPTBuff(
                { type: "permanent", id: card.id } as const,
                1,
                1,
                {
                    phase: "end-of-turn",
                }
            );
        }
        // One effect, both bears — the shape a "creatures you control get
        // +1/+1 until end of turn" leaves (CR 611.2c).
        both.continuousEffects = [
            {
                ...both.continuousEffects![0],
                affected: {
                    kind: "instances",
                    instanceIds: both.players[0].battlefield.map((c) => c.id),
                },
            },
        ];
        both.stack = [];
        const lowered = specFromState(both, { mySeatId: both.players[0].id });
        expect(lowered.spec.continuousEffects?.[0].affected).toEqual({
            me: [grizzlyBears().name, grizzlyBears().name],
        });
        const rebuiltBoth = buildStateFromScenario(makeState(), lowered.spec);
        for (const card of rebuiltBoth.players[0].battlefield) {
            expect(getEffectivePower(rebuiltBoth, card)).toBe(3);
        }
    });

    it("refuses an entry on a FACE-DOWN permanent, which has no card name to reference (CR 708.2)", () => {
        // Not merely degraded if it were lowered: the face-down permanent
        // presents as the CR 708.2 sentinel, `collectUnresolvedCardNames`
        // refuses the whole row at write, and `buildStateFromScenario` throws
        // at load — the capture becomes uncapturable.
        const state = buildStateFromScenario(makeState(), {
            cards: [{ name: grizzlyBears().name, owner: "me", faceDown: true }],
            phase: "PRECOMBAT_MAIN",
        });
        const [me] = state.players;
        const ctx = buildSpellContext(
            state,
            pushSpell(state, giantGrowth().id, me.id)
        );
        ctx.addTemporaryPTBuff(
            { type: "permanent", id: me.battlefield[0].id } as const,
            3,
            3,
            { phase: "end-of-turn" }
        );
        state.stack = [];

        const { spec, dropped } = specFromState(state, { mySeatId: me.id });
        expect(spec.continuousEffects).toBeUndefined();
        expect(dropped).toContainEqual(
            expect.stringContaining("FACE-DOWN permanent")
        );
        // And the spec it DID produce still loads.
        expect(() => buildStateFromScenario(makeState(), spec)).not.toThrow();
    });

    it("survives the wire projection — a seeded grant reaches the client's own engine run", () => {
        // `projectPublicState` strips fat fields and derives the client's
        // keyword multiset from the registry (PRD #2064 S5). A seeded entry the
        // projection did not carry would be a grant the server applies and the
        // client cannot see, which is the silent half of every wiring bug.
        const state = buildStateFromScenario(makeState(), {
            cards: [{ name: grizzlyBears().name, owner: "me" }],
            continuousEffects: [
                {
                    layer: 6,
                    affected: { me: [grizzlyBears().name] },
                    controller: "me",
                    duration: { phase: "end-of-turn" },
                    payload: { kind: "keyword-grant", keyword: "flying" },
                },
            ],
        });
        const projected = projectPublicState(state, 1, state.players[0].id);
        expect(projected.players[0].battlefield[0].staticAbilities).toContain(
            "flying"
        );
    });

    it("reports an inexpressible entry BY ITSELF — its layer, its expiry kind and the permanent it affects", () => {
        const { state, bear, ctx } = boardWithResolvingSpell();
        // CR 613.1d layer 4 — a `type-change` payload with a stated duration.
        // Not lowered: `CONTINUOUS_EFFECT_PAYLOAD_DISPOSITION` classifies it
        // `reported`, and the point of this case is that the refusal names the
        // ENTRY rather than the whole field.
        ctx.addContinuousEffect({
            layer: 4,
            affected: { kind: "instances", instanceIds: [bear.id] },
            expiry: {
                kind: "duration",
                duration: { phase: "end-of-turn" },
                controllerId: state.players[0].id,
            },
            payload: { kind: "type-change", add: ["Artifact"] },
            characteristicDefining: false,
        });
        state.stack = [];

        const { spec, dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });
        expect(spec.continuousEffects).toBeUndefined();
        expect(dropped).toContainEqual(
            expect.stringContaining(
                `layer 4 type-change, duration expiry, on ${grizzlyBears().name} (me)`
            )
        );
        // And NOT the blunt whole-field line, which said the same thing about
        // every board that had any registry entry at all.
        expect(
            dropped.some((d) =>
                d.includes("live-only state not captured (continuousEffects")
            )
        ).toBe(false);
    });

    it("leaves an ANIMATION's keyword half to the animation itself, so the rebuild grants it ONCE (issue #3459)", () => {
        // `animateAsCreature` writes its granted keywords as ordinary layer-6
        // registry entries, and issue #3459 lowers the animate CALL, whose
        // re-execution writes them again. Lowering the entries here too would
        // push each grant TWICE — and the second copy would outlive the
        // animation's own revert, leaving a Land with trample, a shape no live
        // board can hold. One producer per effect: the animation's.
        const state = buildStateFromScenario(makeState(), {
            cards: [{ name: forest().name, owner: "me" }],
            phase: "PRECOMBAT_MAIN",
        });
        const [me] = state.players;
        const land = me.battlefield[0];
        const ctx = buildSpellContext(
            state,
            pushSpell(state, giantGrowth().id, me.id)
        );
        ctx.animateAsCreature({ type: "permanent", id: land.id } as const, {
            power: 3,
            toughness: 3,
            subtype: "Elemental",
            grantedAbilities: ["trample"],
            duration: { phase: "end-of-turn" },
        });
        state.stack = [];
        expect(land.types).toContain("Creature");
        expect(land.staticAbilities).toContain("trample");

        const { spec } = specFromState(state, { mySeatId: me.id });
        // The animation's own field carries the CALL (issue #3459), and
        // re-executing it regenerates the grant — so lowering the entry too
        // would push it TWICE.
        expect(spec.cards[0].animated).toBeDefined();
        expect(spec.continuousEffects).toBeUndefined();

        const rebuilt = buildStateFromScenario(makeState(), spec);
        const rebuiltLand = rebuilt.players[0].battlefield[0];
        expect(rebuiltLand.types).toContain("Creature");
        // CR 113.1 — ONE occurrence, from the re-executed animation. A second
        // entry would be a grant the live board never had, and would outlive
        // the animation's own revert.
        expect(
            rebuilt.continuousEffects?.filter(
                (e) =>
                    e.payload.kind === "keyword-grant" &&
                    e.payload.keyword === "trample"
            )
        ).toHaveLength(1);
        expect(rebuiltLand.staticAbilities).toContain("trample");
    });

    it("declares the CR 613.7 ordering loss the rebuild actually creates, and stays silent when nothing is contested", () => {
        const { state, bear, ctx } = boardWithResolvingSpell();
        // CR 613.1f — "loses all abilities", indefinite, stamped FIRST...
        ctx.addContinuousEffect({
            layer: 6,
            affected: { kind: "instances", instanceIds: [bear.id] },
            expiry: { kind: "indefinite", controllerId: state.players[0].id },
            payload: { kind: "ability-loss" },
            characteristicDefining: false,
        });
        // ...then a flying counter (CR 122.1b), stamped SECOND, so live it
        // outranks the strip and the creature HAS flying.
        addCounterToCard(state, bear, "flying", 1);
        state.stack = [];
        expect(bear.staticAbilities).toContain("flying");

        const { spec, dropped } = specFromState(state, {
            mySeatId: state.players[0].id,
        });
        // The strip is lowered; the counter grant is rebuild behaviour and is
        // re-derived — which the builder does BEFORE it seeds the registry, so
        // the two come back in the opposite order.
        expect(spec.continuousEffects).toHaveLength(1);
        expect(dropped).toContainEqual(expect.stringContaining("CR 613.7"));

        // The same board WITHOUT the counter contests nothing, and says
        // nothing: a report that fired for every board carrying any two
        // effects would be the blunt line this slice retired, one field over.
        const {
            state: solo,
            bear: soloBear,
            ctx: soloCtx,
        } = boardWithResolvingSpell();
        soloCtx.addContinuousEffect({
            layer: 6,
            affected: { kind: "instances", instanceIds: [soloBear.id] },
            expiry: { kind: "indefinite", controllerId: solo.players[0].id },
            payload: { kind: "ability-loss" },
            characteristicDefining: false,
        });
        solo.stack = [];
        expect(
            specFromState(solo, { mySeatId: solo.players[0].id }).dropped
        ).not.toContainEqual(expect.stringContaining("CR 613.7"));
    });
});

// CR 405.1 / 117.3 / 508.1 / 103.5 (issue #3515, PRD #3397) — a spec carrying a
// declared stack loads into a LIVE game, and is PLAYED FORWARD from there.
//
// ADR 0127 §8 refused it: the objects were never announced, so nothing stands
// behind them. What stands behind an announcement is a payment, a target window
// and the cast triggers it fired — all of them already SPENT by the time the
// objects are in flight — so the position a declared stack describes is the
// board AFTER them, which the engine continues from exactly as it continues
// from a response window it reached by play. What is refused instead is a built
// board nobody can act in.
describe("a declared stack loads into a live game (issue #3515)", () => {
    /** A response window: the opponent's Bolt is in flight at my creature, and
     *  my own Tim ability is on top of it aimed at their face. */
    const responseWindow = (): ScenarioSpec => ({
        cards: [
            { name: grizzlyBears().name, owner: "me" },
            { name: prodigalSorcerer.name, owner: "me" },
        ],
        phase: "PRECOMBAT_MAIN",
        activePlayer: "me",
        priority: "opp",
        passCount: 1,
        stack: [
            {
                kind: "spell",
                name: lightningBolt().name,
                controller: "opp",
                targets: [
                    {
                        kind: "permanent",
                        seat: "me",
                        name: grizzlyBears().name,
                    },
                ],
            },
            {
                kind: "ability",
                name: prodigalSorcerer.name,
                controller: "me",
                abilityId: "prodigal-sorcerer-ability",
                targets: [{ kind: "player", seat: "opp" }],
            },
        ],
    });

    it("builds the declared objects, their targets, priority and passCount", () => {
        const spec = responseWindow();
        expect(() => assertLoadableIntoLiveGame(spec)).not.toThrow();
        const state = buildStateFromScenario(makeState(), spec);
        expect(() => assertLiveGameCanContinue(state)).not.toThrow();

        const [p1, p2] = state.players;
        const bears = p1.battlefield.find(
            (c) => (c.card as { id?: string }).id === grizzlyBears().id
        )!;
        // BOTTOM-UP (CR 608.1): the Bolt was cast first, the ability answers it.
        expect(state.stack).toHaveLength(2);
        const [bolt, zap] = state.stack;
        expect((bolt.card as { id?: string }).id).toBe(lightningBolt().id);
        expect(bolt.castById).toBe(p2.id);
        expect(bolt.abilityId).toBeUndefined();
        expect(bolt.targets).toEqual([{ type: "permanent", id: bears.id }]);
        expect(zap.abilityId).toBe("prodigal-sorcerer-ability");
        expect(zap.castById).toBe(p1.id);
        expect(zap.targets).toEqual([{ type: "player", id: p2.id }]);

        expect(state.priorityPlayerId).toBe(p2.id);
        expect(state.passCount).toBe(1);
        expect(state.activePlayerId).toBe(p1.id);
    });

    it("plays forward: each object resolves through the engine at its declared targets", () => {
        const state = buildStateFromScenario(makeState(), responseWindow());
        const [p1, p2] = state.players;

        // Top first (CR 608.1): the ability, at the opponent's face.
        resolveTopOfStack(state);
        expect(p2.life).toBe(19);
        expect(state.stack).toHaveLength(1);

        // Then the Bolt, at the creature the spec named: 3 damage is lethal to
        // a 2/2 (CR 704.5g), and the corpse in MY graveyard is what proves the
        // declared target survived the rebuild as a real instance.
        const bears = p1.battlefield.find(
            (c) => (c.card as { id?: string }).id === grizzlyBears().id
        )!;
        resolveTopOfStack(state);
        checkStateBasedActions(state);
        expect(p1.battlefield.some((c) => c.id === bears.id)).toBe(false);
        expect(
            p1.graveyard.some(
                (c) => (c.card as { id?: string }).id === grizzlyBears().id
            )
        ).toBe(true);
        expect(state.stack).toHaveLength(0);
        expect(
            p2.graveyard.some(
                (c) => (c.card as { id?: string }).id === lightningBolt().id
            )
        ).toBe(true);
    });

    it("refuses the MULLIGAN phase, which grants no priority at all (CR 117.3a)", () => {
        // Unconditional, unlike the combat refusals below: the builder has
        // already finalized the mulligan, so the board is frozen with or
        // without a stack — passing is refused by phase and no mulligan
        // mutation is open either. Nothing legitimate reaches it: `MULLIGAN` is
        // not in `SCENARIO_PHASES`.
        const spec = { ...responseWindow(), phase: "MULLIGAN" };
        const state = buildStateFromScenario(makeState(), spec);
        expect(() => assertLiveGameCanContinue(state)).toThrow(/CR 117.3a/);

        const quiet = buildStateFromScenario(makeState(), {
            ...spec,
            stack: undefined,
        });
        expect(() => assertLiveGameCanContinue(quiet)).toThrow(/CR 117.3a/);
    });

    it("refuses a stack over an unconfirmed attack declaration only when nobody can confirm it (CR 508.1)", () => {
        // `phase: "DECLARE_ATTACKERS"` seeds an EMPTY, unconfirmed combat: the
        // declaration is a turn-based action nobody has taken, so `passPriority`
        // refuses to pass and `confirmAttackers` takes only the ACTIVE player
        // holding priority. `responseWindow` parks priority on the responder,
        // so neither mutation is open.
        const spec = { ...responseWindow(), phase: "DECLARE_ATTACKERS" };
        const state = buildStateFromScenario(makeState(), spec);
        expect(() => assertLiveGameCanContinue(state)).toThrow(/CR 508.1/);

        // The ACTIVE player holding priority can confirm out of it, and that
        // board is live-reachable: nothing gates a cast or an activation on the
        // declaration, only the pass does.
        const activeHoldsPriority = buildStateFromScenario(makeState(), {
            ...spec,
            priority: "me",
        });
        expect(() =>
            assertLiveGameCanContinue(activeHoldsPriority)
        ).not.toThrow();

        // Confirmed, the same board plays forward whoever holds priority.
        const confirmed = buildStateFromScenario(makeState(), {
            ...spec,
            combat: { confirmed: true },
        });
        expect(() => assertLiveGameCanContinue(confirmed)).not.toThrow();

        // And an empty stack is untouched by any of it.
        const quiet = buildStateFromScenario(makeState(), {
            ...spec,
            stack: undefined,
        });
        expect(() => assertLiveGameCanContinue(quiet)).not.toThrow();
    });

    it("refuses a stack over an ATTACKER-LESS unconfirmed block declaration (CR 509.1)", () => {
        // The case a phase-name rule gets wrong in the other direction:
        // `computeExpectedInput` reports the blocker declaration only while the
        // combat HAS attackers, so a declared combat with none leaves
        // `confirmBlockers` closed (it needs that expected input) while
        // `passPriority` still refuses the pass.
        const spec = {
            ...responseWindow(),
            phase: "DECLARE_BLOCKERS",
            combat: { attackers: [] },
        };
        const state = buildStateFromScenario(makeState(), spec);
        expect(() => assertLiveGameCanContinue(state)).toThrow(/CR 509.1/);

        // With a real attacker the declarer is owed the decision and confirms
        // out of it — a strange board, not a frozen one.
        const withAttacker = buildStateFromScenario(makeState(), {
            ...spec,
            combat: { attackers: [grizzlyBears().name] },
        });
        expect(() => assertLiveGameCanContinue(withAttacker)).not.toThrow();
    });

    it("clears the base game's mid-flight decisions, which name objects it just destroyed", () => {
        // Loading a response position INTO a game that is itself mid-response
        // is the ordinary case now. Every field below either outranks priority
        // in `computeExpectedInput` while naming a stack item or instance the
        // placement loop threw away, or — the auto-pass trio — is a decision
        // about a turn that no longer exists: `drainAutoPasses` would cascade
        // through the loaded response window and resolve the declared stack
        // without ever presenting it.
        //
        // Driven off the LIST, so a clear added to the builder without a
        // matching entry here is the only way to lose coverage (the first cut
        // of this test asserted five of eleven).
        const CLEARED: Record<string, unknown> = {
            pendingCast: { playerId: "p1", cardInstanceId: "gone" },
            pendingActivation: { playerId: "p1", cardInstanceId: "gone" },
            pendingCompanionPay: { playerId: "p1" },
            pendingTarget: {
                playerId: "p1",
                cardInstanceId: "gone",
                targetType: "creature",
            },
            pendingChoices: [
                { playerId: "p1", stackItemId: "gone", choiceId: "c1" },
            ],
            pendingTriggerBatch: [],
            pendingReflexiveTriggers: [],
            pendingReveals: [],
            pendingUntapStep: { playerId: "p1" },
            pendingCleanupDiscard: { playerId: "p1" },
            pendingExtraCleanupStep: true,
            madnessCastWindow: { cardId: "gone", ownerId: "p1" },
            reboundCastWindow: { cardId: "gone", ownerId: "p1" },
            autoPassPlayers: ["p1"],
            singleShotAutoPass: "p1",
            queuedEndTurn: ["p1"],
        };

        const base = makeState(CLEARED as Partial<GameState>);
        const state = buildStateFromScenario(
            base,
            responseWindow()
        ) as unknown as Record<string, unknown>;
        for (const key of Object.keys(CLEARED)) {
            expect([key, state[key]]).toEqual([key, undefined]);
        }
    });
});

describe("scenario spec — a permanent that has SPENT its entry counters (issue #3516)", () => {
    /** CR 121.6 / 614.1c — the builder PLACES a permanent, so it applies the
     *  entry-counters replacement itself when the spec says nothing (issue
     *  #1693). A Triskelion that has already pinged three times has none left,
     *  and an omitted `counters` would hand them back — a rebuild strictly
     *  stronger than the board it claims to be. */
    it("lowers an explicit empty map, and the rebuild keeps it empty", () => {
        const live = buildStateFromScenario(makeState(), {
            cards: [{ name: "Triskelion", owner: "me" }],
            phase: "PRECOMBAT_MAIN",
        });
        const triskelion = live.players[0].battlefield[0];
        expect(triskelion.counters?.["+1/+1"]).toBe(3);

        // Spend them, the way the card's own ability does.
        triskelion.counters = {};
        const { spec } = specFromState(live, {
            mySeatId: live.players[0].id,
        });
        expect(spec.cards[0].counters).toEqual({});

        const rebuilt = buildStateFromScenario(makeState(), spec);
        expect(rebuilt.players[0].battlefield[0].counters ?? {}).toEqual({});
    });

    it("still defaults the entry counters for a spec that says nothing", () => {
        const rebuilt = buildStateFromScenario(makeState(), {
            cards: [{ name: "Triskelion", owner: "me" }],
            phase: "PRECOMBAT_MAIN",
        });
        expect(rebuilt.players[0].battlefield[0].counters?.["+1/+1"]).toBe(3);
    });
});
