// A TURN CONTROL SCRIPT — an Effect Script that gives a player control of
// another player's next turn (CR 723.1, the `controlNextTurn` Op, ADR 0181).
//
// What the controlled turn realises is played out inside that turn. The search
// can credit it only when the turn begins before the rollout horizon (ADR 0015,
// `pastRootHorizon`); read here so the search can tell a Turn Control whose
// turn it will see from one it never will (`isPastHorizonTurnControl`).

import type { EffectOp } from "../../cards/types";
import { childOpArrays } from "./effectOpChildren";

/** Whether `effects` holds a `controlNextTurn` Op at any nesting depth
 *  (CR 723.1). Op-keyed, never a card list (ADR 0102). */
export function scriptControlsNextTurn(effects: readonly EffectOp[]): boolean {
    for (let i = 0; i < effects.length; i++) {
        const op = effects[i];
        if (op.op === "controlNextTurn") return true;
        const children = childOpArrays(op);
        for (let j = 0; j < children.length; j++) {
            if (scriptControlsNextTurn(children[j])) return true;
        }
    }
    return false;
}
