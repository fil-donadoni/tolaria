// "When you control no <X>, sacrifice this" factory (CR 603.8).
//
// A state trigger (`stateTrigger`) whose whole body is the registered
// `sacrifice` Op applied to the ability's own source, which the interpreter
// binds as `$source` for every effects[] ability (ADR 0045). The card declares
// only the persistent-state predicate.

import type {
    PermanentView,
    TriggerStateView,
    TriggeredAbility,
} from "../../types";
import { stateTrigger } from "./stateTrigger";

export interface SacrificeSelfWhenArgs {
    /** Unique-per-card ability id. Surfaces on the stack item and in tests. */
    id: string;
    /** Oracle text rendered on the stack and in context menus. */
    oracleText: string;
    /** Persistent-state predicate: probed at every `STATE_CHECK`, and
     *  re-checked as the ability resolves by `stateTrigger`. */
    condition: (self: PermanentView, state: TriggerStateView) => boolean;
}

/** Builds the CR 603.8 "when <state>, sacrifice this" ability. */
export function sacrificeSelfWhen(
    args: SacrificeSelfWhenArgs
): TriggeredAbility {
    // `stateTrigger` records the CR 603.4 gate (`withTriggerGate`).
    return stateTrigger({
        id: args.id,
        oracleText: args.oracleText,
        condition: args.condition,
        effects: [{ op: "sacrifice", target: { ref: "$source" } }],
    });
}
