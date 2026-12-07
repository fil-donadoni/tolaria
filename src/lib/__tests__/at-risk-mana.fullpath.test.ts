// Full path for the floating-mana refusal (CR 500.5): engine state with mana in
// the pool → `projectPublicState` → the client auto-pass gate and the list the
// confirmation dialog reads. The client sees only the projection, so a
// projection dropping the pool or a unit's lifetime would show here.
import { describe, expect, it } from "vitest";
import { projectPublicState } from "@convex/gameProjections";
import { makePlayer, makeState } from "@convex/cards/__tests__/setup.helper";
import { atRiskMana } from "@convex/gre/atRiskMana";
import type { GameState } from "@convex/gre/state";
import { DEFAULT_SKIP_PREFS } from "@convex/phaseStopPrefs";
import type { Player } from "~/types/game";
import { shouldAutoPass } from "~/lib/skip-phase-prefs";

function clientView(state: GameState) {
    const view = projectPublicState(state, 1, "p1");
    const me = view.players.find((p) => p.id === "p1") as unknown as Player;
    const autoPass = shouldAutoPass(
        {
            playerId: "p1",
            activePlayerId: view.activePlayerId,
            priorityPlayerId: view.priorityPlayerId,
            phase: view.phase,
            stackCount: view.stack.length,
            manaHolder: me,
        },
        DEFAULT_SKIP_PREFS,
        true
    );
    return { autoPass, listed: atRiskMana(me, state.phase) };
}

function inPhase(phase: GameState["phase"]): GameState {
    return makeState({
        players: [makePlayer("p1"), makePlayer("p2")],
        phase,
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

describe("floating mana reaches the client gate (CR 500.5)", () => {
    it("refuses the auto-pass and lists the mana", () => {
        const state = inPhase("UPKEEP");
        expect(clientView(state)).toEqual({ autoPass: true, listed: [] });
        state.players[0].manaPool.B = 3;
        expect(clientView(state)).toEqual({
            autoPass: false,
            listed: [{ color: "B", amount: 3 }],
        });
    });

    // CR 702.189a — the lifetime must survive the projection.
    it("lets mana lasting until end of combat be passed over inside combat", () => {
        const state = inPhase("COMBAT_DAMAGE");
        state.players[0].restrictedMana = [
            { color: "R", amount: 2, persistsUntil: "end-of-combat" },
        ];
        expect(clientView(state)).toEqual({ autoPass: true, listed: [] });
    });
});
