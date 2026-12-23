// `doorUnlockedTrigger` — factory for `PERMANENT_HALF_UNLOCKED` triggered
// abilities: "when you unlock this door". CR 709.5h — the ability triggers
// "when that permanent is given the appropriate unlocked designation,
// regardless of whether it was given that designation while entering the
// battlefield or after entering the battlefield". The engine queues ONE
// `PERMANENT_HALF_UNLOCKED` per designation gained, from the one grant
// emitter (`queueUnlockDesignationEvents`, gre/unlock.ts), after the id swap —
// so the door's own text is on the permanent when triggers are collected.
//
// "This door" is the half the ability is printed on: `door` names it, stamped
// by the split derivation (`cards/splitCard.ts`) as it merges the half's text.
// A descriptor reaching this factory without a door matches nothing — an
// unstamped head has no door to be unlocked.

import type { SplitHalfSide } from "../../splitCard";
import type {
    EffectOp,
    GameEvent,
    PermanentView,
    TargetRequirement,
    TriggeredAbility,
    TriggerStateView,
} from "../../types";
import { withTriggerGate } from "./shared";

export interface DoorUnlockedTriggerArgs {
    id: string;
    oracleText: string;
    /** CR 709.5h — the half the ability is printed on. */
    door?: SplitHalfSide;
    /** CR 603.4 check-time predicate. */
    condition?: (
        event: GameEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** CR 603.4 intervening-if, re-checked at resolution. */
    interveningIf?: (
        event: GameEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** CR 603.3d — targets announced as the trigger goes on the stack. */
    targetRequirement?: TargetRequirement;
    /** Effect Script (ADR 0045). */
    effects: EffectOp[];
}

/** Builds a `TriggeredAbility` listening for `PERMANENT_HALF_UNLOCKED`
 *  (CR 709.5h) on the source itself, for the door `args.door`. */
export function doorUnlockedTrigger(
    args: DoorUnlockedTriggerArgs
): TriggeredAbility {
    const ability: TriggeredAbility = {
        id: args.id,
        oracleText: args.oracleText,
        event: "PERMANENT_HALF_UNLOCKED",
        ...(args.targetRequirement
            ? { targetRequirement: args.targetRequirement }
            : {}),
        matches: (event: GameEvent, self, state) => {
            if (event.type !== "PERMANENT_HALF_UNLOCKED") return false;
            if (event.permanentId !== self.id) return false;
            if (args.door === undefined || event.side !== args.door)
                return false;
            return args.condition ? args.condition(event, self, state) : true;
        },
        effects: args.effects,
    };
    if (args.interveningIf) {
        const cb = args.interveningIf;
        ability.interveningIf = (event, self, state) =>
            event.type === "PERMANENT_HALF_UNLOCKED" && cb(event, self, state);
    }
    return withTriggerGate(ability, args);
}
