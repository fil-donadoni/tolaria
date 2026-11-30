// Issue #9541 — the search tree reads the Turn Control map for INTEREST
// (`moverInterest`, ADR 0181 Amendment I). CR 723.5: "While controlling
// another player, a player makes all choices and decisions the controlled
// player is allowed to make". A node whose seat the Bot controls is steered
// for the Bot: its action prior ranks the controlled seat's moves by what
// they do for the Bot, as the rollout policy already does.

import { describe, expect, it } from "vitest";
import { computeActionPriors, keyedMovesFor } from "../search";
import { DEFAULT_EVAL_WEIGHTS } from "../ai/evalWeights";
import { buildBladeState } from "../ai/blade/runner";
import { seatPlayerId } from "../ai/blade/matcher";
import type { BladeScenario } from "../ai/blade/types";

const controlledTurn = {
    label: "moverInterest prior board",
    classification: { kind: "absolute" },
    spec: {
        cards: [
            { name: "Serra Angel", owner: "opp", zone: "hand" },
            { name: "Plains", owner: "opp", zone: "battlefield", count: 5 },
            { name: "Mountain", owner: "me", zone: "battlefield" },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 6,
        activePlayer: "opp",
        priority: "opp",
        turnControl: { controlled: "opp", controller: "me" },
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

describe("the tree's action prior reads the mover's interest (issue #9541, CR 723.5)", () => {
    it("ranks the controlled seat's creature cast below passing when the Bot controls that seat", () => {
        const state = buildBladeState(controlledTurn);
        const bot = seatPlayerId(state, "me");
        const opp = seatPlayerId(state, "opp");
        const keyed = keyedMovesFor(state, opp, bot);
        const cast = keyed.find((k) => k.move.kind === "cast-spell");
        const pass = keyed.find((k) => k.move.kind === "pass");
        expect(cast).toBeDefined();
        expect(pass).toBeDefined();
        const priors = computeActionPriors(
            state,
            opp,
            bot,
            keyed,
            DEFAULT_EVAL_WEIGHTS
        );
        expect(priors.get(cast!.key)!).toBeLessThan(priors.get(pass!.key)!);
    });
});
