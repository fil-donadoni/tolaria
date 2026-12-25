// How many counters a placement would actually put on, on a board
// (issue #13240) — the counter twin of `tokenYield.ts`.
//
// CR 614.1a / 122.1 — "If one or more +1/+1 counters would be put on a
// creature you control, that many plus one +1/+1 counters are put on it
// instead" (Michelangelo, Weirdness to 11), "twice that many" (Loading Zone,
// Hardened Scales' family). The engine rewrites the count at its counter
// chokepoint, `addCounterToCard` (`gre/state.ts`), so a searched line that
// puts counters on lands on a state already holding the rewritten number. A
// VALUER reading a counter Op before it resolves does not: it prices the Op's
// own `count`. This module answers the valuer's question through the engine's
// own replacement loop on a hypothetical event, never a factor worked out
// here: "plus one" is additive, "twice" a multiplier, and the CR 616.1 order
// of several is the engine's.
//
// The recipient is a representative creature under the asked seat: the
// valuer never knows the announced target, and a P/T counter is worth
// something only on a creature. The placer is the player whose effect it is: a
// replacement may read who puts the counters ("if you would put …", CR 122.6).
//
// The loop reads the board and writes nothing: the replacement's `replace` is
// a pure event rewrite, and outside a decision session (the Bot never runs
// inside one) no CR 616.1e choice is recorded.

import { applyCounterPlacedReplacements } from "../replacements";
import type { GameState } from "../state";

/** The id the hypothetical recipient carries: no permanent has it, and the
 *  family's match reads the event's own snapshot, never the battlefield. */
const PROBE_RECIPIENT_ID = "counter-yield-probe";

/** How many `counterType` counters `count` requested ones would be, put by
 *  `placedBy` on a creature `controllerId` controls on `state`, after its CR 614
 *  counter-placement replacements. A count of zero or less places nothing
 *  (the family reads "one or more counters would be put"): returned as is. */
export function counterPlacementYield(
    state: GameState,
    controllerId: string,
    counterType: string,
    count: number,
    placedBy: string
): number {
    if (count <= 0) return count;
    return applyCounterPlacedReplacements(state, {
        kind: "counter-placed",
        cardInstanceId: PROBE_RECIPIENT_ID,
        controllerId,
        placedBy,
        types: ["Creature"],
        subtypes: [],
        counterType,
        count,
    }).count;
}

/** `counterPlacementYield` from `casterId`'s seat: counters put on a
 *  creature the caster controls (`toCaster`) or one their opponent controls
 *  — the `LatentLens.counterYield` reading every board-attached lens answers
 *  with. */
export function seatCounterYield(
    state: GameState,
    casterId: string
): (toCaster: boolean, counterType: string, count: number) => number {
    return (toCaster, counterType, count) => {
        const controllerId = toCaster
            ? casterId
            : state.players.find((p) => p.id !== casterId)?.id;
        if (controllerId === undefined) return count;
        return counterPlacementYield(
            state,
            controllerId,
            counterType,
            count,
            casterId
        );
    };
}
