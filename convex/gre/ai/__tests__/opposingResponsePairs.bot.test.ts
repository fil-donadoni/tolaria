// Opposing-response Eval Pairs (issue #13302): CR 117.3c/117.3d hand the
// opponent priority while the bot's spell is still on the stack, but the
// 1-ply probe resolves it at once. A `pass` held because the opponent can
// answer the action in that window states a reason the probe never reads,
// so the pair is routed beside the timing pairs, never fitted. Read on real
// blade positions through the production enumerator.
import { describe, expect, it } from "vitest";
import type { Move } from "../../moves";
import { buildBladeState, findBladeScenario } from "../blade";
import { seatPlayerId } from "../blade/matcher";
import { opposingResponsePairClassifier } from "../verdicts/evalPairs";
import { candidateMoves } from "../verdicts/position";

function position(label: string) {
    const entry = findBladeScenario(label);
    expect(entry, label).toBeDefined();
    const state = buildBladeState(entry!);
    const bot = seatPlayerId(state, "me");
    const moves = candidateMoves(state, bot);
    return { state, bot, moves };
}

function indexOf(moves: readonly Move[], kind: Move["kind"]): number {
    const index = moves.findIndex((m) => m.kind === kind);
    expect(index, kind).toBeGreaterThanOrEqual(0);
    return index;
}

describe("opposing-response pairs (CR 117.3c, CR 117.3d)", () => {
    it("a hold under an untapped answer the opponent can activate in response is not fitted", () => {
        const { state, bot, moves } = position(
            "Graveyard hate: holds the mass reanimation spell under an untapped exile artifact"
        );
        const isResponded = opposingResponsePairClassifier(state, bot, moves);
        const pass = indexOf(moves, "pass");
        const cast = indexOf(moves, "cast-spell");
        expect(isResponded({ rightIndex: pass, otherIndex: cast })).toBe(true);
    });

    it("the action over the hold stays in the fit: the probe only flatters the action", () => {
        const { state, bot, moves } = position(
            "Graveyard hate: holds the mass reanimation spell under an untapped exile artifact"
        );
        const isResponded = opposingResponsePairClassifier(state, bot, moves);
        const pass = indexOf(moves, "pass");
        const cast = indexOf(moves, "cast-spell");
        expect(isResponded({ rightIndex: cast, otherIndex: pass })).toBe(false);
    });

    it("with no answer across the table the hold stays in the fit", () => {
        const { state, bot, moves } = position(
            "Graveyard hate: casts the mass reanimation spell with no exile artifact across the table"
        );
        const isResponded = opposingResponsePairClassifier(state, bot, moves);
        const pass = indexOf(moves, "pass");
        const cast = indexOf(moves, "cast-spell");
        expect(isResponded({ rightIndex: pass, otherIndex: cast })).toBe(false);
    });
});
