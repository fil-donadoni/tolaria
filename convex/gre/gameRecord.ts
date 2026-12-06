// The end-of-game record: both life totals turn by turn and six running
// counts per player, shown on the end-of-game screen. Part of the snapshot —
// recorded by the engine as the game runs, never recomputed from or replayed
// by an event log (CLAUDE.md § Data model). Sizes and placement:
// `docs/research/end-of-game-data-io-2026-12-04.md`.
//
// Pure, no imports beyond types: the engine's choke points call in from
// `state.ts`, `phases.ts`, `playLand.ts`, `replacements.ts` and `mulligan.ts`.

import type { GameCounts, GameState, PlayerState } from "./state";

/** Turns recorded in `GameState.lifeSeries`; later turns are not (the final
 *  point is the game-over state itself). */
export const LIFE_SERIES_MAX_TURNS = 200;

/** Every recorded value — a life total, a count — stays within ± this: a
 *  display range no chart or count line can exceed anyway, and what bounds
 *  the stored bytes. */
export const GAME_RECORD_VALUE_LIMIT = 999_999;

function clamp(value: number): number {
    return Math.max(
        -GAME_RECORD_VALUE_LIMIT,
        Math.min(GAME_RECORD_VALUE_LIMIT, value)
    );
}

function lifeEntry(state: GameState): number[] {
    return state.players.map((p) => clamp(p.life));
}

/** Entry 0 of the life series: the life totals as the first turn begins.
 *  Called where the game proper starts (`startFirstTurn`, after the opening
 *  hands, CR 103.5) — and by a scenario that places a turn-1 position. */
export function beginLifeSeries(state: GameState): void {
    state.lifeSeries = lifeEntry(state);
}

/** Entry `state.turn` of the life series, called as that global turn ends
 *  (`advanceTurn`, before the turn number moves). A skipped turn (CR
 *  614.10) is a global turn too and records its entry. Records nothing when
 *  the series does not end exactly at the previous turn — a game whose first
 *  turn this engine did not see begin, or a turn already recorded — and
 *  nothing past `LIFE_SERIES_MAX_TURNS`. Copy-on-write: a search clone may
 *  share the array. */
export function recordTurnLife(state: GameState): void {
    const series = state.lifeSeries;
    if (!series) return;
    if (state.turn > LIFE_SERIES_MAX_TURNS) return;
    if (series.length !== state.turn * state.players.length) return;
    state.lifeSeries = series.concat(lifeEntry(state));
}

const ZERO_COUNTS: GameCounts = {
    cardsDrawn: 0,
    landsPlayed: 0,
    damageDealt: 0,
    lifeGained: 0,
    creaturesLost: 0,
};

/** The order `GameCounts` is stored in on the compact player (a number per
 *  key, `gre/serialize.ts`). Append-only: a stored document reads its
 *  values by position. */
export const GAME_COUNT_KEYS = [
    "cardsDrawn",
    "landsPlayed",
    "damageDealt",
    "lifeGained",
    "creaturesLost",
] as const satisfies readonly (keyof GameCounts)[];

/** Adds `amount` to one of `player`'s counts, saturating at
 *  `GAME_RECORD_VALUE_LIMIT`. Nothing for a zero or negative amount — a
 *  gain of 0 is no event (CR 119.9), nor is damage fully prevented.
 *  Copy-on-write, like the series. */
export function addGameCount(
    player: PlayerState,
    key: keyof GameCounts,
    amount: number
): void {
    if (!(amount > 0)) return;
    const counts = { ...(player.gameCounts ?? ZERO_COUNTS) };
    counts[key] = Math.min(GAME_RECORD_VALUE_LIMIT, counts[key] + amount);
    player.gameCounts = counts;
}

/** `addGameCount` for the player whose id is `playerId`; nothing when no
 *  player has it (a source with no controller on record). */
export function addGameCountFor(
    state: GameState,
    playerId: string | undefined,
    key: keyof GameCounts,
    amount: number
): void {
    const player = state.players.find((p) => p.id === playerId);
    if (player) addGameCount(player, key, amount);
}

/** The compact form of a player's counts: one number per
 *  {@link GAME_COUNT_KEYS} entry. */
export function packGameCounts(counts: GameCounts): number[] {
    return GAME_COUNT_KEYS.map((k) => counts[k]);
}

/** The inverse of {@link packGameCounts}; a missing position reads 0. */
export function unpackGameCounts(packed: readonly number[]): GameCounts {
    const counts = { ...ZERO_COUNTS };
    GAME_COUNT_KEYS.forEach((k, i) => {
        counts[k] = packed[i] ?? 0;
    });
    return counts;
}
