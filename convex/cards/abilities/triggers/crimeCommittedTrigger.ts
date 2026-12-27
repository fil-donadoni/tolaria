// `crimeCommittedTrigger` — factory for "Whenever you commit a crime"
// triggered abilities (CR 700.13).
//
// `CRIME_COMMITTED` is queued by `emitBecameTargetEvents` (`gre/state.ts`),
// the one choke point where a cast spell, an activated ability or a triggered
// ability put on the stack locks its targets, so this factory only gates the
// criminal's relation to the trigger's controller (CR 109.5: "you" is the
// triggered ability's controller).

import type {
    EffectOp,
    GameEvent,
    PermanentView,
    TriggeredAbility,
} from "../../types";
import { withFactoryHead } from "./shared";

export interface CrimeCommittedTriggerArgs {
    /** Stable id within the source card's `triggeredAbilities` array. */
    id: string;
    /** Oracle text shown on the stack and in trigger logs (CR 603.3). */
    oracleText: string;
    /** Effect Script (ADR 0045), run with the source's controller and
     *  `$source` bound. */
    effects: EffectOp[];
}

/** Builds a `TriggeredAbility` listening for `CRIME_COMMITTED` (CR 700.13):
 *  only "you" is printed. */
export function crimeCommittedTrigger(
    args: CrimeCommittedTriggerArgs
): TriggeredAbility {
    return withFactoryHead(
        {
            id: args.id,
            oracleText: args.oracleText,
            event: "CRIME_COMMITTED",
            matches: (event: GameEvent, self: PermanentView): boolean =>
                event.type === "CRIME_COMMITTED" &&
                event.playerId === self.controllerId,
            effects: args.effects,
        },
        args
    );
}
