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
    TargetRequirement,
    TriggerStateView,
    TriggeredAbility,
} from "../../types";
import { withTriggerGate } from "./shared";

export interface CrimeCommittedTriggerArgs {
    /** Stable id within the source card's `triggeredAbilities` array. */
    id: string;
    /** Oracle text shown on the stack and in trigger logs (CR 603.3). */
    oracleText: string;
    /** Effect Script (ADR 0045), run with the source's controller and
     *  `$source` bound. */
    effects: EffectOp[];
    /** CR 603.3d — a target announced as the trigger goes on the stack. */
    targetRequirement?: TargetRequirement;
    /** CR 603.4 check-time predicate, after the criminal is matched. */
    condition?: (
        event: GameEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** CR 603.4 intervening-if, re-evaluated at resolution by the engine. */
    interveningIf?: (
        event: GameEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** CR 603.2 — "This ability triggers only once each turn". */
    maxTriggersPerTurn?: number;
}

/** Builds a `TriggeredAbility` listening for `CRIME_COMMITTED` (CR 700.13):
 *  only "you" is printed. */
export function crimeCommittedTrigger(
    args: CrimeCommittedTriggerArgs
): TriggeredAbility {
    const ability: TriggeredAbility = {
        id: args.id,
        oracleText: args.oracleText,
        event: "CRIME_COMMITTED",
        matches: (
            event: GameEvent,
            self: PermanentView,
            state?: TriggerStateView
        ): boolean =>
            event.type === "CRIME_COMMITTED" &&
            event.playerId === self.controllerId &&
            (args.condition === undefined ||
                args.condition(event, self, state)),
        effects: args.effects,
        ...(args.targetRequirement !== undefined
            ? { targetRequirement: args.targetRequirement }
            : {}),
        ...(args.interveningIf !== undefined
            ? { interveningIf: args.interveningIf }
            : {}),
        ...(args.maxTriggersPerTurn !== undefined
            ? { maxTriggersPerTurn: args.maxTriggersPerTurn }
            : {}),
    };
    return withTriggerGate(ability, args);
}
