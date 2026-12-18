// The Arm Census's saved positions (PRD issue #11172, issue #11178): the base
// game played once, each root position a census would measure saved through
// the engine's own state serialization (`compactState` / `expandState`, the
// form a `gameStates` row stores), so a shard can re-search it later, on
// another machine, under every arm (`measureCensusRoot`).
//
// A saved position holds everything an arm's search reads: the full state
// (for the opponent's true Hand and the wire viewpoint), the deciding seat,
// its budget and decision seed, its repetition history before the decision,
// and the base arm's pick. Re-searched with the same seed and budget it
// yields the record the in-game census would have written.
//
// A measuring instrument, never a way the Bot plays (ADR 0186).

import type { GameState, SearchBudget } from "@convex/gre";
import { compactState, expandState } from "@convex/gre/serialize";
import type { RepetitionHistory } from "@convex/gre/ai/repetition";
import type { RootDecisionRecord } from "@convex/gre/ai/decisionTelemetry";
import type { DeckKnowledgeBySeat } from "@convex/gre/deckKnowledge";
import {
    armCensusBaseSearch,
    decklistsAtStart,
    type ArmSearchFn,
    type CensusRoot,
} from "./armCensus";
import { runHeadlessGame, type GameResult, type SeatConfig } from "./playGame";

/** One root position of a base game, as JSON can carry it. */
export type SavedCensusPosition = {
    /** The position's order in its game, from 0. */
    index: number;
    seat: string;
    turn: number;
    phase: string;
    seed: number;
    budget: SearchBudget;
    repetition: RepetitionHistory | null;
    baseKey: string | null;
    baseRootDecision: RootDecisionRecord | null;
    /** The full state, `compactState`'s form. */
    state: Record<string, unknown>;
};

/** Save a root the base game reached: the state is serialized at once, so
 *  the live game moving on cannot change it. */
export function saveCensusRoot(
    root: CensusRoot,
    index: number
): SavedCensusPosition {
    return {
        index,
        seat: root.playerId,
        turn: root.full.turn,
        phase: root.full.phase,
        seed: root.seed,
        budget: { ...root.budget },
        repetition: root.repetition ? structuredClone(root.repetition) : null,
        baseKey: root.baseKey,
        baseRootDecision: root.baseRootDecision,
        state: compactState(root.full),
    };
}

/** A saved position back as the root the census measures. */
export function loadCensusRoot(saved: SavedCensusPosition): CensusRoot {
    const full: GameState = expandState(structuredClone(saved.state));
    return {
        full,
        playerId: saved.seat,
        budget: { ...saved.budget },
        seed: saved.seed,
        repetition: saved.repetition
            ? structuredClone(saved.repetition)
            : undefined,
        baseKey: saved.baseKey,
        baseRootDecision: saved.baseRootDecision,
    };
}

/** Play the base game once — the base arm deciding every root, as in the
 *  in-game census — and save every root it measures. Deck Knowledge defaults
 *  to both decklists as they stand in `state`. */
export function playCensusBaseGame(
    state: GameState,
    seatA: SeatConfig,
    seatB: SeatConfig,
    seed: number,
    options: {
        deckKnowledge?: DeckKnowledgeBySeat;
        searchArm?: ArmSearchFn;
        /** Called with the count of positions saved so far. */
        onPosition?: (saved: number) => void;
    } = {}
): {
    result: GameResult;
    deckKnowledge: DeckKnowledgeBySeat;
    positions: SavedCensusPosition[];
} {
    const deckKnowledge = options.deckKnowledge ?? decklistsAtStart(state);
    const positions: SavedCensusPosition[] = [];
    const searchFn = armCensusBaseSearch({
        deckKnowledge,
        searchArm: options.searchArm,
        onRoot: (root) => {
            positions.push(saveCensusRoot(root, positions.length));
            options.onPosition?.(positions.length);
        },
    });
    const result = runHeadlessGame(state, seatA, seatB, seed, searchFn);
    return { result, deckKnowledge, positions };
}
