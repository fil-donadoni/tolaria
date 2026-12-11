/**
 * The engine smoke (issue #12425, PRD #12421, ADR 0191 §2): one or two short
 * headless games proving the engine RUNS — it does not throw, priority keeps
 * advancing, and the state survives a serialise-and-reload. It says nothing
 * about how well anyone plays.
 *
 * Moves come from the production decision stack at a minimal iteration budget;
 * the game stops at a TURN CAP, not at its end. Deterministic: fixed seed,
 * fixed iterations, never wall-clock (`timeMs`).
 */

import { createHash } from "node:crypto";

import { createInitialGameState, search } from "@convex/gre";
import type { GameState } from "@convex/gre";
import { compactState, expandState } from "@convex/gre/serialize";
import { PRESET_DECKS } from "@convex/deckPresets";

import {
    deckToPlayerInput,
    type SeatableDeck,
} from "../../src/lib/ai/selfplay/decks";
import { runHeadlessGame } from "../../src/lib/ai/selfplay/playGame";

/** Two vanilla-ish presets: no optional loop of the kind issue #3590 names. */
export const SMOKE_DECK_IDS = ["white-weenie", "mono-red-burn"] as const;
export const SMOKE_ITERATIONS = 2;
export const SMOKE_SEED = 20261211;
/** The game stops once a search is asked for a decision in a later turn. */
export const SMOKE_TURN_CAP = 6;
/** Decisions allowed in the whole game: past it, priority stopped advancing. */
export const SMOKE_DECISION_CAP = 600;

export type SmokeVerdict = "ok" | "hang" | "throw" | "reload";

export type SmokeOutcome = {
    verdict: SmokeVerdict;
    detail: string;
    turns: number;
    plies: number;
    decisions: number;
    stateHash: string;
};

const CAP_TURNS = "smoke-turn-cap";
const CAP_DECISIONS = "smoke-decision-cap";

function seat(presetId: string, seat: number, seatId: string) {
    const preset = PRESET_DECKS.find((d) => d.presetId === presetId);
    if (!preset) throw new Error(`unknown preset ${presetId}`);
    const deck: SeatableDeck = {
        id: preset.presetId,
        name: preset.name,
        format: preset.format,
        cards: preset.cards,
    };
    return deckToPlayerInput(deck, seat, seatId);
}

/** Key-sorted JSON: the same state prints the same bytes on any run. */
export function stableStringify(value: unknown): string {
    return JSON.stringify(value, (_k, v) =>
        v && typeof v === "object" && !Array.isArray(v)
            ? Object.fromEntries(
                  Object.entries(v as Record<string, unknown>).sort(
                      ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)
                  )
              )
            : v
    );
}

export function hashState(state: GameState): string {
    return createHash("sha256")
        .update(stableStringify(compactState(state)))
        .digest("hex");
}

/** Compact, JSON-round-trip (what Convex storage does), expand, compact again:
 *  the two compact forms must be byte-identical. Returns a problem or null. */
export function reloadProblem(state: GameState): string | null {
    const first = stableStringify(compactState(state));
    const stored = JSON.parse(first) as Record<string, unknown>;
    const reloaded = expandState(stored);
    const second = stableStringify(compactState(reloaded));
    return first === second ? null : "state differs after serialise + reload";
}

/** Play one capped game. Never throws: every failure is a verdict. */
export function runEngineSmoke(
    opts: {
        iterations?: number;
        seed?: number;
        turnCap?: number;
        decisionCap?: number;
        searchFn?: typeof search;
    } = {}
): SmokeOutcome {
    const iterations = opts.iterations ?? SMOKE_ITERATIONS;
    const seed = opts.seed ?? SMOKE_SEED;
    const turnCap = opts.turnCap ?? SMOKE_TURN_CAP;
    const decisionCap = opts.decisionCap ?? SMOKE_DECISION_CAP;
    const baseSearch = opts.searchFn ?? search;

    let decisions = 0;
    let cap: string | null = null;
    let last: GameState | null = null;
    const capped: typeof search = (state, pid, budget, ...rest) => {
        last = state;
        if (state.turn > turnCap) {
            cap = CAP_TURNS;
            throw new Error(CAP_TURNS);
        }
        if (++decisions > decisionCap) {
            cap = CAP_DECISIONS;
            throw new Error(CAP_DECISIONS);
        }
        return baseSearch(state, pid, budget, ...rest);
    };

    const outcome = (
        verdict: SmokeVerdict,
        detail: string,
        state: GameState | null,
        turns = 0,
        plies = 0
    ): SmokeOutcome => ({
        verdict,
        detail,
        turns,
        plies,
        decisions,
        stateHash: state ? hashState(state) : "none",
    });

    try {
        const state = createInitialGameState(
            [
                seat(SMOKE_DECK_IDS[0], 0, "S0"),
                seat(SMOKE_DECK_IDS[1], 1, "S1"),
            ],
            seed
        );
        const result = runHeadlessGame(
            state,
            { id: "S0", budget: { iterations } },
            { id: "S1", budget: { iterations } },
            seed,
            capped
        );
        // runHeadlessGame mutates `state` in place as it applies moves.
        const final = (last ?? state) as GameState;
        if (cap === CAP_DECISIONS)
            return outcome(
                "hang",
                `no end of play after ${decisionCap} decisions`,
                final,
                result.turns,
                result.plies
            );
        const turnCapped = cap === CAP_TURNS;
        if (!turnCapped) {
            const real = [
                "life",
                "decked",
                "concede",
                "draw",
                "poison",
                "alternate-win",
            ];
            if (!real.includes(result.reason))
                return outcome(
                    result.reason === "max-plies" || result.reason === "stall"
                        ? "hang"
                        : "throw",
                    `guard stop: ${result.reason}`,
                    final,
                    result.turns,
                    result.plies
                );
        }
        const problem = reloadProblem(final);
        if (problem)
            return outcome(
                "reload",
                problem,
                final,
                result.turns,
                result.plies
            );
        return outcome(
            "ok",
            turnCapped ? "turn cap reached" : `game ended: ${result.reason}`,
            final,
            result.turns,
            result.plies
        );
    } catch (err) {
        return outcome("throw", (err as Error).message, last, 0, 0);
    }
}
