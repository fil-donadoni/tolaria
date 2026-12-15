// `selfGraveyardEntryTrigger` — "when <this> is put into a graveyard from
// anywhere" (CR 603.6c / 113.6k): the self form of `graveyardEntryTrigger`.
//
// The source IS the card that moved. CR 603.6c: "from anywhere" is never a
// leaves-the-battlefield ability, so it does not look back in time — the card
// is read in the graveyard it reached (CR 603.10) and the ability functions
// there (CR 113.6k), whatever zone it came from: the battlefield, a hand, a
// library, the stack. A card redirected elsewhere (CR 614) never arrived and
// is not in that graveyard to be scanned.
//
// The events are `GRAVEYARD_ENTRY_EVENTS`, which partition every arrival, so
// one move fires the ability once. The battlefield leg is `PERMANENT_LEFT`,
// not `CREATURE_DIED`: a permanent that is no creature as it goes is put into
// a graveyard all the same, and a dying creature emits both.

import type {
    EffectOp,
    GameEvent,
    PermanentView,
    TargetRequirement,
    TriggeredAbility,
    TriggerStateView,
} from "../../types";
import {
    GRAVEYARD_ENTRY_EVENTS,
    graveyardEntryOf,
} from "./graveyardEntryTrigger";
import { withTriggerGate } from "./shared";

export interface SelfGraveyardEntryTriggerArgs {
    id: string;
    oracleText: string;
    targetRequirement?: TargetRequirement;
    /** CR 603.4 check-time predicate. */
    condition?: (
        event: GameEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** CR 603.4 intervening-if, re-checked as the ability resolves. */
    interveningIf?: (
        event: GameEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    effects: EffectOp[];
}

export function selfGraveyardEntryTrigger(
    args: SelfGraveyardEntryTriggerArgs
): TriggeredAbility {
    const { id, oracleText, targetRequirement, condition, interveningIf } =
        args;
    const ability: TriggeredAbility = {
        id,
        oracleText,
        event: [...GRAVEYARD_ENTRY_EVENTS],
        // CR 113.6k — functions while the source sits in the graveyard.
        zone: "graveyard",
        matches: (event, self, state) =>
            graveyardEntryOf(event)?.cardInstanceId === self.id &&
            (condition === undefined || condition(event, self, state)),
        effects: args.effects,
    };
    if (interveningIf !== undefined) ability.interveningIf = interveningIf;
    if (targetRequirement !== undefined)
        ability.targetRequirement = targetRequirement;
    return withTriggerGate(ability, args);
}
