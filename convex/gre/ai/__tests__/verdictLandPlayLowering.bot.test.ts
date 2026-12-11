// CR 305.2 / 305.1 — a Bot decision taken after a resolved effect changed this
// turn's land plays lowers with that change, instead of refusing
// `state-not-captured`: an Explore-style extra drop
// (`state.extraLandDropsThisTurn`, the `grantExtraLandDrops` Op) and a Turf
// Wound lock (`state.cannotPlayLandsThisTurn`, the `restrictLandPlay` Op).
//
// The live position is a blade-built main phase with one land already played
// through the real engine; the turn-scoped field is then stamped in exactly
// the shape its Op leaves it, so the field alone decides what the rebuild has
// to reproduce.

import { describe, expect, it } from "vitest";
import { withoutUncapturedState } from "../../__tests__/withoutUncapturedState.helper";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { getLandDropLimit } from "../../rules";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import type { GameState } from "../../state";

/** A main phase where `me` has played a Forest and holds a Mountain, plus an
 *  Elves the Forest can cast — a second candidate beside "pass" when the lock
 *  takes the land play away. */
function landPlayedBoard(): { state: GameState; botId: string } {
    const state = buildBladeState({
        label: "land-play lowering fixture",
        spec: {
            cards: [
                { name: "Grizzly Bears", owner: "me" },
                { name: "Forest", owner: "me", zone: "hand" },
                { name: "Mountain", owner: "me", zone: "hand" },
                { name: "Llanowar Elves", owner: "me", zone: "hand" },
                { name: "Hill Giant", owner: "opp" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        setup: [{ kind: "play-land", card: "Forest", by: "me" }],
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    return { state, botId: state.players[0].id };
}

function describedMoves(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

function lower(state: GameState, botId: string) {
    const live = candidateMoves(state, botId);
    const outcome = lowerDecision(
        withoutUncapturedState(state),
        botId,
        describeMove(live[0], state)
    );
    if (!outcome.ok) {
        throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
    }
    return outcome.lowered;
}

describe("turn-scoped land-play state lowers (CR 305.2 / 305.1)", () => {
    it("an extra land drop a resolved effect granted round-trips: same limit, same candidates (CR 305.2)", () => {
        const { state, botId } = landPlayedBoard();
        expect(state.players[0].landsPlayedThisTurn).toBe(1);
        state.extraLandDropsThisTurn = [{ playerId: botId, count: 1 }];
        expect(getLandDropLimit(state, state.players[0])).toBe(2);
        const live = describedMoves(state, botId);
        expect(live.some((m) => m.includes("Mountain"))).toBe(true);

        const lowered = lower(state, botId);
        expect(lowered.spec.extraLandDropsThisTurn).toEqual({ me: 1 });
        expect(lowered.spec.landsPlayed).toEqual({ me: 1 });

        const rebuilt = buildVerdictPosition(lowered.spec);
        expect(getLandDropLimit(rebuilt, rebuilt.players[0])).toBe(2);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(live);
    });

    it("a can't-play-lands lock round-trips: no land play among the rebuilt candidates (CR 305.1 / 101.2)", () => {
        const { state, botId } = landPlayedBoard();
        // The lock beats an extra drop (CR 101.2), so the rebuild must carry
        // the lock itself, not merely the drop count.
        state.extraLandDropsThisTurn = [{ playerId: botId, count: 1 }];
        state.cannotPlayLandsThisTurn = [botId];
        const live = describedMoves(state, botId);
        expect(live.some((m) => m.includes("Mountain"))).toBe(false);

        const lowered = lower(state, botId);
        expect(lowered.spec.cannotPlayLandsThisTurn).toEqual({ me: true });

        const rebuilt = buildVerdictPosition(lowered.spec);
        const rebuiltMoves = describedMoves(rebuilt, rebuilt.players[0].id);
        expect(rebuiltMoves.some((m) => m.includes("Mountain"))).toBe(false);
        expect(rebuiltMoves).toEqual(live);
    });

    it("both seats' grants and locks survive specFromState → buildStateFromScenario, several grants summed", () => {
        const { state, botId } = landPlayedBoard();
        const oppId = state.players[1].id;
        state.extraLandDropsThisTurn = [
            { playerId: botId, count: 1 },
            { playerId: oppId, count: 1 },
            { playerId: botId, count: 2 },
        ];
        state.cannotPlayLandsThisTurn = [oppId];

        const { spec } = specFromState(state, { mySeatId: botId });
        expect(spec.extraLandDropsThisTurn).toEqual({ me: 3, opp: 1 });
        expect(spec.cannotPlayLandsThisTurn).toEqual({ opp: true });

        const rebuilt = buildStateFromScenario(state, spec);
        const [me, opp] = rebuilt.players;
        expect(getLandDropLimit(rebuilt, me)).toBe(4);
        expect(getLandDropLimit(rebuilt, opp)).toBe(2);
        expect(rebuilt.cannotPlayLandsThisTurn).toEqual([opp.id]);
    });

    it("a spec without the fields clears the loaded game's grant and lock", () => {
        const { state, botId } = landPlayedBoard();
        const { spec } = specFromState(state, { mySeatId: botId });
        expect(spec.extraLandDropsThisTurn).toBeUndefined();
        expect(spec.cannotPlayLandsThisTurn).toBeUndefined();

        state.extraLandDropsThisTurn = [{ playerId: botId, count: 1 }];
        state.cannotPlayLandsThisTurn = [botId];
        const rebuilt = buildStateFromScenario(state, spec);
        expect(rebuilt.extraLandDropsThisTurn).toBeUndefined();
        expect(rebuilt.cannotPlayLandsThisTurn).toBeUndefined();
    });
});
