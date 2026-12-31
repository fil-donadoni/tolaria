// Opposing-response Eval Pairs (issue #13302): CR 117.3c/117.3d hand the
// opponent priority while the bot's spell is still on the stack, but the
// 1-ply probe resolves it at once. A `pass` held because the opponent can
// answer the action in that window states a reason the probe never reads,
// so the pair is routed beside the timing pairs, never fitted. Read on real
// blade positions through the production enumerator.
import { describe, expect, it } from "vitest";
import type { Move } from "../../moves";
import { buildBladeState } from "../blade";
import { seatPlayerId } from "../blade/matcher";
import { moveKey } from "../../search";
import {
    evalPairsOf,
    opposingResponsePairClassifier,
} from "../verdicts/evalPairs";
import { buildVerdictState, candidateMoves } from "../verdicts/position";
import type { Verdict } from "../verdicts/types";
import { positionNamed } from "../blade/__tests__/mechanismBoards.helper";

function position(label: string) {
    const entry = positionNamed(label);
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

    it("two actions under the same answer stay in the fit: which to cast is a question of WHAT", () => {
        const entry = positionNamed(
            "Graveyard hate: holds the mass reanimation spell under an untapped exile artifact"
        );
        expect(entry).toBeDefined();
        const state = buildBladeState({
            ...entry!,
            spec: {
                ...entry!.spec,
                cards: [
                    ...entry!.spec.cards!,
                    { name: "Grizzly Bears", owner: "me", zone: "hand" },
                ],
            },
        });
        const bot = seatPlayerId(state, "me");
        const moves = candidateMoves(state, bot);
        const hand = state.players.find((p) => p.id === bot)!.hand;
        expect(hand).toHaveLength(2);
        const castOf = (id: string) =>
            moves.findIndex(
                (m) => m.kind === "cast-spell" && m.cardInstanceId === id
            );
        const reanimation = castOf(hand[0].id);
        const bears = castOf(hand[1].id);
        expect(reanimation).toBeGreaterThanOrEqual(0);
        expect(bears).toBeGreaterThanOrEqual(0);
        const isResponded = opposingResponsePairClassifier(state, bot, moves);
        expect(
            isResponded({ rightIndex: bears, otherIndex: reanimation })
        ).toBe(false);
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

describe("evalPairsOf routes a hold against an opposing response out of the fit", () => {
    it("files the hold under timing, never pairs", () => {
        const entry = positionNamed(
            "Graveyard hate: holds the mass reanimation spell under an untapped exile artifact"
        );
        expect(entry).toBeDefined();
        const verdict: Verdict = {
            id: "opposing-response",
            spec: entry!.spec,
            seat: "me",
            candidates: [],
            answer: { kind: "right", rightIndexes: [] },
            author: "test",
            createdAt: new Date(0).toISOString(),
            source: "in-play",
        };
        const state = buildVerdictState(verdict);
        const moves = candidateMoves(state, seatPlayerId(state, "me"));
        expect(moves.map((m) => m.kind).sort()).toEqual(["cast-spell", "pass"]);
        const judged: Verdict = {
            ...verdict,
            candidates: moves.map((m) => ({
                key: moveKey(m),
                description: m.kind,
            })),
            answer: {
                kind: "right",
                rightIndexes: [indexOf(moves, "pass")],
            },
        };
        const out = evalPairsOf(judged);
        expect(out.error).toBeUndefined();
        expect(out.pairs).toEqual([]);
        expect(out.timing.map((p) => p.other.description)).toEqual([
            "cast-spell",
        ]);
    });
});
