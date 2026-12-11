// For a lowering test that pins a cause OTHER than uncaptured state: clear every
// `inexpressible` field (ADR 0189, `gre/loweringDispositions.ts`) the engine
// stamped while reaching the position — a cast's per-turn colour and type
// tallies, a resolved spell's graveyard bookkeeping — so the position does not
// refuse `state-not-captured` before the site under test runs. That refusal is
// pinned on its own (`verdictStateNotCaptured.bot.test.ts`).
//
// Derived from the tables, never a hand-kept list: a field lowered tomorrow
// stops being cleared here on its own.

import {
    CARD_STATE_ALLOWLIST,
    GAME_STATE_ALLOWLIST,
    GAME_STATE_DISPOSITIONS,
    PLAYER_STATE_ALLOWLIST,
    PLAYER_STATE_DISPOSITIONS,
    judgedAnywayKeys,
    uncapturedKeys,
} from "../loweringDispositions";
import type { GameState } from "../state";

const PLAYER_JUDGED_ANYWAY = judgedAnywayKeys(PLAYER_STATE_DISPOSITIONS);
const GAME_JUDGED_ANYWAY = judgedAnywayKeys(GAME_STATE_DISPOSITIONS);

function clear(value: object, keys: string[]): void {
    for (let i = 0; i < keys.length; i++) {
        delete (value as Record<string, unknown>)[keys[i]];
    }
}

/** Clears, in place, the uncaptured fields of the game, both seats and every
 *  card in a zone the lowering places. Returns `state` for chaining. */
export function withoutUncapturedState(state: GameState): GameState {
    clear(
        state,
        uncapturedKeys(
            state,
            GAME_STATE_ALLOWLIST,
            undefined,
            GAME_JUDGED_ANYWAY
        )
    );
    for (let i = 0; i < state.players.length; i++) {
        const player = state.players[i];
        clear(
            player,
            uncapturedKeys(
                player,
                PLAYER_STATE_ALLOWLIST,
                undefined,
                PLAYER_JUDGED_ANYWAY
            )
        );
        const cards = player.battlefield.concat(
            player.hand,
            player.graveyard,
            player.exile
        );
        for (let j = 0; j < cards.length; j++) {
            clear(cards[j], uncapturedKeys(cards[j], CARD_STATE_ALLOWLIST));
        }
    }
    return state;
}
