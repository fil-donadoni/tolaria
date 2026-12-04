// `becameAttachedTrigger` — factory for `PERMANENT_ATTACHED` triggered
// abilities on the attachment itself: "whenever this Equipment becomes
// attached to a creature".
//
// CR 701.3a: To attach an Aura, Equipment, or Fortification to an object or
//   player means to take it from where it currently is and put it onto that
//   object or player.
//
// The engine queues ONE `PERMANENT_ATTACHED` per real attach (Equip,
// Reconfigure, the `attach` Op, an entry already attached), and none for an
// attach to the host it is already on (CR 701.3b) — `gre/permanentAttached.ts`.
// The event names exactly one attachment, so the scope test is identity with
// the source; the host's type is the one it had at the attach (CR 603.2).

import type {
    CardType,
    EffectOp,
    GameEvent,
    PermanentView,
    TargetRequirement,
    TriggeredAbility,
    TriggerStateView,
} from "../../types";
import { withTriggerGate } from "./shared";

export interface BecameAttachedTriggerArgs {
    id: string;
    oracleText: string;
    /** The card type the host must have had when the source became attached
     *  to it ("to a creature"). Absent = any host. */
    hostType?: CardType;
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
    /** Effect Script (ADR 0045). The host is `{ ref: "$event.hostPermanent" }`. */
    effects: EffectOp[];
}

/** Builds a `TriggeredAbility` listening for `PERMANENT_ATTACHED` (CR 701.3a)
 *  on the source itself becoming attached. */
export function becameAttachedTrigger(
    args: BecameAttachedTriggerArgs
): TriggeredAbility {
    const ability: TriggeredAbility = {
        id: args.id,
        oracleText: args.oracleText,
        event: "PERMANENT_ATTACHED",
        ...(args.targetRequirement
            ? { targetRequirement: args.targetRequirement }
            : {}),
        matches: (event: GameEvent, self, state) => {
            if (event.type !== "PERMANENT_ATTACHED") return false;
            if (event.attachmentId !== self.id) return false;
            if (
                args.hostType !== undefined &&
                !event.hostTypes.includes(args.hostType)
            )
                return false;
            return args.condition ? args.condition(event, self, state) : true;
        },
        effects: args.effects,
    };
    if (args.interveningIf) {
        const cb = args.interveningIf;
        ability.interveningIf = (event, self, state) =>
            event.type === "PERMANENT_ATTACHED" && cb(event, self, state);
    }
    return withTriggerGate(ability, args);
}
