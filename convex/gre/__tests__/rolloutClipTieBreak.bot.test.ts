// The rollout's greedy pick past the reward clip (ADR 0176): a tie on the
// clipped reward is broken by the unclipped policy value when the Bot is the
// mover, and stays a coin flip for the opponent.
//
// The fixture is a SHAPE, never a name the code reads: a creature with
// "Sacrifice a creature: Regenerate this creature" and enough board to sit past
// `materialFull`. A shield bought with a creature nothing threatens is a body
// given up for nothing (CR 701.19a: the shield only replaces a destruction this
// turn), and a sacrifice is no destruction (CR 701.21a), so feeding the outlet
// never saves the creature from a forced sacrifice either.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { enumerateMoves, type Move } from "../moves";
import { policyValue, rewardFromValue, selectRolloutMove } from "../search";
import { applyMoveInSearch } from "../search";
import { cloneGameState } from "../clone";
import { DEFAULT_EVAL_WEIGHTS } from "../ai/evalWeights";
import type { CardInstanceState, GameState } from "../state";

const OUTLET = getCardByName("Devouring Strossus").id;
const BEARS = getCardByName("Grizzly Bears").id;
const BOLT = getCardByName("Lightning Bolt").id;

function perm(cardId: string, id: string, owner: string): CardInstanceState {
    return makeInstance(cardId, {
        controllerId: owner,
        ownerId: owner,
        id,
        isSummoningSick: false,
    });
}

/** `owner` holds the outlet and a spare body, the other seat nothing; `owner`
 *  is the active player with priority in the postcombat main, its own burn
 *  spell at the other player's face on the stack. A live stack lifts the
 *  windowed prune of a this-turn sacrifice (`isDeferrableTransientSacrifice`),
 *  so the two candidates meet on reward alone. */
function farAhead(owner: "p1" | "p2"): GameState {
    const board = [perm(OUTLET, "outlet", owner), perm(BEARS, "bears", owner)];
    const state = makeState({
        phase: "POSTCOMBAT_MAIN",
        activePlayerId: owner,
        priorityPlayerId: owner,
        players: [
            makePlayer("p1", { battlefield: owner === "p1" ? board : [] }),
            makePlayer("p2", { battlefield: owner === "p2" ? board : [] }),
        ],
    });
    const other = owner === "p1" ? "p2" : "p1";
    pushSpell(state, BOLT, owner, [{ type: "player", id: other }]);
    return state;
}

/** The outlet's activation paid with the spare body, then `pass`: the
 *  sacrifice FIRST, so a coin flip read with `() => 0` returns it. */
function candidates(state: GameState, pid: string): Move[] {
    const feed = enumerateMoves(state, pid).find(
        (m) =>
            m.kind === "activate-ability" &&
            m.cardInstanceId === "outlet" &&
            m.costPicks?.sacrificeIds?.[0] === "bears"
    );
    expect(feed).toBeDefined();
    return [feed!, { kind: "pass" }];
}

/** The mover's reward and unclipped value for `move`, as the policy reads it. */
function read(state: GameState, pid: string, move: Move) {
    const probe = cloneGameState(state);
    applyMoveInSearch(probe, pid, move);
    const value = policyValue(probe, "p1", move, DEFAULT_EVAL_WEIGHTS, pid);
    return { value, reward: rewardFromValue(value, DEFAULT_EVAL_WEIGHTS) };
}

describe("selectRolloutMove past the reward clip (CR 701.19a, ADR 0176)", () => {
    it("the Bot keeps its body instead of feeding an outlet on a reward tie", () => {
        const state = farAhead("p1");
        const [feed, pass] = candidates(state, "p1");
        const fed = read(state, "p1", feed);
        const kept = read(state, "p1", pass);
        // The premise: both sit on the clip, and only the value tells them apart.
        expect(fed.reward).toBe(kept.reward);
        expect(kept.value).toBeGreaterThan(fed.value);
        expect(
            selectRolloutMove(state, "p1", "p1", [feed, pass], () => 0)
        ).toEqual(pass);
    });

    it("the opponent's reward tie stays a coin flip", () => {
        const state = farAhead("p2");
        const [feed, pass] = candidates(state, "p2");
        const fed = read(state, "p2", feed);
        const kept = read(state, "p2", pass);
        expect(fed.reward).toBe(kept.reward);
        expect(kept.value).toBeLessThan(fed.value);
        expect(
            selectRolloutMove(state, "p2", "p1", [feed, pass], () => 0)
        ).toEqual(feed);
    });
});
