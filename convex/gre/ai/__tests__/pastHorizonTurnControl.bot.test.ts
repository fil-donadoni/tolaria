/**
 * A Turn Control (CR 724.1) the Bot creates below the root whose controlled
 * turn begins past the rollout horizon (ADR 0015): the search stops drawing
 * it, so the `pass` line stops paying the activation's cost for a turn no leaf
 * plays (issue #11368). The blade entry is the Mindslaver keep twin; this file
 * names the mechanism.
 */

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import type { EffectOp } from "../../../cards/types";
import { buildBladeState } from "../blade";
import { seatPlayerId } from "../blade/matcher";
import { runBladeScenario } from "../blade/runner";
import { DEFAULT_EVAL_WEIGHTS } from "../evalWeights";
import { cloneGameState } from "../../clone";
import { enumerateMoves, type Move } from "../../moves";
import { makeRng } from "../../rng";
import {
    applyMoveInSearch,
    isPastHorizonTurnControl,
    rollout,
    rootHorizonTracker,
} from "../../search";
import type { GameState } from "../../state";
import { scriptControlsNextTurn } from "../turnControlScript";
import { positionNamed } from "../blade/__tests__/mechanismBoards.helper";

const KEEPS =
    "turn control: keeps Mindslaver when the opponent's next turn holds nothing to take";

function keepState(): GameState {
    const entry = positionNamed(KEEPS);
    if (!entry) throw new Error(`No blade entry "${KEEPS}"`);
    return buildBladeState(entry);
}

function activationOf(state: GameState, botId: string, opp: string): Move {
    const move = enumerateMoves(state, botId).find(
        (m) =>
            m.kind === "activate-ability" &&
            JSON.stringify(m).includes(`"${opp}"`)
    );
    if (!move) throw new Error("no Mindslaver activation at the opponent");
    return move;
}

describe("a Turn Control script", () => {
    const script = getCardByName("Mindslaver").activatedAbilities?.[0]
        ?.effects as EffectOp[];

    it("is read at the top level and under a nesting construct", () => {
        expect(scriptControlsNextTurn(script)).toBe(true);
        const nested: EffectOp[] = [
            {
                op: "if",
                condition: { kind: "always" },
                then: script,
            } as unknown as EffectOp,
        ];
        expect(scriptControlsNextTurn(nested)).toBe(true);
        const draw = { op: "draw", player: "controller", amount: 1 };
        expect(scriptControlsNextTurn([draw as EffectOp])).toBe(false);
    });
});

describe("the Turn Control whose turn lies past the horizon", () => {
    it("stays open in the root's own turn with the Bot active", () => {
        const state = keepState();
        const me = seatPlayerId(state, "me");
        const opp = seatPlayerId(state, "opp");
        const move = activationOf(state, me, opp);
        expect(isPastHorizonTurnControl(state, me, me, move, state.turn)).toBe(
            false
        );
    });

    it("is dropped in any later turn, and in a root turn the opponent holds, for the bot only", () => {
        const state = keepState();
        const me = seatPlayerId(state, "me");
        const opp = seatPlayerId(state, "opp");
        const move = activationOf(state, me, opp);
        // The opponent's turn after the root: the activation controls the
        // opponent's NEXT turn, the one after the Bot's next precombat main.
        expect(
            isPastHorizonTurnControl(state, me, me, move, state.turn - 1)
        ).toBe(true);
        // A root on the opponent's turn: the same reading.
        const oppTurn = cloneGameState(state);
        oppTurn.activePlayerId = opp;
        expect(
            isPastHorizonTurnControl(oppTurn, me, me, move, oppTurn.turn)
        ).toBe(true);
        // The opponent's moves are never this prune's.
        expect(
            isPastHorizonTurnControl(state, me, opp, move, state.turn - 1)
        ).toBe(false);
    });

    it("is never spent by a rollout of the line that keeps it", () => {
        const state = keepState();
        const me = seatPlayerId(state, "me");
        const mindslaver = getCardByName("Mindslaver").id;
        for (let seed = 0; seed < 20; seed++) {
            const world = cloneGameState(state);
            const horizon = rootHorizonTracker(world.turn);
            applyMoveInSearch(world, me, { kind: "pass" });
            rollout(
                world,
                me,
                makeRng(seed),
                DEFAULT_EVAL_WEIGHTS,
                undefined,
                undefined,
                horizon
            );
            const seat = world.players.find((p) => p.id === me)!;
            expect(seat.graveyard.map((c) => c.card.id)).not.toContain(
                mindslaver
            );
        }
    });

    it("leaves the keep twin decided by the mean reward on the seed that activated", () => {
        const entry = positionNamed(KEEPS);
        if (!entry) throw new Error(`No blade entry "${KEEPS}"`);
        // Seed 5 of the robustness audit's wide list activated on
        // `material-tiebreak` before issue #11368.
        const result = runBladeScenario({ ...entry, seeds: [5] });
        expect(result.ok, result.failureMessage).toBe(true);
        expect(result.seeds[0].mechanism).toBe("mean-reward");
    });
});
