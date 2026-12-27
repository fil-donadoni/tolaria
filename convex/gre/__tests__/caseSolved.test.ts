// Case cards (CR 720) and the "solved" keyword ability (CR 702.169), issue
// #14349: the "To solve" trigger through the real end step, the solved
// designation, and the three kinds of ability a "Solved" line can hold, each
// read through its own engine seam. The synthetic Case is
// `cards/__tests__/caseSections.helper.ts`.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    CASE_BEAR_ID,
    CASE_DRAW_ID,
    CASE_ID,
    CASE_TRIGGER_ID,
} from "../../cards/__tests__/caseSections.helper";
import { TO_SOLVE_ABILITY_ID } from "../../cards/abilities/caseSections";
import { activateAbilityOnState } from "../../game";
import { projectPublicState } from "../../gameProjections";
import { getManaTapOptionsDetailed } from "../constants";
import { applyCopy } from "../copy";
import { refreshExpectedInput } from "../expectedInput";
import { getEffectivePower } from "../layers";
import { advancePhase } from "../phases";
import { checkStateBasedActions } from "../sba";
import {
    becomeSolvedOnCard,
    removePermanentTo,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";
import { collectTriggers } from "../triggers";

function board(
    opts: { solved?: boolean; gained?: number; active?: "p1" | "p2" } = {}
): GameState {
    const active = opts.active ?? "p1";
    const mk = (cardId: string, id: string, seq: number): CardInstanceState =>
        makeInstance(cardId, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            isSummoningSick: false,
            staticSeq: seq,
        });
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    mk(CASE_ID, "case", 1),
                    mk(CASE_BEAR_ID, "bear", 2),
                ],
            }),
            makePlayer("p2"),
        ],
        activePlayerId: active,
        priorityPlayerId: active,
        phase: "POSTCOMBAT_MAIN",
    });
    if (opts.gained !== undefined)
        state.lifeGainedThisTurn = { p1: opts.gained };
    if (opts.solved) becomeSolvedOnCard(state, perm(state, "case"));
    refreshExpectedInput(state);
    return state;
}

const perm = (state: GameState, id: string): CardInstanceState =>
    state.players[0].battlefield.find((c) => c.id === id)!;
const toSolveOnStack = (state: GameState) =>
    state.stack.filter((s) => s.triggeredAbilityId === TO_SOLVE_ABILITY_ID);

describe("To solve (CR 720.3a)", () => {
    it("at the beginning of your end step, the condition met, the Case becomes solved", () => {
        const state = board({ gained: 5 });
        advancePhase(state);
        expect(state.phase).toBe("END_STEP");
        expect(toSolveOnStack(state)).toHaveLength(1);
        expect(perm(state, "case").solved).toBeUndefined();
        resolveTopOfStack(state);
        expect(perm(state, "case").solved).toBe(true);
    });

    it("does not trigger when the condition is not met", () => {
        const state = board({ gained: 4 });
        advancePhase(state);
        expect(state.phase).toBe("END_STEP");
        expect(toSolveOnStack(state)).toHaveLength(0);
    });

    it("does not trigger at an opponent's end step", () => {
        const state = board({ gained: 5, active: "p2" });
        advancePhase(state);
        expect(state.phase).toBe("END_STEP");
        expect(toSolveOnStack(state)).toHaveLength(0);
    });

    it("does not trigger while this Case is already solved", () => {
        const state = board({ gained: 5, solved: true });
        advancePhase(state);
        expect(state.phase).toBe("END_STEP");
        expect(toSolveOnStack(state)).toHaveLength(0);
    });

    it("CR 603.4 — the condition is checked again on resolution", () => {
        const state = board({ gained: 5 });
        advancePhase(state);
        state.lifeGainedThisTurn = {};
        resolveTopOfStack(state);
        expect(perm(state, "case").solved).toBeUndefined();
    });
});

describe("the solved designation (CR 720.3b)", () => {
    it("stays through the turn and ends when the Case leaves the battlefield (CR 400.7)", () => {
        for (const zone of ["hand", "graveyard", "exile"] as const) {
            const state = board({ solved: true });
            expect(perm(state, "case").solved).toBe(true);
            removePermanentTo(state, "case", zone);
            const moved = state.players[0][zone].find((c) => c.id === "case")!;
            expect(moved.solved).toBeUndefined();
        }
        const state = board({ solved: true });
        while (state.activePlayerId === "p1") advancePhase(state);
        expect(perm(state, "case").solved).toBe(true);
    });

    it("is not a copiable value: a copy of a solved Case is not solved, a solved Case stays solved as a copy", () => {
        const state = board({ solved: true });
        const bear = perm(state, "bear");
        applyCopy(state, bear, perm(state, "case"));
        expect(bear.solved).toBeUndefined();
        const other = board({ solved: true });
        const solvedCase = perm(other, "case");
        applyCopy(other, solvedCase, perm(other, "bear"));
        expect(solvedCase.solved).toBe(true);
    });

    it("crosses the wire to both seats", () => {
        for (const viewer of ["p1", "p2"]) {
            const slim = projectPublicState(
                board({ solved: true }),
                1,
                viewer
            ).players[0].battlefield.find((c) => c.id === "case")!;
            expect(slim.solved).toBe(true);
        }
    });
});

describe("Solved — a static ability (CR 702.169b)", () => {
    it("applies as long as this Case is solved, on the wire too", () => {
        for (const solved of [false, true]) {
            const state = board({ solved });
            const power = solved ? 3 : 2;
            expect(getEffectivePower(state, perm(state, "bear"))).toBe(power);
            const wire = projectPublicState(state, 1, "p1");
            const slim = wire.players[0].battlefield.find(
                (c) => c.id === "bear"
            )!;
            expect(getEffectivePower(wire, slim)).toBe(power);
        }
    });

    it("CR 613.5 — a materialized grant is live the instant the Case becomes solved", () => {
        const state = board();
        checkStateBasedActions(state);
        expect(perm(state, "bear").staticAbilities).not.toContain("flying");
        becomeSolvedOnCard(state, perm(state, "case"));
        expect(perm(state, "bear").staticAbilities).toContain("flying");
    });
});

describe("Solved — a triggered ability (CR 702.169c)", () => {
    it("triggers only if this Case is solved", () => {
        for (const solved of [false, true]) {
            const state = board({ solved });
            const triggers = collectTriggers(state, [
                { type: "LIFE_GAINED", playerId: "p1", amount: 1 },
            ]).filter((t) => t.triggeredAbilityId === CASE_TRIGGER_ID);
            expect(triggers).toHaveLength(solved ? 1 : 0);
        }
    });
});

describe("Solved — an activated ability (CR 702.169d)", () => {
    const activate = (state: GameState, abilityId: string) =>
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: "case",
            abilityId,
        });

    it("is activated only if this Case is solved", () => {
        expect(() => activate(board(), CASE_DRAW_ID)).toThrow(
            /cannot be activated/
        );
        const state = board({ solved: true });
        activate(state, CASE_DRAW_ID);
        expect(state.stack).toHaveLength(1);
    });

    it("a mana ability counts as a source only while solved", () => {
        for (const solved of [false, true]) {
            const state = board({ solved });
            const options = getManaTapOptionsDetailed(
                perm(state, "case"),
                "p1"
            );
            expect(options.length > 0).toBe(solved);
        }
    });
});
