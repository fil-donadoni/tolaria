// The 1-ply policy probe of a RESPONSE (issue #10992): a cast or an
// activation announced on top of an item it did not cause.
//
// Two readings, each pinned here against the real engine (boards built from
// a name-based spec and walked forward by the blade setup steps):
//
//  1. CR 117.4 — the `pass` leaf beside a response has the item under it
//     resolved (the other seat's pass was banked, so the round completes), so
//     the response's leaf resolves that same item (`passResolvedItemId`).
//     Left unresolved, a flash creature cast in response to an opponent's
//     creature spell read as if that creature never arrived, and the greedy
//     rollout policy flashed it in on the spell.
//  2. CR 603.3d — the triggers the response's own resolution puts on the
//     stack, and their target announcements, are what the response did: the
//     probe settles them down to the response's depth, never below. Stopped
//     at the announcement, a counter-target-ability ETB never chose its
//     target and the ability it would counter was never countered.

import { describe, expect, it } from "vitest";
import type { GameState } from "../../state";
import { cloneGameState } from "../../clone";
import { enumerateMoves, type Move } from "../../moves";
import { makeRng } from "../../rng";
import {
    applyMoveInSearch,
    passResolvedItemId,
    policyProbeState,
    selectRolloutMove,
} from "../../search";
import type { ScenarioSpec } from "../../../debugScenarioSpec";
import { buildPositionFromSpec } from "../blade/build";
import { buildBladeState } from "../blade/runner";
import { findBladeScenario } from "../blade/registry";
import type { BladeSetupStep } from "../blade/types";
import { DEFAULT_EVAL_WEIGHTS } from "../evalWeights";
import { getCardByName } from "../../../cards";

/** The position the issue was observed in, reduced: the opponent's
 *  Floodpits Drowner on the stack (its tap-and-stun ETB has not triggered
 *  yet), the bot holding Tishana's Tidebinder and the three Islands it
 *  costs. */
const DROWNER_ON_THE_STACK: { spec: ScenarioSpec; setup: BladeSetupStep[] } = {
    spec: {
        cards: [
            { name: "Floodpits Drowner", owner: "opp", zone: "hand" },
            {
                name: "Island",
                owner: "opp",
                zone: "battlefield",
                count: 2,
            },
            { name: "Grizzly Bears", owner: "me", zone: "battlefield" },
            { name: "Tishana's Tidebinder", owner: "me", zone: "hand" },
            {
                name: "Island",
                owner: "me",
                zone: "battlefield",
                count: 3,
            },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 5,
        landCount: 0,
        libraryCount: 20,
        activePlayer: "opp",
        priority: "opp",
    },
    setup: [{ kind: "cast", card: "Floodpits Drowner", by: "opp" }],
};

function idOf(name: string): string {
    const card = getCardByName(name);
    if (!card) throw new Error(`unknown card ${name}`);
    return card.id;
}

function botOf(state: GameState): string {
    return state.players[0].id;
}

function castOf(state: GameState, pid: string, name: string): Move {
    const id = idOf(name);
    const move = enumerateMoves(state, pid).find(
        (m) =>
            m.kind === "cast-spell" &&
            [...state.players.flatMap((p) => p.hand)].some(
                (c) => c.id === m.cardInstanceId && c.card.id === id
            )
    );
    if (!move) throw new Error(`no cast of ${name} in this position`);
    return move;
}

/** The response's leaf exactly as the rollout policy reads it. */
function responseLeaf(state: GameState, pid: string, move: Move): GameState {
    const probe = cloneGameState(state);
    applyMoveInSearch(probe, pid, move);
    return policyProbeState(
        probe,
        move,
        DEFAULT_EVAL_WEIGHTS,
        pid,
        false,
        undefined,
        passResolvedItemId(state, pid)
    );
}

function onBattlefield(state: GameState, name: string): boolean {
    const id = idOf(name);
    return state.players.some((p) =>
        p.battlefield.some((c) => c.card.id === id)
    );
}

describe("response probe (issue #10992)", () => {
    it("CR 117.4 — a response's leaf resolves the creature spell the pass beside it resolves", () => {
        const state = buildPositionFromSpec(
            DROWNER_ON_THE_STACK.spec,
            DROWNER_ON_THE_STACK.setup,
            "drowner on the stack"
        );
        const me = botOf(state);
        // The bot's pass completes the round: the Drowner is what it resolves.
        expect(passResolvedItemId(state, me)).toBe(state.stack[0].id);

        const leaf = responseLeaf(
            state,
            me,
            castOf(state, me, "Tishana's Tidebinder")
        );
        expect(onBattlefield(leaf, "Tishana's Tidebinder")).toBe(true);
        expect(onBattlefield(leaf, "Floodpits Drowner")).toBe(true);
    });

    it("CR 117.4 — the rollout policy holds the counter-ability flash creature while only the creature spell is on the stack", () => {
        const state = buildPositionFromSpec(
            DROWNER_ON_THE_STACK.spec,
            DROWNER_ON_THE_STACK.setup,
            "drowner on the stack"
        );
        const me = botOf(state);
        const moves = enumerateMoves(state, me);
        expect(moves.map((m) => m.kind).sort()).toEqual(["cast-spell", "pass"]);
        const picked = selectRolloutMove(state, me, me, moves, makeRng(1));
        expect(picked.kind).toBe("pass");
    });

    it("CR 603.3d — a response's leaf settles its own ETB trigger's target, countering the trigger beneath", () => {
        const scenario = findBladeScenario(
            "counter-ability ETB: flashes the creature in to answer the creature's ETB trigger"
        );
        if (!scenario) throw new Error("blade entry renamed");
        const state = buildBladeState(scenario);
        const me = botOf(state);
        // The destroy trigger is the only item, aimed at the bot's Craw Wurm.
        expect(state.stack).toHaveLength(1);
        expect(state.stack[0].triggeredAbilityId).toBeDefined();

        const leaf = responseLeaf(
            state,
            me,
            castOf(state, me, "Tishana's Tidebinder")
        );
        expect(leaf.pendingTarget).toBeUndefined();
        expect(leaf.stack).toHaveLength(0);
        expect(onBattlefield(leaf, "Craw Wurm")).toBe(true);
        expect(onBattlefield(leaf, "Tishana's Tidebinder")).toBe(true);
    });

    it("CR 117.4 — a pass that begins the round resolves nothing, so the response's leaf leaves the item under it", () => {
        const state = buildPositionFromSpec(
            DROWNER_ON_THE_STACK.spec,
            DROWNER_ON_THE_STACK.setup,
            "drowner on the stack"
        );
        const me = botOf(state);
        // The same window with the round restarted: the bot's pass would hand
        // priority on and resolve nothing.
        state.passCount = 0;
        expect(passResolvedItemId(state, me)).toBeUndefined();

        const leaf = responseLeaf(
            state,
            me,
            castOf(state, me, "Tishana's Tidebinder")
        );
        expect(onBattlefield(leaf, "Tishana's Tidebinder")).toBe(true);
        expect(onBattlefield(leaf, "Floodpits Drowner")).toBe(false);
        expect(leaf.stack.map((i) => i.card.id)).toEqual([
            idOf("Floodpits Drowner"),
        ]);
    });
});
