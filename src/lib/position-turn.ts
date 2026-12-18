import type { ScenarioSpec } from "@convex/debugScenarioSpec";

/**
 * A position's turn as a player says it: "my fifth turn, on the draw" — never
 * the engine's global sequence number (`GameState.turn`), which counts BOTH
 * seats' turns and so reads "Turn 10" on the second player's fifth turn.
 *
 * The live board's pod already shows the active seat's own count
 * (`PlayerState.turnsTaken`); a read-only position must read the same.
 */
export type PositionTurn = {
    /** The active seat's own turn number (its first turn is 1). */
    activeSeatTurn: number;
    /** Whether the active seat is the starting player — the one on the play,
     *  who took the game's first turn. */
    activeOnThePlay: boolean;
};

/**
 * Read the turn from the engine turn and, when known, both seats' own turn
 * counts.
 *
 * The counts are trusted only when they add up to the engine turn: each turn
 * a player takes bumps the engine turn AND that player's count, so a real
 * history always sums to it, while a position rebuilt from a spec that never
 * recorded the counts carries the builder's defaults (1 and 0) and does not.
 * Trusted, the active seat's count is its turn and the seat with more turns
 * taken is the starting player; on equal counts the active seat is the
 * second player taking its matching turn.
 *
 * Otherwise turns alternate from turn 1: the starting player takes the odd
 * engine turns.
 *
 * Play/draw is read from the recorded starting player when the position
 * carries one (`GameState.startingPlayerId`, CR 103.1). Both inferences above
 * are only the fallback for a game or spec recorded before it: an extra turn
 * (CR 500.7) can make them wrong about play/draw, while the number stays
 * right whenever the counts are present.
 */
export function readPositionTurn({
    turn,
    activeTurnsTaken,
    otherTurnsTaken,
    activeIsStartingPlayer,
}: {
    turn: number;
    activeTurnsTaken?: number;
    otherTurnsTaken?: number;
    /** Whether the active seat is the recorded starting player; undefined
     *  when the position does not record who started. */
    activeIsStartingPlayer?: boolean;
}): PositionTurn {
    const inferred = inferPositionTurn(turn, activeTurnsTaken, otherTurnsTaken);
    return activeIsStartingPlayer === undefined
        ? inferred
        : { ...inferred, activeOnThePlay: activeIsStartingPlayer };
}

function inferPositionTurn(
    turn: number,
    activeTurnsTaken: number | undefined,
    otherTurnsTaken: number | undefined
): PositionTurn {
    if (
        activeTurnsTaken !== undefined &&
        activeTurnsTaken >= 1 &&
        activeTurnsTaken + (otherTurnsTaken ?? 0) === turn
    ) {
        return {
            activeSeatTurn: activeTurnsTaken,
            activeOnThePlay: activeTurnsTaken > (otherTurnsTaken ?? 0),
        };
    }
    return {
        activeSeatTurn: Math.ceil(turn / 2),
        activeOnThePlay: turn % 2 === 1,
    };
}

/** A spec's turn, read as {@link readPositionTurn} reads it; `undefined` when
 *  the spec names no turn. The active seat defaults to `me`, as the builder's
 *  does. */
export function specPositionTurn(
    spec: Pick<
        ScenarioSpec,
        "turn" | "turnsTaken" | "activePlayer" | "startingPlayer"
    >
): PositionTurn | undefined {
    if (spec.turn === undefined) return undefined;
    const active = spec.activePlayer ?? "me";
    const other = active === "me" ? "opp" : "me";
    return readPositionTurn({
        turn: spec.turn,
        activeTurnsTaken: spec.turnsTaken?.[active],
        otherTurnsTaken: spec.turnsTaken?.[other],
        activeIsStartingPlayer:
            spec.startingPlayer === undefined
                ? undefined
                : spec.startingPlayer === active,
    });
}

/** "Turn 5" — the active seat's own turn number. */
export function turnLabel(reading: PositionTurn): string {
    return `Turn ${reading.activeSeatTurn}`;
}

/** Whether a seat is on the play, given whether it is the active seat. */
export function seatOnThePlay(
    reading: PositionTurn,
    seatIsActive: boolean
): boolean {
    return seatIsActive ? reading.activeOnThePlay : !reading.activeOnThePlay;
}
