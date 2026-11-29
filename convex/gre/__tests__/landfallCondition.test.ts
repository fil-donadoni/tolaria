// Landfall as a one-shot condition — an ability word (CR 207.2c: no rules
// meaning of its own, no Comprehensive Rules entry of its own). "If you had a
// land enter the battlefield under your control this turn" reads the per-turn
// `PlayerState.landEnteredUnderYourControlThisTurn` flag through the
// `landEnteredThisTurn` Effect Script predicate. The flag counts every way a
// land enters — a land play (CR 305.1), a put-onto-the-battlefield effect, a
// land token — and stays set once the land leaves again (a fetch land
// sacrificed the turn it entered), which a battlefield filter cannot see.
import { describe, it, expect } from "vitest";
import type { CardDefinition, CardType, EffectOp } from "../../cards/types";
import { getDefinition } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import {
    buildSpellContext,
    createTokenPermanents,
    removePermanentTo,
    resolveTopOfStack,
    type GameState,
} from "../state";
import { applyPlayLand } from "../playLand";
import { advancePhase } from "../phases";
import { validateEffectScript } from "../effects/validate";

const mountain = getDefinition("eace2c85-976c-425e-9800-5a6ccbd91b56");

/** A probe sorcery: "gain 5 life if you had a land enter the battlefield under
 *  your control this turn, else gain 1". The life delta names the branch. */
const PROBE_ID = "test-landfall-condition-probe-11231";
const PROBE_EFFECTS: EffectOp[] = [
    {
        op: "if",
        predicate: { landEnteredThisTurn: "controller" },
        then: [{ op: "gainLife", player: "controller", amount: 5 }],
        else: [{ op: "gainLife", player: "controller", amount: 1 }],
    },
];
const PROBE: CardDefinition = {
    id: PROBE_ID,
    name: "Landfall Condition Probe",
    types: ["Sorcery"] as CardType[],
    subtypes: [],
    manaCost: {},
    staticAbilities: [],
    effects: PROBE_EFFECTS,
} as unknown as CardDefinition;

function land(owner: string, zone: "hand" | "graveyard", id: string) {
    return makeInstance(mountain.id, {
        id,
        controllerId: owner,
        ownerId: owner,
        zone,
    });
}

function setup(): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [land("p1", "hand", "p1-land")],
                graveyard: [land("p1", "graveyard", "p1-loam")],
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
}

/** Casts and resolves the probe for `caster`; returns the life it gained. */
function probeGain(state: GameState, caster: string): number {
    return withTemporaryDefinition(PROBE, () => {
        const player = state.players.find((p) => p.id === caster)!;
        const before = player.life;
        pushSpell(state, PROBE_ID, caster);
        resolveTopOfStack(state);
        return player.life - before;
    });
}

describe("Landfall condition — a land entered under your control this turn (CR 207.2c)", () => {
    it("is false before any land enters", () => {
        expect(probeGain(setup(), "p1")).toBe(1);
    });

    it("is true after a land play (CR 305.1)", () => {
        const state = setup();
        applyPlayLand(state, state.players[0], "p1-land");
        expect(probeGain(state, "p1")).toBe(5);
    });

    it("is true after a land put onto the battlefield by an effect", () => {
        const state = setup();
        withTemporaryDefinition(PROBE, () => {
            const item = pushSpell(state, PROBE_ID, "p1");
            const ctx = buildSpellContext(state, item);
            expect(ctx.returnToBattlefield("p1", "p1-loam", "graveyard")).toBe(
                true
            );
            state.stack.pop();
        });
        // Not a land PLAY (CR 305.4): the play counter stays where it was.
        expect(state.players[0].landsPlayedThisTurn ?? 0).toBe(0);
        expect(probeGain(state, "p1")).toBe(5);
    });

    it("is true after a land token enters", () => {
        const state = setup();
        createTokenPermanents(
            state,
            { name: "Test Land Token", types: ["Land"] as CardType[] },
            "p1"
        );
        expect(probeGain(state, "p1")).toBe(5);
    });

    it("stays true after the land that entered has left the battlefield", () => {
        const state = setup();
        applyPlayLand(state, state.players[0], "p1-land");
        removePermanentTo(state, "p1-land", "graveyard", "sacrifice");
        expect(
            state.players[0].battlefield.some((c) => c.id === "p1-land")
        ).toBe(false);
        expect(probeGain(state, "p1")).toBe(5);
    });

    it("is false for the other player", () => {
        const state = setup();
        applyPlayLand(state, state.players[0], "p1-land");
        expect(probeGain(state, "p2")).toBe(1);
    });

    it("a nonland permanent entering does not set it", () => {
        const state = setup();
        createTokenPermanents(
            state,
            {
                name: "Test Creature Token",
                types: ["Creature"] as CardType[],
                power: 1,
                toughness: 1,
            },
            "p1"
        );
        expect(probeGain(state, "p1")).toBe(1);
    });

    it("is false on the next turn", () => {
        const state = setup();
        applyPlayLand(state, state.players[0], "p1-land");
        state.phase = "END_STEP";
        const turn = state.turn;
        while (state.turn === turn) advancePhase(state);
        expect(probeGain(state, "p1")).toBe(1);
    });
});

describe("landEnteredThisTurn predicate — static validation", () => {
    it("accepts a player ref", () => {
        expect(validateEffectScript(PROBE)).toEqual([]);
    });

    it("rejects a non-player ref", () => {
        const errors = validateEffectScript({
            ...PROBE,
            effects: [
                {
                    op: "if",
                    predicate: { landEnteredThisTurn: "everyone" },
                    then: [{ op: "gainLife", player: "controller", amount: 1 }],
                },
            ],
        } as unknown as CardDefinition);
        expect(errors.length).toBeGreaterThan(0);
    });
});
