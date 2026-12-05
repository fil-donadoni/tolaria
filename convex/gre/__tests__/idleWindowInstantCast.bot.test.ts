/**
 * The rollout's idle-window Instant guard (issue #10371): an Instant cast from
 * hand with nothing on the stack to answer and no declared attack to answer
 * into is read by the rollout default policy as discouraged — the guardrail
 * penalty in the greedy pick, out of the random draw's pool. Without it the
 * `pass` edge of a held removal backs up as the same removal spent at the
 * next idle window, so "hold" never reads above "cast now".
 */
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import type { Move } from "../moves";
import { isIdleWindowInstantCast } from "../search";
import type { GameState } from "../state";

const BOLT = getCardByName("Lightning Bolt").id; // {R} instant
const PRIEST = getCardByName("Containment Priest").id; // {1}{W} flash creature
const BEARS = getCardByName("Grizzly Bears").id;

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
const PRIEST_CAST: Move = {
    kind: "cast-spell",
    cardInstanceId: "priest",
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
