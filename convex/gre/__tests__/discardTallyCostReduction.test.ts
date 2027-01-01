// CR 701.9a + CR 702.29a + CR 601.2f — "This spell costs {2} less to cast for
// each card you've cycled or discarded this turn." Cycling's cost is a discard,
// so ONE per-player tally of the cards a player discarded this turn answers
// both words, counted at the discard event's single emitter. The cost
// reduction reads it as the `cards-discarded-this-turn` census, generic mana
// only. A synthetic probe keeps the test independent of the compiled catalogue.
import { describe, expect, it } from "vitest";
import { projectPublicState } from "../../gameProjections";
import {
    applyCostModifiers,
    discardToGraveyard,
    getCostModifiers,
    normalizeManaCost,
    type CardInstanceState,
    type GameState,
} from "../state";
import { advancePhase } from "../phases";
import { compactState, expandState } from "../serialize";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getDefinition, registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";

const PROBE_ID = "test:discard-tally-probe";
const FILLER_ID = "test:discard-tally-filler";

registerTokenDefinition({
    id: PROBE_ID,
    rarity: "rare",
    name: "Discard Tally Probe",
    manaCost: { X: 5, B: 1 },
    types: ["Creature"],
    power: 4,
    toughness: 4,
    selfCostReduction: {
        costReduction: {
            perCount: { X: 2 },
            countMode: "cards-discarded-this-turn",
        },
    },
} satisfies CardDefinition);
registerTokenDefinition({
    id: FILLER_ID,
    rarity: "common",
    name: "Discard Tally Filler",
    manaCost: { G: 1 },
    types: ["Sorcery"],
} satisfies CardDefinition);

function inHand(id: string, owner: string): CardInstanceState {
    return makeInstance(FILLER_ID, {
        id,
        zone: "hand",
        controllerId: owner,
        ownerId: owner,
    });
}

function board(): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    inHand("a1", "p1"),
                    inHand("a2", "p1"),
                    inHand("a3", "p1"),
                ],
                library: [inHand("l1", "p1"), inHand("l2", "p1")],
            }),
            makePlayer("p2", {
                hand: [inHand("b1", "p2"), inHand("b2", "p2")],
                library: [inHand("l3", "p2"), inHand("l4", "p2")],
            }),
        ],
    });
}

const tally = (state: GameState, i = 0) =>
    state.players[i].cardsDiscardedThisTurn ?? 0;

function castCost(state: GameState): Record<string, number> {
    const view = makeInstance(PROBE_ID, {
        id: "probe",
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
    });
    const cost = normalizeManaCost(getDefinition(PROBE_ID).manaCost ?? {});
    applyCostModifiers(cost, getCostModifiers(state, view, "spell"));
    return cost;
}

describe("the per-player tally of cards discarded this turn (CR 701.9a)", () => {
    it("counts each discard for the discarding player only", () => {
        const state = board();
        expect(tally(state)).toBe(0);
        discardToGraveyard(state, "p1", "a1", {
            kind: "effect",
            controllerId: "p2",
        });
        expect(tally(state)).toBe(1);
        discardToGraveyard(state, "p1", "a2", { kind: "cost" });
        expect(tally(state)).toBe(2);
        expect(tally(state, 1)).toBe(0);
    });

    it("a cycling discard counts once (CR 702.29a)", () => {
        const state = board();
        discardToGraveyard(state, "p1", "a1", { kind: "cost" }, "cycling");
        expect(tally(state)).toBe(1);
    });

    it("a discard that moved nothing does not count", () => {
        const state = board();
        expect(discardToGraveyard(state, "p1", "b1", { kind: "cost" })).toBe(
            false
        );
        expect(tally(state)).toBe(0);
    });

    it("the next turn starts from zero", () => {
        const state = board();
        discardToGraveyard(state, "p1", "a1", { kind: "cost" });
        const turn = state.turn;
        for (let i = 0; i < 40 && state.turn === turn; i++) advancePhase(state);
        expect(state.turn).toBe(turn + 1);
        expect(tally(state)).toBe(0);
    });

    it("survives the persistence round trip", () => {
        const state = board();
        discardToGraveyard(state, "p1", "a1", { kind: "cost" });
        discardToGraveyard(state, "p1", "a2", { kind: "cost" });
        const back = expandState(compactState(state));
        expect(tally(back)).toBe(2);
        expect(back.players[1].cardsDiscardedThisTurn).toBeUndefined();
    });
});

describe("costs {N} less for each card you've cycled or discarded this turn (CR 601.2f)", () => {
    it("costs the full amount with no discard", () => {
        expect(castCost(board())).toEqual({ X: 5, B: 1 });
    });

    it("takes {2} off per discarded card, generic mana only", () => {
        const state = board();
        discardToGraveyard(state, "p1", "a1", { kind: "cost" }, "cycling");
        expect(castCost(state)).toEqual({ X: 3, B: 1 });
        discardToGraveyard(state, "p1", "a2", { kind: "cost" });
        discardToGraveyard(state, "p1", "a3", { kind: "cost" });
        expect(castCost(state)).toEqual({ B: 1 });
    });

    it("ignores the opponent's discards", () => {
        const state = board();
        discardToGraveyard(state, "p2", "b1", { kind: "cost" });
        expect(castCost(state)).toEqual({ X: 5, B: 1 });
    });

    it("survives the wire projection", () => {
        const state = board();
        discardToGraveyard(state, "p1", "a1", { kind: "cost" });
        const projected = projectPublicState(state, 1, "p1");
        expect(castCost(projected as unknown as GameState)).toEqual({
            X: 3,
            B: 1,
        });
    });
});
