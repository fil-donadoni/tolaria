// CR 603.7b — the trigger event of a "Whenever <event> this turn, …" delayed
// trigger. The event is a Trigger Head (ADR 0182), the same data a printed
// triggered ability carries, so what fires it is decided by the same expansion
// (`resolveCompiledTrigger`) and never by a second reading of the head.

import {
    resolveCompiledTrigger,
    type TriggerHead,
} from "../cards/compiledTriggers";
import type { PermanentView, TriggeredAbility } from "../cards/types";
import type { DelayedTriggerInstance } from "./state/declarations";

/** Expanded heads by their JSON: a head is immutable data, and a saved or
 *  cloned state holds a fresh copy of it each time. */
const EXPANDED = new Map<string, TriggeredAbility>();

/** The ability whose `event` and `matches` say when `head` fires. */
export function delayedHeadAbility(head: TriggerHead): TriggeredAbility {
    const key = JSON.stringify(head);
    let ability = EXPANDED.get(key);
    if (ability === undefined) {
        ability = resolveCompiledTrigger({
            id: "this-turn-whenever",
            oracleText: "",
            head,
            effects: [],
        });
        EXPANDED.set(key, ability);
    }
    return ability;
}

/** The engine events `head` listens to, or `null` when it is no head the
 *  expansion knows. */
export function delayedHeadEvents(head: unknown): readonly string[] | null {
    if (typeof head !== "object" || head === null || !("kind" in head))
        return null;
    try {
        const { event } = delayedHeadAbility(head as TriggerHead);
        return Array.isArray(event) ? event : [event];
    } catch {
        return null;
    }
}

/** The `self` a head's scope is read against. The ability belongs to no
 *  permanent on the battlefield (CR 603.7d — its source may be a spell long
 *  gone), so only who controls it (CR 603.7d / 603.7e) and which object
 *  created it are known. */
export function delayedTriggerSelf(t: DelayedTriggerInstance): PermanentView {
    return {
        id: t.sourceInstanceId ?? t.id,
        controllerId: t.controller,
        ownerId: t.controller,
        types: [],
        subtypes: [],
        isTapped: false,
        card: { id: t.sourceCardId },
    } as PermanentView;
}
