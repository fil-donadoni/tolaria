// Which OBJECT a damage source is (CR 609.7a / 113.7 / 400.7) — the identity a
// "source of your choice" shield names, and the identity a damage event is
// matched by.
//
// An instance id is not that identity. It is never reallocated, so the
// permanent that left the battlefield and the one that came back under the
// same id are two objects (CR 400.7); and a triggered ability's damage carries
// its own fresh stack id, though the object dealing it is the ability's source
// (CR 113.7, 609.7a — "damage dealt as the result of a spell or ability").
//
// So a SOURCE KEY is one of two strings:
//  - the bare instance id: the permanent, the spell on the stack or the emblem
//    that answers to it now;
//  - `offBoardSourceId(id)`: the object an ability or a waiting effect still
//    refers to that is none of those — a sacrificed creature, a resolved
//    spell, a card in a graveyard (CR 609.7a, "even if that object is no
//    longer in the zone it used to be in").
// `gre/damageSourceChoice.ts` offers keys, the shields store them, and
// `shieldNamesDamageSource` is the one comparison.

import { isSpellStackItem } from "./constants";
import type { GameState, StackItem } from "./state";

const OFF_BOARD_PREFIX = "offboard:";

export function offBoardSourceId(instanceId: string): string {
    return OFF_BOARD_PREFIX + instanceId;
}

export function isOffBoardSourceId(key: string): boolean {
    return key.startsWith(OFF_BOARD_PREFIX);
}

/** The instance id a source key is about, whichever of its two forms it is. */
export function sourceKeyInstanceId(key: string): string {
    return isOffBoardSourceId(key) ? key.slice(OFF_BOARD_PREFIX.length) : key;
}

type SourceIdentityItem = Pick<
    StackItem,
    "id" | "abilityId" | "triggeredAbilityId" | "delayedTriggerId"
> &
    Partial<
        Pick<
            StackItem,
            | "triggerSourceId"
            | "delayedOrigin"
            | "sourceLki"
            | "emblemSourceId"
            | "additionalSacrificeSnapshot"
            | "triggerEvent"
        >
    >;

/** The slice of a state the identity reads: structural, so the client Bot's
 *  combat evaluation runs it on the wire projection too. */
export interface DamageSourceStateView {
    players: ReadonlyArray<{ battlefield: ReadonlyArray<{ id: string }> }>;
    stack?: ReadonlyArray<SourceIdentityItem>;
}

function isPermanentId(state: DamageSourceStateView, id: string): boolean {
    return state.players.some((p) => p.battlefield.some((c) => c.id === id));
}

/** Does a permanent or a spell on the stack answer to `id` right now? */
export function isOnBoardSource(
    state: DamageSourceStateView,
    id: string
): boolean {
    return (
        isPermanentId(state, id) ||
        (state.stack ?? []).some((s) => s.id === id && isSpellStackItem(s))
    );
}

/** CR 113.7 — the instance id of the object an ability on the stack came from.
 *  An activated ability's item is a clone of its source and keeps its id; a
 *  triggered one records it, a delayed one through the object that created it
 *  (CR 603.7d). */
export function abilitySourceInstanceId(item: SourceIdentityItem): string {
    return (
        item.triggerSourceId ?? item.delayedOrigin?.sourceInstanceId ?? item.id
    );
}

/** Was the ability triggered by its own source leaving the battlefield
 *  (CR 603.10a)? The source left before the ability existed, so no departure
 *  snapshot was stamped on it. */
function triggeredByOwnDeparture(
    item: SourceIdentityItem,
    sourceId: string
): boolean {
    const event = item.triggerEvent;
    return (
        (event?.type === "CREATURE_DIED" &&
            event.creatureInstanceId === sourceId) ||
        (event?.type === "PERMANENT_LEFT" && event.instanceId === sourceId)
    );
}

/** The source key of an ability on the stack. Its source is off the board when
 *  nothing there answers to the id, and also when something does but is a NEW
 *  object (CR 400.7): the ability recorded its source's departure
 *  (`sourceLki`), was triggered by it, or sacrificed it as its own cost. */
export function abilitySourceKey(
    state: DamageSourceStateView,
    item: SourceIdentityItem
): string {
    const id = abilitySourceInstanceId(item);
    // An emblem stays in the command zone: it has no departure to read.
    if (item.emblemSourceId !== undefined) return id;
    const departed =
        item.sourceLki !== undefined ||
        item.additionalSacrificeSnapshot?.cardInstanceId === id ||
        triggeredByOwnDeparture(item, id) ||
        !isOnBoardSource(state, id);
    return departed ? offBoardSourceId(id) : id;
}

/** The stack item a damage event's `sourceInstanceId` names, if the event is
 *  an ability's or a spell's. The RESOLVING item (the top one) wins over a
 *  same-id permanent — an activated ability shares its source's id — and any
 *  other item loses to it: while something above is resolving, a permanent
 *  dealing damage deals it itself. */
export function damageEventStackItem<T extends SourceIdentityItem>(
    state: {
        players: DamageSourceStateView["players"];
        stack?: ReadonlyArray<T>;
    },
    eventSourceId: string
): T | undefined {
    const stack = state.stack ?? [];
    const top = stack[stack.length - 1];
    if (top?.id === eventSourceId) return top;
    if (isPermanentId(state, eventSourceId)) return undefined;
    return stack.find((s) => s.id === eventSourceId);
}

/** The source key of the object dealing a damage event. An event whose source
 *  is nowhere on the board is dealt by last known information (CR 608.2h — a
 *  prevention effect's additional damage, CR 615.5). */
export function damageEventSourceKey(
    state: DamageSourceStateView,
    eventSourceId: string
): string {
    const item = damageEventStackItem(state, eventSourceId);
    if (item) {
        return isSpellStackItem(item) ? item.id : abilitySourceKey(state, item);
    }
    return isPermanentId(state, eventSourceId)
        ? eventSourceId
        : offBoardSourceId(eventSourceId);
}

/** CR 609.7a — is the object dealing this damage the one a shield names? A
 *  permanent or spell chosen while it was on the board and gone since is still
 *  the same object, until something NEW answers to its id. */
export function shieldNamesDamageSource(
    state: DamageSourceStateView,
    shieldSourceKey: string,
    eventSourceId: string
): boolean {
    const eventKey = damageEventSourceKey(state, eventSourceId);
    if (eventKey === shieldSourceKey) return true;
    return (
        isOffBoardSourceId(eventKey) &&
        sourceKeyInstanceId(eventKey) === shieldSourceKey &&
        !isOnBoardSource(state, shieldSourceKey)
    );
}

/** Can the object that USED to answer to `instanceId` still deal damage — an
 *  ability of its on the stack, a delayed trigger it created, or a shield
 *  whose additional damage it deals (CR 615.5)? */
function departedSourceStillReferred(
    state: GameState,
    instanceId: string
): boolean {
    return (
        state.stack.some(
            (item) =>
                !isSpellStackItem(item) &&
                abilitySourceInstanceId(item) === instanceId
        ) ||
        (state.delayedTriggers ?? []).some(
            (t) => t.sourceInstanceId === instanceId
        ) ||
        (state.preventionEffects ?? []).some(
            (e) => e.then?.dealer.instanceId === instanceId
        )
    );
}

/** CR 400.7 — the card `instanceId` is becoming a NEW object: it is being cast,
 *  or put onto the battlefield other than by the resolution of its own spell
 *  (CR 400.7c — a chosen spell stays the chosen source as the permanent it
 *  becomes). Every shield naming the old object under that id moves to its
 *  off-board key, or goes when nothing can deal damage for that object any
 *  more. Call it before the new object is on the board. */
export function retireDamageSource(state: GameState, instanceId: string): void {
    const kept = departedSourceStillReferred(state, instanceId)
        ? offBoardSourceId(instanceId)
        : undefined;
    const names = (key: string | undefined): boolean =>
        key !== undefined && sourceKeyInstanceId(key) === instanceId;
    const orUndefined = <T>(list: T[]): T[] | undefined =>
        list.length > 0 ? list : undefined;

    const effects = state.preventionEffects;
    if (effects?.some((e) => names(e.sourceInstanceId))) {
        state.preventionEffects = orUndefined(
            effects.flatMap((e) =>
                !names(e.sourceInstanceId)
                    ? [e]
                    : kept === undefined
                      ? []
                      : [{ ...e, sourceInstanceId: kept }]
            )
        );
    }

    const shields = state.sourcePreventionShields;
    if (shields?.some((s) => s.sourceIds?.some(names))) {
        state.sourcePreventionShields = orUndefined(
            shields.flatMap((s) => {
                if (!s.sourceIds?.some(names)) return [s];
                const sourceIds = s.sourceIds.flatMap((id) =>
                    !names(id) ? [id] : kept === undefined ? [] : [kept]
                );
                return sourceIds.length > 0 || s.match
                    ? [{ ...s, sourceIds }]
                    : [];
            })
        );
    }

    const perPlayer = state.playerDamagePrevention;
    if (perPlayer?.some((s) => names(s.match.sourceInstanceId))) {
        state.playerDamagePrevention = orUndefined(
            perPlayer.flatMap((s) =>
                !names(s.match.sourceInstanceId)
                    ? [s]
                    : kept === undefined
                      ? []
                      : [
                            {
                                ...s,
                                match: { ...s.match, sourceInstanceId: kept },
                            },
                        ]
            )
        );
    }

    const redirections = state.damageRedirections;
    if (
        redirections?.some(
            (r) => "sourceInstanceId" in r && names(r.sourceInstanceId)
        )
    ) {
        state.damageRedirections = orUndefined(
            redirections.flatMap((r) =>
                !("sourceInstanceId" in r) || !names(r.sourceInstanceId)
                    ? [r]
                    : kept === undefined
                      ? []
                      : [{ ...r, sourceInstanceId: kept }]
            )
        );
    }
}
