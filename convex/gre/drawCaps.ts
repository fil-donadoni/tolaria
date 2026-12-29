// The per-turn draw cap (CR 121.2b) — "Each player can't draw more than one
// card each turn". The one evaluator of the `draw-count-cap` static, read by
// the draw seam (`planDrawStep`), by the raw draws of a replacement effect
// (`buildApplyCtx`) and by the offer of an optional draw (`requestMayPay`).
//
// Not a replacement effect (CR 614.17): it is asked BEFORE the draw
// replacements, because an event that can't happen can't be replaced
// (CR 614.17c) — a dredge card can't stand in for a draw the cap forbids.
//
// Read live from the battlefield against the turn's own draw tally
// (`PlayerState.drawnThisTurn`, CR 121.1), so cards drawn before the source
// entered count, a replaced draw does not, and the cap ends with its source.

import { relationNamesPlayer } from "../cards/castRestrictions";
import { liveStaticEffectsOf } from "../cards/liveStatics";
import type { GameState } from "./state";

/** How many more cards `playerId` can draw this turn: the tightest cap naming
 *  them (CR 101.2), less the cards they have already drawn. `Infinity` when no
 *  cap names them. */
export function drawsLeftThisTurn(state: GameState, playerId: string): number {
    let max = Infinity;
    for (let i = 0; i < state.players.length; i++) {
        const sources = state.players[i].battlefield;
        for (let j = 0; j < sources.length; j++) {
            const effects = liveStaticEffectsOf(sources[j]);
            for (let k = 0; k < effects.length; k++) {
                const effect = effects[k];
                if (
                    effect.kind === "draw-count-cap" &&
                    relationNamesPlayer(
                        effect.players.relation,
                        playerId,
                        sources[j]
                    )
                )
                    max = Math.min(max, effect.max);
            }
        }
    }
    if (max === Infinity) return max;
    const drawn =
        state.players.find((p) => p.id === playerId)?.drawnThisTurn?.length ??
        0;
    return Math.max(0, max - drawn);
}

/** CR 121.3 / 121.2b — can `playerId` draw `count` cards now, as far as "can't
 *  draw" effects go? The one answer behind an optional draw's offer: every one
 *  of the individual draws must be allowed, even though an INSTRUCTION to draw
 *  that many would be carried out in part. A replacement (dredge, Hullbreacher)
 *  or an empty library does not stop the choice. */
export function canDrawCards(
    state: GameState,
    playerId: string,
    count: number
): boolean {
    return count <= 0 || count <= drawsLeftThisTurn(state, playerId);
}
