// `counterRemovedTrigger` — declarative factory for "when the last <counter>
// counter is removed from this permanent / card" (CR 702.63a's Vanishing
// sacrifice, CR 702.62a's Suspend cast, and the cards that print the sentence
// outright).
//
// Listens to `COUNTER_REMOVED`, emitted once per removal by
// `SpellContext.removeCounter` with how many of that kind REMAIN after it, so
// "the last one" is the removal that leaves `remaining === 0` — however the
// counter leaves (an upkeep tick or any other effect). The source is the only
// scope the vocabulary reads yet: the counters are removed from the object
// the ability is printed on.
//
// CR 113.6b — an ability that states the zone it functions in functions only
// there: `zone: "exile"` is Suspend's "if it's exiled" home and a printed
// "while it's exiled"; the trigger scan reads the source in that zone only.

import type {
    CounterRemovedEvent,
    EffectOp,
    GameEvent,
    PermanentView,
    SpellContext,
    TriggerStateView,
    TriggeredAbility,
} from "../../types";
import { withTriggerGate } from "./shared";

export interface CounterRemovedTriggerArgs {
    /** Stable id within the source card's `triggeredAbilities` array. */
    id: string;
    /** Oracle text shown on the stack and in trigger logs (CR 603.3a). */
    oracleText: string;
    /** The object the counters are removed from: the source itself. */
    scope: "self";
    /** The kind of counter removed (case-sensitive, e.g. "time"). */
    counterType: string;
    /** "the LAST <counter> counter": only the removal that leaves none of
     *  that kind on the object. */
    last: true;
    /** CR 113.6b — the zone the ability functions from, when not the
     *  battlefield. */
    zone?: "graveyard" | "exile";
    /** CR 603.4 check-time predicate, after the head's own tests pass. */
    condition?: (
        event: CounterRemovedEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** CR 603.4 intervening-if: checked as the counter is removed and again
     *  as the ability resolves. */
    interveningIf?: (
        event: CounterRemovedEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** Imperative resolution body (a keyword's own). Mutually exclusive with
     *  `effects`. */
    resolve?: (ctx: SpellContext, event: CounterRemovedEvent) => void;
    /** ADR 0045 — the resolution effect as an Effect Script. */
    effects?: EffectOp[];
    /** AI-only shadow of an imperative body (PRD #1423), never executed. */
    aiEffects?: EffectOp[];
}

export function counterRemovedTrigger(
    args: CounterRemovedTriggerArgs
): TriggeredAbility {
    if ((args.resolve === undefined) === (args.effects === undefined)) {
        throw new Error(
            `counterRemovedTrigger(${args.id}): supply exactly one of resolve / effects`
        );
    }
    // CR 603.2 — the trigger event: this object's counters of the named kind
    // removed, down to none of them.
    const removedLast = (
        event: CounterRemovedEvent,
        self: PermanentView
    ): boolean =>
        event.instanceId === self.id &&
        event.counterType === args.counterType &&
        event.remaining === 0;
    const { condition, interveningIf } = args;
    const ability: TriggeredAbility = {
        id: args.id,
        oracleText: args.oracleText,
        event: "COUNTER_REMOVED",
        matches: (event: GameEvent, self, state) => {
            if (event.type !== "COUNTER_REMOVED") return false;
            if (!removedLast(event, self)) return false;
            if (condition && !condition(event, self, state)) return false;
            // CR 603.4 — an intervening "if" is checked as the event occurs,
            // so the ability never triggers when it is already false.
            if (interveningIf && !interveningIf(event, self, state))
                return false;
            return true;
        },
        ...(args.zone !== undefined ? { zone: args.zone } : {}),
        ...(args.aiEffects !== undefined ? { aiEffects: args.aiEffects } : {}),
    };
    if (interveningIf) {
        ability.interveningIf = (event, self, state) =>
            event.type === "COUNTER_REMOVED" &&
            interveningIf(event, self, state);
    }
    const imperative = args.resolve;
    if (imperative) {
        ability.resolve = (ctx, event) => {
            if (event.type !== "COUNTER_REMOVED") return;
            imperative(ctx, event);
        };
    } else {
        ability.effects = args.effects;
    }
    return withTriggerGate(ability, args);
}
