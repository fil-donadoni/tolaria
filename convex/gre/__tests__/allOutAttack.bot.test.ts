// The Bot's attacker enumeration on a wide board (CR 508.1a): the active
// player may declare any set of eligible creatures, but the power set is
// capped at MAX_COMBINATIONS. Past the cap the all-out declaration must still
// be offered — a board of tokens made by a repeat loop is lethal only when
// every token swings.

import { describe, it, expect } from "vitest";
import { enumerateAttackerMoves, MAX_COMBINATIONS } from "../moves";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { GameState } from "../state";
import { getDefinition } from "../../cards/index";

const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

function boardOf(count: number): GameState {
    const battlefield = Array.from({ length: count }, (_, i) =>
        makeInstance(grizzlyBears().id, {
            id: `bear${i}`,
            controllerId: "p1",
            ownerId: "p1",
            isSummoningSick: false,
        })
    );
    return makeState({
        phase: "DECLARE_ATTACKERS",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [makePlayer("p1", { battlefield }), makePlayer("p2")],
        combat: {
            attackerIds: [],
            confirmed: false,
            blockerAssignments: {},
            blockersConfirmed: false,
        },
    });
}

function sizes(state: GameState): number[] {
    return enumerateAttackerMoves(state, state.players[0]).map((m) =>
        m.kind === "declare-attackers" ? m.attackerIds.length : -1
    );
}

describe("all-out attack past the enumeration cap (CR 508.1a)", () => {
    it("offers every eligible creature at once on a board wider than the cap", () => {
        const wide = 21;
        expect(2 ** wide).toBeGreaterThan(MAX_COMBINATIONS);
        const offered = sizes(boardOf(wide));
        expect(offered.filter((n) => n === wide)).toHaveLength(1);
    });

    it("adds nothing when the power set is complete", () => {
        const offered = sizes(boardOf(3));
        expect(offered).toHaveLength(8);
        expect(offered.filter((n) => n === 3)).toHaveLength(1);
    });
});
