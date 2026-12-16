// The `self-dealt-damage-to-opponent-this-turn` trigger condition (ADR 0182 §3):
// "At the beginning of each end step, if this creature dealt damage to an
// opponent this turn, put a +1/+1 counter on it" — Whirling Dervish.
//
// CR 603.4 — an intervening "if": checked as the trigger event occurs and again
// as the ability resolves. It reads the source's own turn-scoped
// `dealtDamageToOpponentThisTurn` flag (CR 120.3). Every case drives the
// card's EXPANDED ability through the real trigger scan and the real stack
// resolution.

import { describe, expect, it } from "vitest";
import { resolveTopOfStack, type GameState } from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { getCardByName } from "../index";
import type { GameEvent } from "../types";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

const END_STEP: GameEvent = {
    type: "PHASE_BEGIN",
    phase: "END_STEP",
    activePlayerId: "p1",
};

/** p1's end step, with p1's and p2's Whirling Dervish each having dealt (or
 *  not) damage to an opponent this turn. */
function board(mine: boolean, theirs: boolean): GameState {
    const dervish = (id: string, owner: string, dealt: boolean) =>
        makeInstance(getCardByName("Whirling Dervish")!.id, {
            id,
            controllerId: owner,
            ownerId: owner,
            dealtDamageToOpponentThisTurn: dealt ? true : undefined,
        });
    return makeState({
        phase: "END_STEP",
        activePlayerId: "p1",
        players: [
            makePlayer("p1", { battlefield: [dervish("mine", "p1", mine)] }),
            makePlayer("p2", {
                battlefield: [dervish("theirs", "p2", theirs)],
            }),
        ],
    });
}

const fired = (state: GameState) =>
    collectTriggers(state, [END_STEP]).map((item) => item.triggerSourceId);

/** Every firing put on the stack and resolved; each source's +1/+1 counters. */
function countersAfter(state: GameState, between?: () => void) {
    state.stack.push(...collectTriggers(state, [END_STEP]));
    between?.();
    while (state.stack.length > 0) resolveTopOfStack(state);
    const counters = (id: string) =>
        state.players.flatMap((p) => p.battlefield).find((c) => c.id === id)!
            .counters?.["+1/+1"] ?? 0;
    return { mine: counters("mine"), theirs: counters("theirs") };
}

describe("self-dealt-damage-to-opponent-this-turn condition at the end step (CR 603.4)", () => {
    it("does not trigger for a creature that dealt no damage to an opponent", () => {
        expect(fired(board(false, false))).toEqual([]);
        expect(countersAfter(board(false, false))).toEqual({
            mine: 0,
            theirs: 0,
        });
    });

    it("triggers for the creature that dealt damage and resolves (CR 120.3)", () => {
        expect(fired(board(true, false))).toEqual(["mine"]);
        expect(countersAfter(board(true, false))).toEqual({
            mine: 1,
            theirs: 0,
        });
    });

    it("each end step: the opponent's creature triggers on my end step too", () => {
        expect(fired(board(false, true))).toEqual(["theirs"]);
        expect(countersAfter(board(true, true))).toEqual({
            mine: 1,
            theirs: 1,
        });
    });

    it("checks the flag again as the ability resolves", () => {
        // The flag only goes false → true within a turn, so no game clears it
        // between the trigger and its resolution: clearing it by hand is what
        // tells a re-check from a firing-time test alone.
        const state = board(true, true);
        const mine = state.players[0]!.battlefield[0]!;
        expect(
            countersAfter(state, () => {
                mine.dealtDamageToOpponentThisTurn = undefined;
            })
        ).toEqual({ mine: 0, theirs: 1 });
    });
});
