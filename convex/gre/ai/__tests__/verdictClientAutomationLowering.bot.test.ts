// Issue #12480 — a Bot decision on a board where a seat carries a client
// automation intent or preference lowers with it instead of refusing
// `state-not-captured`. Each one changes what the engine does on that seat's
// behalf, so none is inert:
//
//  - `singleShotAutoPass` — CR 117.3c / 117.4: the caster's pass the engine
//    takes when the response window comes back to them;
//  - `autoPassPlayers` / `queuedEndTurn` — CR 732.1a: a Pass Turn, standing
//    or queued, the drain honours for the rest of the turn;
//  - `passUntilAction` / `queuedPassUntilAction` — the same, stopping on a
//    new opponent object, the baseline lowered as stack indices;
//  - `playerPreferences` — CR 614.1a: the discard-routing opt-out a
//    "may … instead" replacement reads;
//  - `seatSkipPrefs` — the Phase Stops the drain skips windows by;
//  - `autoOrderSeatIds` — CR 603.3b / 404.3: the seats whose orderings the
//    engine answers itself.

import { describe, expect, it } from "vitest";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import { passPriorityOnState } from "../../owedInputDeclines";
import { lowerClientAutomation } from "../../scenarioClientAutomation";
import type { GameState } from "../../state";
import {
    normalizeScenarioSpec,
    type ScenarioSpec,
} from "../../../debugScenarioSpec";

/** `me` holds priority over the opponent's Glorious Anthem, with a Bolt, a
 *  Mountain and a Swamp, so the decision has more than one candidate. */
function board(): { state: GameState; botId: string; oppId: string } {
    const state = buildBladeState({
        label: "client automation lowering fixture",
        spec: {
            cards: [
                { name: "Mountain", owner: "me" },
                { name: "Swamp", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Hill Giant", owner: "opp" },
            ],
            stack: [
                { kind: "spell", name: "Glorious Anthem", controller: "opp" },
            ],
            phase: "PRECOMBAT_MAIN",
            activePlayer: "opp",
            priority: "me",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        setup: [],
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    return {
        state,
        botId: state.players[0].id,
        oppId: state.players[1].id,
    };
}

function describedMoves(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

/** The lowering the verdict pipeline runs, refusing loudly. */
function lowered(state: GameState, botId: string) {
    const outcome = lowerDecision(
        structuredClone(state),
        botId,
        describeMove(candidateMoves(state, botId)[0], state)
    );
    if (!outcome.ok) {
        throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
    }
    return outcome.lowered;
}

/** The spec through the stored-document normalizer, as a saved scenario is. */
function stored(spec: ScenarioSpec): ScenarioSpec {
    return normalizeScenarioSpec(JSON.parse(JSON.stringify(spec)));
}

/** Lower, store, rebuild; the rebuilt position's candidates equal the live
 *  ones. Returns the rebuilt state with both seats' rebuilt ids. */
function roundTrip(state: GameState, botId: string) {
    const liveMoves = describedMoves(state, botId);
    const { spec } = lowered(state, botId);
    const rebuilt = buildVerdictPosition(stored(spec));
    const meId = rebuilt.players[0].id;
    const oppId = rebuilt.players[1].id;
    expect(describedMoves(rebuilt, meId)).toEqual(liveMoves);
    return { spec, rebuilt, meId, oppId };
}

/** The Bot passes on the rebuilt board: with the opponent's pass taken by
 *  the drain the Anthem resolves, otherwise the opponent holds priority. */
function anthemResolvesOnPass(rebuilt: GameState, meId: string): boolean {
    passPriorityOnState(rebuilt, meId);
    return rebuilt.stack.length === 0;
}

describe("client automation and preferences lower (issue #12480)", () => {
    it("the caster's single-shot auto-pass lowers by seat, and the Bot's pass resolves the spell (CR 117.3c / 117.4)", () => {
        const { state, botId, oppId } = board();
        state.singleShotAutoPass = oppId;
        const { spec, rebuilt, meId, oppId: newOpp } = roundTrip(state, botId);
        expect(spec.singleShotAutoPass).toBe("opp");
        expect(rebuilt.singleShotAutoPass).toBe(newOpp);
        expect(anthemResolvesOnPass(rebuilt, meId)).toBe(true);

        // The intent is what takes the opponent's pass.
        delete spec.singleShotAutoPass;
        const bare = buildVerdictPosition(spec);
        expect(bare.singleShotAutoPass).toBeUndefined();
        expect(anthemResolvesOnPass(bare, bare.players[0].id)).toBe(false);
    });

    it("a standing Pass Turn lowers by seat, in order (CR 732.1a)", () => {
        const { state, botId, oppId } = board();
        state.autoPassPlayers = [oppId, botId];
        const { spec, rebuilt, meId, oppId: newOpp } = roundTrip(state, botId);
        expect(spec.autoPassPlayers).toEqual(["opp", "me"]);
        expect(rebuilt.autoPassPlayers).toEqual([newOpp, meId]);
        expect(anthemResolvesOnPass(rebuilt, meId)).toBe(true);
    });

    it("a queued Pass Turn lowers by seat and is promoted when priority reaches it (CR 732.1a)", () => {
        const { state, botId, oppId } = board();
        state.queuedEndTurn = [oppId];
        const { spec, rebuilt, meId, oppId: newOpp } = roundTrip(state, botId);
        expect(spec.queuedEndTurn).toEqual(["opp"]);
        expect(rebuilt.queuedEndTurn).toEqual([newOpp]);
        expect(anthemResolvesOnPass(rebuilt, meId)).toBe(true);
    });

    it("an armed Pass Until Action lowers with its baseline as stack indices (CR 732.1a)", () => {
        const { state, botId, oppId } = board();
        state.passUntilAction = [
            { playerId: oppId, ignoredStackIds: [state.stack[0].id] },
        ];
        const { spec, rebuilt, meId, oppId: newOpp } = roundTrip(state, botId);
        expect(spec.passUntilAction).toEqual([
            { player: "opp", ignoredStack: [0] },
        ]);
        expect(rebuilt.passUntilAction).toEqual([
            { playerId: newOpp, ignoredStackIds: [rebuilt.stack[0].id] },
        ]);
        expect(anthemResolvesOnPass(rebuilt, meId)).toBe(true);
    });

    it("a queued Pass Until Action lowers with its press-time baseline (CR 732.1a)", () => {
        const { state, botId, oppId } = board();
        state.queuedPassUntilAction = [
            { playerId: oppId, ignoredStackIds: [state.stack[0].id] },
        ];
        const { spec, rebuilt, meId, oppId: newOpp } = roundTrip(state, botId);
        expect(spec.queuedPassUntilAction).toEqual([
            { player: "opp", ignoredStack: [0] },
        ]);
        expect(rebuilt.queuedPassUntilAction).toEqual([
            { playerId: newOpp, ignoredStackIds: [rebuilt.stack[0].id] },
        ]);
        expect(anthemResolvesOnPass(rebuilt, meId)).toBe(true);
    });

    it("an empty baseline lowers as an empty index list", () => {
        const { state, botId, oppId } = board();
        state.passUntilAction = [{ playerId: oppId, ignoredStackIds: [] }];
        const { spec, rebuilt, meId } = roundTrip(state, botId);
        expect(spec.passUntilAction).toEqual([
            { player: "opp", ignoredStack: [] },
        ]);
        // The Anthem is new to the baseline and the opponent's own: the
        // drain passes for them all the same, since only an opponent's
        // object stops it.
        expect(rebuilt.passUntilAction![0].ignoredStackIds).toEqual([]);
        expect(anthemResolvesOnPass(rebuilt, meId)).toBe(true);
    });

    it("a discard-routing preference lowers per seat (CR 614.1a / 701.9a)", () => {
        const { state, botId, oppId } = board();
        state.playerPreferences = { [oppId]: { discardRouting: "graveyard" } };
        const { spec, rebuilt, oppId: newOpp } = roundTrip(state, botId);
        expect(spec.playerPreferences).toEqual({
            opp: { discardRouting: "graveyard" },
        });
        expect(rebuilt.playerPreferences).toEqual({
            [newOpp]: { discardRouting: "graveyard" },
        });
    });

    it("Phase Stops lower per seat", () => {
        const { state, botId, oppId } = board();
        state.seatSkipPrefs = {
            [oppId]: { UPKEEP: { self: true, opponent: false } },
        };
        const { spec, rebuilt, oppId: newOpp } = roundTrip(state, botId);
        expect(spec.seatSkipPrefs).toEqual({
            opp: { UPKEEP: { self: true, opponent: false } },
        });
        expect(rebuilt.seatSkipPrefs).toEqual({
            [newOpp]: { UPKEEP: { self: true, opponent: false } },
        });
    });

    it("the automatic-ordering seats lower by seat (CR 603.3b / 404.3)", () => {
        const { state, botId, oppId } = board();
        state.autoOrderSeatIds = [oppId];
        const { spec, rebuilt, oppId: newOpp } = roundTrip(state, botId);
        expect(spec.autoOrderSeats).toEqual(["opp"]);
        expect(rebuilt.autoOrderSeatIds).toEqual([newOpp]);
    });

    it("the rebuild clears every one of them from the loaded game", () => {
        const { state, botId, oppId } = board();
        const loaded = structuredClone(state);
        loaded.singleShotAutoPass = oppId;
        loaded.autoPassPlayers = [oppId];
        loaded.queuedEndTurn = [oppId];
        loaded.passUntilAction = [{ playerId: oppId, ignoredStackIds: [] }];
        loaded.queuedPassUntilAction = [
            { playerId: oppId, ignoredStackIds: [] },
        ];
        loaded.playerPreferences = {
            [oppId]: { discardRouting: "graveyard" },
        };
        loaded.seatSkipPrefs = { [oppId]: {} };
        loaded.autoOrderSeatIds = [oppId];
        const { spec } = specFromState(state, { mySeatId: botId });
        const rebuilt = buildStateFromScenario(loaded, spec, botId);
        expect(rebuilt.singleShotAutoPass).toBeUndefined();
        expect(rebuilt.autoPassPlayers).toBeUndefined();
        expect(rebuilt.queuedEndTurn).toBeUndefined();
        expect(rebuilt.passUntilAction).toBeUndefined();
        expect(rebuilt.queuedPassUntilAction).toBeUndefined();
        expect(rebuilt.playerPreferences).toBeUndefined();
        expect(rebuilt.seatSkipPrefs).toBeUndefined();
        expect(rebuilt.autoOrderSeatIds).toBeUndefined();
    });

    it("an intent naming an unseated player refuses by name", () => {
        const { state, botId } = board();
        state.singleShotAutoPass = "no-such-player";
        const { spec, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(spec.singleShotAutoPass).toBeUndefined();
        expect(notCaptured.map((n) => n.field)).toContain("singleShotAutoPass");
    });

    it("a baseline over a stack the spec did not carry refuses by name", () => {
        const { state, botId, oppId } = board();
        state.passUntilAction = [
            { playerId: oppId, ignoredStackIds: [state.stack[0].id] },
        ];
        const spec: ScenarioSpec = { cards: [] };
        const dropped: string[] = [];
        const notCaptured: { where: string; field: string }[] = [];
        lowerClientAutomation(state, spec, botId, dropped, notCaptured);
        expect(spec.passUntilAction).toBeUndefined();
        expect(notCaptured.map((n) => n.field)).toEqual(["passUntilAction"]);
        expect(dropped).toHaveLength(1);
    });

    it("a baseline index past the declared stack throws", () => {
        const { state, botId } = board();
        const { spec } = specFromState(state, { mySeatId: botId });
        spec.passUntilAction = [{ player: "opp", ignoredStack: [3] }];
        expect(() => buildVerdictPosition(spec)).toThrow(/passUntilAction/);
    });
});
