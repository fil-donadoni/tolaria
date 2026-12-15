// `attackerUnblockedTrigger` — factory for `ATTACKER_UNBLOCKED` triggered
// abilities: "whenever this creature attacks and isn't blocked". CR 509.1h —
// once blockers are declared, every attacker that no creature blocks is
// "unblocked", and the engine emits ONE `ATTACKER_UNBLOCKED` per such attacker
// (`gre/phases.ts`). The event names exactly one creature, so the subject is
// the shared `PermanentScope` tested against it (CR 109.2): the source itself
// ("whenever this creature attacks and isn't blocked", the default), its Aura
// host ("whenever ENCHANTED creature attacks and isn't blocked", CR 303.4b), a
// creature its controller controls or one an opponent controls. All of one
// declaration's events reach the trigger scan in one batch, so "one or more …
// aren't blocked" is `oncePerEventBatch` (CR 603.2c).

import type {
    EffectOp,
    GameEvent,
    PermanentView,
    TargetRequirement,
    TriggeredAbility,
    TriggerStateView,
} from "../../types";
import {
    attacksAPlayer,
    matchesPermanentScope,
    type PermanentScope,
    withTriggerGate,
} from "./shared";

export interface AttackerUnblockedTriggerArgs {
    id: string;
    oracleText: string;
    /** Source-relative scope (CR 109.2) of the unblocked attacker. Absent is
     *  the source itself. */
    scope?: PermanentScope;
    /** CR 508.3a — "attacks A PLAYER / YOU and isn't blocked": the attacker
     *  attacks a player, not a planeswalker or a battle. With an `opponents`
     *  scope that player is the ability's controller (CR 506.2, two-player).
     *  No state view to read fails closed. */
    attacking?: "player";
    /** CR 603.2c — "whenever ONE OR MORE creatures … aren't blocked": the
     *  block declaration fires the ability once, not once per unblocked
     *  attacker (`TriggeredAbility.oncePerEventBatch`). */
    oncePerEventBatch?: true;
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
    /** CR 113.6b — the zone the ability functions from, when not the
     *  battlefield: a resolved card watching from its graveyard, the
     *  engine's stand-in for an "until end of turn, whenever …" trigger
     *  its spell created (CR 603.7a). */
    zone?: "graveyard";
}

/** Builds a `TriggeredAbility` listening for `ATTACKER_UNBLOCKED`
 *  (CR 509.1h) on the attacker `scope` names. */
export function attackerUnblockedTrigger(
    args: AttackerUnblockedTriggerArgs
): TriggeredAbility {
    const ability: TriggeredAbility = {
        id: args.id,
        oracleText: args.oracleText,
        event: "ATTACKER_UNBLOCKED",
        ...(args.zone !== undefined ? { zone: args.zone } : {}),
        ...(args.targetRequirement
            ? { targetRequirement: args.targetRequirement }
            : {}),
        ...(args.oncePerEventBatch === true ? { oncePerEventBatch: true } : {}),
        matches: (event: GameEvent, self, state) => {
            if (event.type !== "ATTACKER_UNBLOCKED") return false;
            if (
                !matchesPermanentScope(
                    args.scope ?? "self",
                    {
                        instanceId: event.attackerId,
                        controllerId: event.attackerControllerId,
                    },
                    self
                )
            )
                return false;
            if (
                args.attacking === "player" &&
                !attacksAPlayer(event.attackerId, state)
            )
                return false;
            return args.condition ? args.condition(event, self, state) : true;
        },
        effects: args.effects,
    };
    if (args.interveningIf) {
        const cb = args.interveningIf;
        ability.interveningIf = (event, self, state) =>
            event.type === "ATTACKER_UNBLOCKED" && cb(event, self, state);
    }
    return withTriggerGate(ability, args);
}
