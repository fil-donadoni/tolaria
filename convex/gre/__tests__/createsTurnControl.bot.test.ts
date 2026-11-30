// Issue #9541 — `createsTurnControl`, the guard that keeps the standing-spend
// hold out of an activation that buys another player's next turn.
//
// CR 723.1: "Some cards allow a player to control another player during that
// player's next turn." The effect is pending until that turn begins, and
// `evaluate` reads no pending `turnControls` entry, so the hold rule's one-ply
// probe cannot see what the activation buys: the predicate tells the rule to
// stand aside. CR 723.9: control of yourself changes nothing, so it does not
// count.

import { describe, expect, it } from "vitest";
import { createsTurnControl } from "../search";
import { enumerateMoves } from "../moves";
import { DEFAULT_EVAL_WEIGHTS } from "../ai/evalWeights";
import { buildBladeState } from "../ai/blade/runner";
import { seatPlayerId } from "../ai/blade/matcher";
import type { BladeScenario } from "../ai/blade/types";
import type { Move } from "../moves";

const board = {
    label: "createsTurnControl board",
    classification: { kind: "absolute" },
    spec: {
        cards: [
            { name: "Mindslaver", owner: "me", zone: "battlefield" },
            { name: "Island", owner: "me", zone: "battlefield", count: 4 },
            { name: "Plains", owner: "opp", zone: "battlefield", count: 5 },
        ],
        phase: "END_STEP",
        turn: 6,
        landCount: 0,
        libraryCount: 20,
    },
    bot: "me",
    budget: { iterations: 1 },
    seeds: [0xb1ade],
    tier: "must",
    expect: { moves: [{ kind: "pass" }] },
    note: "test fixture",
} as unknown as BladeScenario;

function setup() {
    const state = buildBladeState(board);
    const bot = seatPlayerId(state, "me");
    const opp = state.players.find((p) => p.id !== bot)!.id;
    const moves = enumerateMoves(state, bot);
    const activationAt = (target: string): Move => {
        const m = moves.find(
            (x) =>
                x.kind === "activate-ability" &&
                x.targets?.some((t) => t.type === "player" && t.id === target)
        );
        if (!m) throw new Error(`no Mindslaver activation at ${target}`);
        return m;
    };
    return { state, bot, opp, moves, activationAt };
}

describe("createsTurnControl (issue #9541, CR 723.1)", () => {
    it("is true for an activation that gives the Bot control of the opponent's next turn", () => {
        const { state, bot, opp, activationAt } = setup();
        expect(
            createsTurnControl(
                state,
                bot,
                activationAt(opp),
                DEFAULT_EVAL_WEIGHTS
            )
        ).toBe(true);
    });

    it("is false when the Bot targets itself (CR 723.9)", () => {
        const { state, bot, activationAt } = setup();
        expect(
            createsTurnControl(
                state,
                bot,
                activationAt(bot),
                DEFAULT_EVAL_WEIGHTS
            )
        ).toBe(false);
    });

    it("is false for a move that creates no Turn Control", () => {
        const { state, bot, moves } = setup();
        const pass = moves.find((m) => m.kind === "pass")!;
        expect(createsTurnControl(state, bot, pass, DEFAULT_EVAL_WEIGHTS)).toBe(
            false
        );
    });

    it("probes a clone and leaves the root state untouched", () => {
        const { state, bot, opp, activationAt } = setup();
        createsTurnControl(state, bot, activationAt(opp), DEFAULT_EVAL_WEIGHTS);
        expect(state.turnControls).toBeUndefined();
    });
});
