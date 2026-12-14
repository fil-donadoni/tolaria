// `becameMonstrousTrigger` — factory for `PERMANENT_BECAME_MONSTROUS`
// triggered abilities: "when this creature becomes monstrous". CR 701.37a —
// the monstrosity action puts its counters on a permanent that isn't
// monstrous and it becomes monstrous; the engine queues ONE
// `PERMANENT_BECAME_MONSTROUS` for that transition only
// (`becomeMonstrousOnCard`, gre/state.ts), never for a monstrosity on a
// permanent that already is, so the trigger fires once per object (CR 701.37b
// keeps the designation until the permanent leaves the battlefield). The
// event names the one permanent, with its controller, so the head takes the
// shared permanent scope.

import type {
    EffectOp,
    GameEvent,
    PermanentView,
    TargetRequirement,
    TriggeredAbility,
    TriggerStateView,
} from "../../types";
import {
    matchesPermanentScope,
    type PermanentScope,
    withTriggerGate,
} from "./shared";

export interface BecameMonstrousTriggerArgs {
    id: string;
    oracleText: string;
    /** Source-relative scope, tested against the permanent that became
     *  monstrous and its controller at that moment (CR 109.5 — "you" is the
     *  source's controller). */
    scope: PermanentScope;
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

/** Builds a `TriggeredAbility` listening for `PERMANENT_BECAME_MONSTROUS`
 *  (CR 701.37a) on a permanent in the head's scope. */
export function becameMonstrousTrigger(
    args: BecameMonstrousTriggerArgs
): TriggeredAbility {
    const ability: TriggeredAbility = {
        id: args.id,
        oracleText: args.oracleText,
        event: "PERMANENT_BECAME_MONSTROUS",
        ...(args.targetRequirement
            ? { targetRequirement: args.targetRequirement }
            : {}),
        matches: (event: GameEvent, self, state) => {
            if (event.type !== "PERMANENT_BECAME_MONSTROUS") return false;
            if (!matchesPermanentScope(args.scope, event, self)) return false;
            return args.condition ? args.condition(event, self, state) : true;
        },
        effects: args.effects,
    };
    if (args.interveningIf) {
        const cb = args.interveningIf;
        ability.interveningIf = (event, self, state) =>
            event.type === "PERMANENT_BECAME_MONSTROUS" &&
            cb(event, self, state);
    }
    return withTriggerGate(ability, args);
}
