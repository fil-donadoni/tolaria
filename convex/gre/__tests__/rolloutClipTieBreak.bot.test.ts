// The rollout's greedy pick past the reward clip (ADR 0176): when the Bot is
// the mover, a move tied with the decline on the clipped reward but valued
// below it (unclipped) leaves the draw. Ties among moves that lose nothing,
// and every opponent tie, stay a coin flip.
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
const TEMPLE = getCardByName("Abandoned Air Temple").id;
const PLAINS = getCardByName("Plains").id;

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
function farAhead(
    owner: "p1" | "p2",
    extra: CardInstanceState[] = []
): GameState {
    const board = [
        perm(OUTLET, "outlet", owner),
        perm(BEARS, "bears", owner),
        ...extra,
    ];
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

    it("a tie between the decline and a gain stays a coin flip", () => {
        // A land whose instant-speed ability puts a +1/+1 counter on each
        // creature, and four Plains to pay for it: a gain the clip hides, not a
        // loss, so it keeps sharing the draw with `pass`.
        const lands = [
            perm(TEMPLE, "temple", "p1"),
            ...[1, 2, 3, 4].map((n) => perm(PLAINS, `plains${n}`, "p1")),
        ];
        const state = farAhead("p1", lands);
        const pump = enumerateMoves(state, "p1").find(
            (m) =>
                m.kind === "activate-ability" &&
                m.cardInstanceId === "temple" &&
                m.abilityId === "abandoned-air-temple-counters"
        );
        expect(pump).toBeDefined();
        const pass: Move = { kind: "pass" };
        const pumped = read(state, "p1", pump!);
        const kept = read(state, "p1", pass);
        expect(pumped.reward).toBe(kept.reward);
        expect(pumped.value).toBeGreaterThan(kept.value);
        expect(
            selectRolloutMove(state, "p1", "p1", [pass, pump!], () => 0)
        ).toEqual(pass);
    });
});
