// `unionTrigger` — "When this creature enters or dies": ONE Oracle line over
// two trigger events the head vocabulary already names, so ONE
// `TriggeredAbility` (CR 603.2 — the ability triggers whenever an event
// matches its trigger event, and this line's trigger event is either). Two
// abilities would put two triggers on the stack for a line that triggers
// once, and price the line twice in the Bot's valuation.
//
// Not a factory of its own: each half is expanded by the factory its head
// names (the descriptor seam, ADR 0182 §2), and this merges the two built
// abilities. The engine needs nothing new — an array `event` and a `matches`
// that discriminates per event is the multi-event shape it already scans.
// CR 603.10a — a half that looks back in time (a dies half) still does: the
// trigger scan finds the departed source in the zone it reached, whichever
// ability on it is listening.

import {
    UNDECIDABLE_TRIGGER_GATE,
    type GameEventType,
    type TriggerGate,
    type TriggeredAbility,
} from "../../types";

/** CR 603.2 — the event types one built ability listens to. */
function eventTypes(ability: TriggeredAbility): readonly GameEventType[] {
    return Array.isArray(ability.event) ? ability.event : [ability.event];
}

/**
 * The fields a half may carry, and how the union reads each. Anything else a
 * factory stamps is refused: a field this merge does not understand would be
 * kept from one half and silently wrong for the other.
 */
const SHARED_KEYS: ReadonlySet<string> = new Set([
    // The descriptor's identity and body, the same object on both halves.
    "id",
    "oracleText",
    "effects",
    "targetRequirement",
]);
const MERGED_KEYS: ReadonlySet<string> = new Set([
    "event",
    "matches",
    "interveningIf",
    "etbAbility",
    "gate",
    "factoryHead",
    "perAttacker",
    "functionsFromOwnDiscard",
]);
/**
 * Restatements a lone phase trigger stamps for the Bot's per-step readers
 * (`phaseTrigger`; the engine never consults them, `matches` is the
 * authority). A union also fires on an event that is not the step, so it is
 * not a phase trigger and the readers must not price it as one: the union
 * drops them, as the `enters-or-upkeep` factory never stamps them.
 */
const DROPPED_KEYS: ReadonlySet<string> = new Set(["phaseScope", "phaseStep"]);

function refuseUnknownKeys(part: TriggeredAbility): void {
    const keys = Object.keys(part);
    for (let i = 0; i < keys.length; i++)
        if (
            !SHARED_KEYS.has(keys[i]) &&
            !MERGED_KEYS.has(keys[i]) &&
            !DROPPED_KEYS.has(keys[i])
        )
            throw new Error(
                `trigger ${part.id}: a union half carries ${keys[i]}, which a union cannot hold for one half only`
            );
}

function refuseDisagreement(
    first: TriggeredAbility,
    second: TriggeredAbility
): void {
    SHARED_KEYS.forEach((key) => {
        if (
            (first as unknown as Record<string, unknown>)[key] !==
            (second as unknown as Record<string, unknown>)[key]
        )
            throw new Error(
                `trigger ${first.id}: the union halves disagree on ${key}`
            );
    });
}

/** Each event type either half listens to, and the halves listening to it. */
function halvesByEvent(
    parts: readonly TriggeredAbility[]
): ReadonlyMap<GameEventType, readonly TriggeredAbility[]> {
    const byEvent = new Map<GameEventType, TriggeredAbility[]>();
    for (let i = 0; i < parts.length; i++) {
        const types = eventTypes(parts[i]);
        for (let j = 0; j < types.length; j++) {
            const listening = byEvent.get(types[j]);
            if (listening === undefined) byEvent.set(types[j], [parts[i]]);
            else listening.push(parts[i]);
        }
    }
    return byEvent;
}

const NONE: readonly TriggeredAbility[] = [];

/**
 * CR 603.4 — the check-time gate the union restates for non-engine readers.
 * Halves gated alike keep that gate; halves gated differently (one gated,
 * one not, or two different gates) leave no single answer a reader could
 * decide without knowing which half fired, so the union is undecidable.
 */
function unionGate(
    first: TriggeredAbility,
    second: TriggeredAbility
): TriggerGate | undefined {
    if (first.gate === second.gate) return first.gate;
    return UNDECIDABLE_TRIGGER_GATE;
}

export interface UnionTriggerArgs {
    /** The two halves, each built by the factory its own head kind names. */
    readonly parts: readonly [TriggeredAbility, TriggeredAbility];
}

/**
 * CR 603.2 — two expanded halves of one Oracle line as one triggered ability:
 * it listens to every event either half does, and an event fires it when a
 * half listening to that event matches it.
 */
export function unionTrigger(args: UnionTriggerArgs): TriggeredAbility {
    const { parts } = args;
    const [first, second] = parts;
    refuseUnknownKeys(first);
    refuseUnknownKeys(second);
    refuseDisagreement(first, second);
    const byEvent = halvesByEvent(parts);
    // CR 508.3a — the per-attacker fan-out is read off the whole ability, so
    // only the half that listens to the declaration may ask for it.
    const fanned = first.perAttacker === true || second.perAttacker === true;
    if (fanned && (byEvent.get("ATTACKERS_DECLARED")?.length ?? 0) > 1)
        throw new Error(
            `trigger ${first.id}: both union halves listen to the attack declaration`
        );
    // CR 702.29c + CR 113.6 — the scan for a discarded card's own triggers
    // reads the whole ability from the zone the card reached, so only the
    // half that asked for it may listen to the discard: a battlefield-only
    // "whenever you discard" half would fire from the graveyard.
    const fromDiscard =
        first.functionsFromOwnDiscard === true ||
        second.functionsFromOwnDiscard === true;
    if (fromDiscard && (byEvent.get("CARD_DISCARDED")?.length ?? 0) > 1)
        throw new Error(
            `trigger ${first.id}: both union halves listen to the discard`
        );
    const listening = (type: GameEventType): readonly TriggeredAbility[] =>
        byEvent.get(type) ?? NONE;
    const gate = unionGate(first, second);
    const union: TriggeredAbility = {
        id: first.id,
        oracleText: first.oracleText,
        event: [...byEvent.keys()],
        // Not an ETB Ability (GLOSSARY.md): the other half fires again with
        // the source long past its entry, so the line is not spent on it.
        etbAbility: false,
        ...(first.effects !== undefined ? { effects: first.effects } : {}),
        ...(first.targetRequirement !== undefined
            ? { targetRequirement: first.targetRequirement }
            : {}),
        ...(gate !== undefined ? { gate } : {}),
        ...(fanned ? { perAttacker: true as const } : {}),
        ...(fromDiscard ? { functionsFromOwnDiscard: true as const } : {}),
        ...(first.factoryHead !== undefined || second.factoryHead !== undefined
            ? {
                  factoryHead: {
                      union: [
                          first.factoryHead ?? {},
                          second.factoryHead ?? {},
                      ],
                  },
              }
            : {}),
        matches: (event, self, state) =>
            listening(event.type).some((p) => p.matches(event, self, state)),
    };
    // CR 603.4 — the intervening "if" is re-checked as the ability resolves,
    // through the half that listens to the event it triggered on.
    if (first.interveningIf !== undefined || second.interveningIf !== undefined)
        union.interveningIf = (event, self, state) =>
            listening(event.type).some(
                (p) =>
                    p.interveningIf === undefined ||
                    p.interveningIf(event, self, state)
            );
    return union;
}
