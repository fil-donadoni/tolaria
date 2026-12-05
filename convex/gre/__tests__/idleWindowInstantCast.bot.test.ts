/**
 * The rollout's idle-window Instant guard (issue #10371): an Instant cast from
 * hand at a permanent, with nothing on the stack to answer and no declared
 * attack to answer into, is read by the rollout default policy as discouraged — the guardrail
 * penalty in the greedy pick, out of the random draw's pool. Without it the
 * `pass` edge of a held removal backs up as the same removal spent at the
 * next idle window, so "hold" never reads above "cast now".
 */
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import type { TargetSelection } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { DEFAULT_EVAL_WEIGHTS } from "../ai/evalWeights";
import { enumerateMoves, type Move } from "../moves";
import { isIdleWindowInstantCast, selectRolloutMove } from "../search";
import type { GameState } from "../state";

const BOLT = getCardByName("Lightning Bolt").id; // {R} instant
const PRIEST = getCardByName("Containment Priest").id; // {1}{W} flash creature
const BEARS = getCardByName("Grizzly Bears").id;
const MOUNTAIN = getCardByName("Mountain").id;

function inHand(cardId: string, id: string) {
    return makeInstance(cardId, {
        controllerId: "p1",
        ownerId: "p1",
        id,
        zone: "hand",
    });
}

function oppBears() {
    return makeInstance(BEARS, {
        controllerId: "p2",
        ownerId: "p2",
        id: "bears",
        isSummoningSick: false,
    });
}

/** p1 holds priority in `phase` of the turn of `active`, stack empty. */
function window(
    phase: GameState["phase"],
    active: "p1" | "p2",
    extra: Partial<GameState> = {}
): GameState {
    return makeState({
        phase,
        activePlayerId: active,
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", {
                hand: [inHand(BOLT, "bolt"), inHand(PRIEST, "priest")],
            }),
            makePlayer("p2", { battlefield: [oppBears()] }),
        ],
        ...extra,
    });
}

const BOLT_BEARS: Move = {
    kind: "cast-spell",
    cardInstanceId: "bolt",
    targets: [{ type: "permanent", id: "bears" }],
} as Move;
const BOLT_FACE: Move = {
    kind: "cast-spell",
    cardInstanceId: "bolt",
    targets: [{ type: "player", id: "p2" }],
} as Move;
const PRIEST_CAST: Move = {
    kind: "cast-spell",
    cardInstanceId: "priest",
    targets: [] as TargetSelection[],
} as Move;

describe("isIdleWindowInstantCast — the rollout's idle-window guard (issue #10371)", () => {
    it("reads an Instant cast in the opponent's upkeep, stack empty, as idle", () => {
        expect(
            isIdleWindowInstantCast(window("UPKEEP", "p2"), "p1", BOLT_BEARS)
        ).toBe(true);
    });

    it("reads an Instant cast in the mover's own main phase as idle", () => {
        expect(
            isIdleWindowInstantCast(
                window("PRECOMBAT_MAIN", "p1"),
                "p1",
                BOLT_BEARS
            )
        ).toBe(true);
    });

    it("reads a declare-attackers step with NO attackers as idle", () => {
        const state = window("DECLARE_ATTACKERS", "p1", {
            combat: {
                attackerIds: [],
                confirmed: true,
                blockerAssignments: {},
                blockersConfirmed: false,
            },
        } as Partial<GameState>);
        expect(isIdleWindowInstantCast(state, "p1", BOLT_BEARS)).toBe(true);
    });

    it("does NOT read a cast in response to a stack item as idle", () => {
        const state = window("PRECOMBAT_MAIN", "p2");
        pushSpell(state, BEARS, "p2");
        expect(isIdleWindowInstantCast(state, "p1", BOLT_BEARS)).toBe(false);
    });

    it("does NOT read a cast into a declared attack as idle", () => {
        const state = window("DECLARE_ATTACKERS", "p2", {
            combat: {
                attackerIds: ["bears"],
                confirmed: true,
                blockerAssignments: {},
                blockersConfirmed: false,
            },
        } as Partial<GameState>);
        expect(isIdleWindowInstantCast(state, "p1", BOLT_BEARS)).toBe(false);
    });

    // An instant aimed at a player does the same thing in any window:
    // holding it buys no later choice of target, and guarding it would keep
    // it out of nearly every playout (a draw instant would never be cast).
    it("does NOT read an Instant aimed at a player as idle", () => {
        expect(
            isIdleWindowInstantCast(window("END_STEP", "p2"), "p1", BOLT_FACE)
        ).toBe(false);
    });

    it("does NOT read a Flash permanent as an Instant", () => {
        expect(
            isIdleWindowInstantCast(window("END_STEP", "p2"), "p1", PRIEST_CAST)
        ).toBe(false);
    });

    it("does NOT read a non-cast move", () => {
        expect(
            isIdleWindowInstantCast(window("UPKEEP", "p2"), "p1", {
                kind: "pass",
            })
        ).toBe(false);
    });
});

/** The opponent's upkeep, stack empty: the Bot (p1) holds Lightning Bolt and
 *  the untapped Mountain that pays for it, the opponent has a Grizzly Bears. */
function upkeepWithBolt(): GameState {
    return makeState({
        phase: "UPKEEP",
        turn: 4,
        activePlayerId: "p2",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", {
                hand: [inHand(BOLT, "bolt")],
                battlefield: [
                    makeInstance(MOUNTAIN, {
                        controllerId: "p1",
                        ownerId: "p1",
                        id: "mountain",
                    }),
                ],
            }),
            makePlayer("p2", { battlefield: [oppBears()] }),
        ],
    });
}

/** The greedy pick between `pass` and Bolt on the Bears. The penalty is set
 *  far above any reward gap, so whether the guard is read decides the pick
 *  alone; `rng` 0 takes the first of a tie. */
function greedyUpkeepPick(guard: number): Move {
    const state = upkeepWithBolt();
    const moves = enumerateMoves(state, "p1").filter(
        (m) =>
            m.kind === "pass" ||
            (m.kind === "cast-spell" &&
                m.cardInstanceId === "bolt" &&
                m.targets?.some((t) => "id" in t && t.id === "bears"))
    );
    expect(moves.map((m) => m.kind).sort()).toEqual(["cast-spell", "pass"]);
    return selectRolloutMove(state, "p1", "p1", moves, () => 0, {
        ...DEFAULT_EVAL_WEIGHTS,
        rolloutGuardrailPenalty: 10,
        rolloutIdleCastGuard: guard,
    });
}

describe("selectRolloutMove — reads the idle-window guard (issue #10371)", () => {
    it("casts Bolt at the Bears in the opponent's upkeep with the guard off", () => {
        expect(greedyUpkeepPick(0).kind).toBe("cast-spell");
    });

    it("holds Bolt in the same window with the guard on", () => {
        expect(greedyUpkeepPick(1).kind).toBe("pass");
    });
});
