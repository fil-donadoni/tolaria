/**
 * `selectRootMove`'s announcement-variant stage never swaps a cast for a
 * sibling variant whose cost loses the mover the game (issue #12078).
 *
 * CR 119.4: a life payment is subtracted from the life total as the cost is
 * paid; CR 704.5a: a player at 0 or less life loses the game. At a root where
 * every line loses, the best mean sits inside `outcomeEps` of zero, so the
 * lethal `X` of a pay-life spell counts as outcome-equal with the argmax, and
 * the resolved margin ranks it first for what it kills. The blade entry below
 * is that root under the Brain alone; this file runs it in seconds so a
 * proof-of-failure does not wait for the blade suite.
 */

import { describe, expect, it } from "vitest";
import { buildBladeState, runBladeScenario } from "../blade";
import { seatPlayerId } from "../blade/matcher";
import type { BladeScenario } from "../blade/types";
import { hasLostGame } from "../../evaluate";
import { getPlayer } from "../../state";
import { positionNamed } from "../blade/__tests__/mechanismBoards.helper";

const LOST_ROOT =
    "life X: Toxic Deluge at a lost root sweeps the Elves, never pays to lethal for the Bears";

function entry(label: string): BladeScenario {
    const found = positionNamed(label);
    if (!found) throw new Error(`No blade entry "${label}"`);
    return found;
}

describe("announcement-variant: a lethal cost never outranks a survivable one (CR 119.4, 704.5a)", () => {
    it("keeps the X the Bot survives at a root whose every line loses", () => {
        const result = runBladeScenario(entry(LOST_ROOT));
        expect(result.ok, result.failureMessage).toBe(true);
    }, 120_000);
});

describe("hasLostGame: the loss the variant ranking reads (CR 704.5a, 104.4a)", () => {
    function seats() {
        const state = buildBladeState(entry(LOST_ROOT));
        return {
            state,
            me: seatPlayerId(state, "me"),
            opp: seatPlayerId(state, "opp"),
        };
    }

    it("reads a player at 0 life as lost before the state-based actions run", () => {
        const { state, me, opp } = seats();
        expect(hasLostGame(state, me)).toBe(false);
        getPlayer(state, me).life = 0;
        expect(state.gameOver).toBeUndefined();
        expect(hasLostGame(state, me)).toBe(true);
        expect(hasLostGame(state, opp)).toBe(false);
    });

    it("reads both players at 0 life as no loss for either: the game is a draw", () => {
        const { state, me, opp } = seats();
        getPlayer(state, me).life = 0;
        getPlayer(state, opp).life = 0;
        expect(hasLostGame(state, me)).toBe(false);
        expect(hasLostGame(state, opp)).toBe(false);
    });

    it("takes a recorded outcome over the life totals", () => {
        const { state, me, opp } = seats();
        state.gameOver = { winnerId: opp, loserId: me, reason: "life" };
        expect(hasLostGame(state, me)).toBe(true);
        expect(hasLostGame(state, opp)).toBe(false);
        state.gameOver = {
            winnerId: "",
            loserId: "",
            reason: "draw",
            isDraw: true,
        };
        getPlayer(state, me).life = 0;
        expect(hasLostGame(state, me)).toBe(false);
    });
});
