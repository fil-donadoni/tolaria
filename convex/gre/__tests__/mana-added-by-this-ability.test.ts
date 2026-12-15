// CR 603.4 — "if you haven't added mana with this ability this turn" is an
// intervening if over MANA ADDED, never over triggerings: a resolution that
// adds no mana (no Islands to count, or the "may" declined) leaves the turn's
// use unspent, so the ability fires again in the second main phase. Driven
// through Carpet of Flowers' expanded ability (the registry definition).

import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    submitChoice,
} from "../../cards/__tests__/setup.helper";
import type { CardInstanceState, GameState } from "../state";
import { processPendingActionTriggers, resolveTopOfStack } from "../state";
import { applyMayPaySubmit } from "../pendingChoiceSubmit";
import { advancePhase } from "../phases";
import { compactState, expandState } from "../serialize";
import type { Phase } from "../types";

const CARPET_ID = "93abb48a-85f2-432d-8602-0a1d17fbb409";
// A basic Island (the registry's printing).
const ISLAND_ID = "90a57c0e-fa61-45ef-955d-d296403967d5";

function island(id: string): CardInstanceState {
    return makeInstance(ISLAND_ID, {
        id,
        controllerId: "p2",
        ownerId: "p2",
    });
}

function setup(opponentIslands: number): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(CARPET_ID, {
                        id: "carpet",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2", {
                battlefield: Array.from({ length: opponentIslands }, (_, i) =>
                    island(`island-${i}`)
                ),
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

/** The main phase begins: its PHASE_BEGIN goes through the trigger scan. */
function beginPhase(state: GameState, phase: Phase): void {
    state.phase = phase;
    state.pendingEvents = [
        { type: "PHASE_BEGIN", phase, activePlayerId: state.activePlayerId },
    ];
    processPendingActionTriggers(state);
}

/** Resolves the top trigger, answering the "may" with `accept` and the
 *  colour with the first option offered. */
function resolveAnswering(state: GameState, accept: boolean): void {
    resolveTopOfStack(state);
    for (let guard = 0; guard < 4; guard++) {
        const head = state.pendingChoices?.[0];
        if (head === undefined) return;
        if (head.kind === "may-pay")
            applyMayPaySubmit(state, { playerId: head.playerId, accept });
        else submitChoice(state, [head.options![0]!.id]);
    }
}

const poolTotal = (state: GameState) =>
    Object.values(state.players[0].manaPool).reduce<number>(
        (sum, n) => sum + (typeof n === "number" ? n : 0),
        0
    );

describe("if you haven't added mana with this ability this turn (CR 603.4)", () => {
    it("a first main phase with no Islands adds nothing, so the second main phase fires", () => {
        const state = setup(0);
        beginPhase(state, "PRECOMBAT_MAIN");
        expect(state.stack).toHaveLength(1);
        resolveAnswering(state, true);
        expect(poolTotal(state)).toBe(0);

        state.players[1].battlefield.push(island("island-late"));
        beginPhase(state, "POSTCOMBAT_MAIN");
        expect(state.stack).toHaveLength(1);
        resolveAnswering(state, true);
        expect(poolTotal(state)).toBe(1);
    });

    it("a declined may adds nothing, so the second main phase fires", () => {
        const state = setup(2);
        beginPhase(state, "PRECOMBAT_MAIN");
        resolveAnswering(state, false);
        expect(poolTotal(state)).toBe(0);

        beginPhase(state, "POSTCOMBAT_MAIN");
        expect(state.stack).toHaveLength(1);
        resolveAnswering(state, true);
        expect(poolTotal(state)).toBe(2);
    });

    it("once mana was added the second main phase does not fire, and the next turn does", () => {
        const state = setup(2);
        beginPhase(state, "PRECOMBAT_MAIN");
        resolveAnswering(state, true);
        expect(poolTotal(state)).toBe(2);

        beginPhase(state, "POSTCOMBAT_MAIN");
        expect(state.stack).toHaveLength(0);

        state.phase = "CLEANUP";
        advancePhase(state);
        state.activePlayerId = "p1";
        beginPhase(state, "PRECOMBAT_MAIN");
        expect(state.stack).toHaveLength(1);
    });

    it("re-checks as it resolves: a trigger already on the stack after mana was added does nothing", () => {
        const state = setup(2);
        beginPhase(state, "PRECOMBAT_MAIN");
        beginPhase(state, "PRECOMBAT_MAIN");
        expect(state.stack).toHaveLength(2);
        resolveAnswering(state, true);
        expect(poolTotal(state)).toBe(2);
        resolveAnswering(state, true);
        expect(state.stack).toHaveLength(0);
        expect(poolTotal(state)).toBe(2);
    });

    it("survives the serialization round-trip — a save/load does not refund the use", () => {
        const state = setup(2);
        beginPhase(state, "PRECOMBAT_MAIN");
        resolveAnswering(state, true);
        const restored = expandState(compactState(state));
        beginPhase(restored, "POSTCOMBAT_MAIN");
        expect(restored.stack).toHaveLength(0);
    });
});
