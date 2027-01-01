// `targetsChosenTrigger` — factory for "Whenever a player chooses one or more
// targets" triggered abilities (CR 601.2c, 602.2b, 603.3d, 115.7).
//
// `TARGETS_CHOSEN` is queued by `emitBecameTargetEvents` (`gre/state.ts`), the
// one choke point where a spell or ability's targets are locked — cast,
// activated, put on the stack, or changed while on the stack — ONCE per
// choice, whatever the targets are. A change made by an effect that says it
// triggers nothing (`SpellContext.requestRetarget`'s `withoutTargetsChosen`)
// queues none. Only the `targets-chosen` head reads it, in a hand-written
// descriptor: no grammar rule emits it.

import type {
    EffectOp,
    GameEvent,
    PermanentView,
    TriggerStateView,
    TriggeredAbility,
} from "../../types";
import { withTriggerGate } from "./shared";

export interface TargetsChosenTriggerArgs {
    /** Stable id within the source card's `triggeredAbilities` array. */
    id: string;
    /** Oracle text shown on the stack and in trigger logs (CR 603.3). */
    oracleText: string;
    /** Effect Script (ADR 0045), run with the source's controller and
     *  `$source` bound. */
    effects: EffectOp[];
    /** CR 603.4 check-time predicate. */
    condition?: (
        event: GameEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
}

/** Builds a `TriggeredAbility` listening for `TARGETS_CHOSEN`: "a player" is
 *  any player. */
export function targetsChosenTrigger(
    args: TargetsChosenTriggerArgs
): TriggeredAbility {
    const ability: TriggeredAbility = {
        id: args.id,
        oracleText: args.oracleText,
        event: "TARGETS_CHOSEN",
        matches: (
            event: GameEvent,
            self: PermanentView,
            state?: TriggerStateView
        ): boolean =>
            event.type === "TARGETS_CHOSEN" &&
            (args.condition === undefined ||
                args.condition(event, self, state)),
        effects: args.effects,
    };
    return withTriggerGate(ability, args);
}
