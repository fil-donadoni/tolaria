// "A source of your choice" — the pool a damage source is chosen from
// (issue #5601, issue #3733).
//
// CR 609.7a: "If an effect requires a player to choose a source of damage,
// they may choose a permanent; a spell on the stack (including a permanent
// spell); any object referred to by an object on the stack, by a replacement
// or prevention effect that's waiting to apply, or by a delayed triggered
// ability that's waiting to trigger (even if that object is no longer in the
// zone it used to be in); or a face-up object in the command zone." The choice
// is NOT targeting (CR 115.1 — targets are declared as the spell or ability is
// put on the stack, and this one is made as the effect is created), so shroud,
// hexproof and protection remove no candidate and choosing one fires no
// "becomes the target" trigger.
//
// ONE authority for the pool, read by every site that would otherwise
// rebuild it: the `pick-source` choice's raise (`SpellContext`'s
// `getDamageSourceChoiceIds`), the submit validator
// (`pendingChoiceSubmitHandlers.ts`), the legal-action enumeration
// (`zonePickEligibility.ts`), the Bot's view of the choice and the client's
// list of the candidates it has no board object for
// (`offBoardSourceCandidates`). A candidate's id is its SOURCE KEY
// (`gre/damageSourceIdentity.ts`), which is what the shield stores.

import type { DamageSourceFilter } from "../cards/filters";
import { matchesDamageSourceFilter } from "../cards/filters";
import { tryGetDefinition } from "../cards";
import type { EmblemInstance, GameEvent } from "../cards/types";
import { isSpellStackItem } from "./constants";
import {
    abilitySourceInstanceId,
    abilitySourceKey,
    isOffBoardSourceId,
    isOnBoardSource,
    offBoardSourceId,
    sourceKeyInstanceId,
} from "./damageSourceIdentity";
import { isFaceDownExile } from "./faceDown";
import { STATIC_EFFECT_CTX } from "./layers";
import type { CardInstanceState, GameState, StackItem } from "./state";
import {
    EVENT_FIELD_KINDS,
    type EventFieldKind,
} from "./triggerEventVocabulary";

/** Where a candidate that is neither a permanent nor a spell is now:
 *  `"command"` is an emblem, `"gone"` an object in no public zone (a token
 *  that ceased to exist, a card back in a hand or library, or one whose card
 *  is a new object on the board, CR 400.7). */
export type OffBoardSourceLocation = "graveyard" | "exile" | "command" | "gone";

/** One candidate the client has no board object to click for. */
export type OffBoardSourceCandidate = {
    /** The candidate's id in `PendingChoice.candidateIds`. */
    id: string;
    /** Definition id, or the emblem registry key for `"command"`. */
    cardId: string;
    location: OffBoardSourceLocation;
};

/** The card object of a definition known only by its id: the characteristics
 *  it prints, under the seat it is attributed to. */
function cardFromDefinition(
    instanceId: string,
    cardId: string,
    controllerId: string
): CardInstanceState | undefined {
    const def = tryGetDefinition(cardId);
    if (!def) return undefined;
    return {
        id: instanceId,
        card: { id: cardId },
        controllerId,
        ownerId: controllerId,
        zone: "graveyard",
        types: def.types.slice(),
        subtypes: (def.subtypes ?? []).slice(),
        staticAbilities: (def.staticAbilities ?? []).slice(),
        isTapped: false,
    };
}

/** CR 114.3 — an emblem has no characteristics but its abilities: no colour,
 *  no type, so no qualified choice offers it. */
function emblemCard(emblem: EmblemInstance): CardInstanceState {
    return {
        id: emblem.id,
        card: { id: emblem.emblemId },
        controllerId: emblem.ownerId,
        ownerId: emblem.ownerId,
        zone: "command",
        types: [],
        subtypes: [],
        staticAbilities: [],
        isTapped: false,
    } as unknown as CardInstanceState;
}

/** CR 608.2h — what an ability on the stack knows of its departed source: the
 *  departure snapshot, else the item, a clone of the source taken as the
 *  ability went on the stack. A source sacrificed as the ability's own cost
 *  was cloned after it left, so its colours and types are the ones recorded
 *  before the payment. */
function lkiFromAbility(item: StackItem): CardInstanceState | undefined {
    const instanceId = abilitySourceInstanceId(item);
    if (item.sourceLki) return { ...item.sourceLki, id: instanceId };
    // A delayed or reflexive ability's item carries no characteristics.
    if (item.delayedTriggerId !== undefined) {
        return cardFromDefinition(
            instanceId,
            (item.card as { id?: string }).id ?? "",
            item.controllerId
        );
    }
    const paid = item.additionalSacrificeSnapshot;
    const lki: CardInstanceState = { ...item, id: instanceId };
    if (paid?.cardInstanceId !== instanceId) return lki;
    return {
        ...lki,
        ...(paid.types ? { types: paid.types.slice() } : {}),
        ...(paid.subtypes ? { subtypes: paid.subtypes.slice() } : {}),
        ...(paid.colors ? { colorOverride: paid.colors.slice() } : {}),
    } as CardInstanceState;
}

/** A card face up in a public pile, wherever its owner is. */
function publicPileCard(
    state: GameState,
    instanceId: string
): { card: CardInstanceState; location: "graveyard" | "exile" } | undefined {
    for (let i = 0; i < state.players.length; i++) {
        const p = state.players[i];
        const inGraveyard = p.graveyard.find((c) => c.id === instanceId);
        if (inGraveyard) return { card: inGraveyard, location: "graveyard" };
        const inExile = p.exile.find((c) => c.id === instanceId);
        // CR 406.3 — a card exiled face down cannot be examined.
        if (inExile && !isFaceDownExile(inExile))
            return { card: inExile, location: "exile" };
    }
    return undefined;
}

/** CR 608.2h — the object that used to answer to `instanceId`, by the best
 *  information the public state still holds. Undefined when it holds none: a
 *  card known only from a hidden zone is never offered. */
function offBoardCard(
    state: GameState,
    instanceId: string
): CardInstanceState | undefined {
    for (let i = state.stack.length - 1; i >= 0; i--) {
        const item = state.stack[i];
        if (isSpellStackItem(item)) continue;
        if (abilitySourceKey(state, item) !== offBoardSourceId(instanceId))
            continue;
        const lki = lkiFromAbility(item);
        if (lki) return lki;
    }
    const pile = publicPileCard(state, instanceId);
    if (pile) return pile.card;
    const dealer = (state.preventionEffects ?? []).find(
        (e) => e.then?.dealer.instanceId === instanceId
    )?.then?.dealer;
    if (dealer) {
        return {
            id: dealer.instanceId,
            card: dealer.cardId === undefined ? {} : { id: dealer.cardId },
            controllerId: dealer.controllerId,
            ownerId: dealer.ownerId,
            zone: "graveyard",
            types: dealer.types.slice(),
            subtypes: dealer.subtypes.slice(),
            staticAbilities: dealer.staticAbilities.slice(),
            isTapped: false,
        };
    }
    const delayed = (state.delayedTriggers ?? []).find(
        (t) => t.sourceInstanceId === instanceId
    );
    if (delayed) {
        return cardFromDefinition(
            instanceId,
            delayed.sourceCardId,
            delayed.controller
        );
    }
    const copiable = state.lastKnownCopiable?.[instanceId];
    return copiable
        ? cardFromDefinition(instanceId, copiable.defId, "")
        : undefined;
}

/** The object a source key names, as the choice or a shield reads it: live on
 *  the board, an emblem, else its last known information (CR 608.2h). */
export function damageSourceCard(
    state: GameState,
    sourceKey: string
): CardInstanceState | undefined {
    if (isOffBoardSourceId(sourceKey)) {
        const card = offBoardCard(state, sourceKeyInstanceId(sourceKey));
        return card && { ...card, id: sourceKey };
    }
    const permanent = state.players
        .flatMap((p) => p.battlefield)
        .find((c) => c.id === sourceKey);
    if (permanent) return permanent;
    const spell = state.stack.find(
        (s) => s.id === sourceKey && isSpellStackItem(s)
    );
    if (spell) return spell;
    const emblem = (state.emblems ?? []).find((e) => e.id === sourceKey);
    return emblem && emblemCard(emblem);
}

/** The objects a firing event names (`EVENT_FIELD_KINDS`) — "that creature",
 *  "that spell". A field that lists objects describes the event rather than
 *  naming what the ability is about. */
function eventReferents(event: GameEvent): string[] {
    const kinds = EVENT_FIELD_KINDS[event.type] as Record<
        string,
        EventFieldKind
    >;
    const values = event as unknown as Record<string, unknown>;
    return Object.keys(kinds).flatMap((field) => {
        const value = values[field];
        if (kinds[field] === "object" && typeof value === "string")
            return [value];
        if (kinds[field] !== "target" || !value) return [];
        const target = value as { type: string; id: string };
        return target.type === "player" ? [] : [target.id];
    });
}

const payloadIds = (
    payload: Record<string, string | string[]> | undefined
): string[] => Object.values(payload ?? {}).flat();

/** Every object one stack item refers to besides its source: its targets, what
 *  its costs were paid with, what it was triggered by, what it captured. */
function stackItemReferents(item: StackItem): string[] {
    return [
        ...(item.targets ?? []).flatMap((t) =>
            t && t.type !== "player" ? [t.id] : []
        ),
        ...(item.additionalSacrificeSnapshot?.cardInstanceId
            ? [item.additionalSacrificeSnapshot.cardInstanceId]
            : []),
        ...(item.costTapped ? [item.costTapped.id] : []),
        ...(item.triggerEvent ? eventReferents(item.triggerEvent) : []),
        ...payloadIds(item.delayedPayload),
    ];
}

/** Every object a waiting replacement or prevention effect, or a waiting
 *  delayed triggered ability, refers to. */
function waitingEffectReferents(state: GameState): string[] {
    return [
        ...(state.preventionEffects ?? []).flatMap((e) => [
            e.sourceInstanceId,
            ...(e.then ? [e.then.dealer.instanceId] : []),
        ]),
        ...(state.sourcePreventionShields ?? []).flatMap(
            (s) => s.sourceIds ?? []
        ),
        ...(state.playerDamagePrevention ?? []).flatMap((s) =>
            s.match.sourceInstanceId === undefined
                ? []
                : [s.match.sourceInstanceId]
        ),
        ...(state.damageRedirections ?? []).flatMap((r) =>
            "sourceInstanceId" in r && r.sourceInstanceId !== undefined
                ? [r.sourceInstanceId]
                : []
        ),
        ...(state.delayedTriggers ?? []).flatMap((t) => [
            ...(t.sourceInstanceId === undefined ? [] : [t.sourceInstanceId]),
            ...(t.watchInstanceId === undefined ? [] : [t.watchInstanceId]),
            ...payloadIds(t.payload),
        ]),
    ];
}

/** CR 609.7a — every object a player may choose as a source of damage, by its
 *  source key. What the stack is about to do leads, TOPMOST first, the order a
 *  chooser reads the threat in: each spell, and the departed source of each
 *  ability (an ability itself is no candidate — its damage is dealt by the
 *  object it came from, CR 113.7). Then each permanent whoever controls it,
 *  then every other object something refers to, then the emblems. The item
 *  whose resolution asks is not a threat, so its own departed source waits
 *  for the later group. */
export function damageSourceChoicePool(state: GameState): CardInstanceState[] {
    const pool: CardInstanceState[] = [];
    const offered = new Set<string>();
    const add = (card: CardInstanceState): void => {
        if (offered.has(card.id)) return;
        offered.add(card.id);
        pool.push(card);
    };
    const offer = (key: string): void => {
        if (offered.has(key)) return;
        const card = damageSourceCard(state, key);
        if (card) add(card);
    };

    const { stack } = state;
    for (let i = stack.length - 1; i >= 0; i--) {
        const item = stack[i];
        if (isSpellStackItem(item)) add(item);
        else if (i < stack.length - 1) {
            const key = abilitySourceKey(state, item);
            if (isOffBoardSourceId(key)) offer(key);
        }
    }
    state.players.forEach((p) => p.battlefield.forEach(add));

    const top = stack[stack.length - 1];
    if (top && !isSpellStackItem(top)) {
        const key = abilitySourceKey(state, top);
        if (isOffBoardSourceId(key)) offer(key);
    }
    const referred = stack
        .slice()
        .reverse()
        .flatMap(stackItemReferents)
        .concat(waitingEffectReferents(state));
    for (let i = 0; i < referred.length; i++) {
        const id = referred[i];
        if (isOffBoardSourceId(id)) offer(id);
        else if (
            !isOnBoardSource(state, id) &&
            !state.players.some((p) => p.id === id) &&
            !(state.emblems ?? []).some((e) => e.id === id)
        )
            offer(offBoardSourceId(id));
    }
    (state.emblems ?? []).forEach((e) => add(emblemCard(e)));
    return pool;
}

/** The ids of {@link damageSourceChoicePool} narrowed by `filter` — "a red
 *  source", "a black or red source" (either colour suffices), "an artifact
 *  source". Read against each object's CURRENT colours (CR 105.2 / 202.2f —
 *  the same layered read a colour target filter uses) and types, or its last
 *  known ones (CR 608.2h), as the choice is made: CR 609.7a — "the source is
 *  chosen when the effect is created". */
export function damageSourceChoiceIds(
    state: GameState,
    filter?: DamageSourceFilter
): string[] {
    return damageSourceChoicePool(state)
        .filter(
            (card) =>
                filter === undefined ||
                matchesDamageSourceFilter(
                    {
                        types: card.types,
                        subtypes: card.subtypes,
                        colors: STATIC_EFFECT_CTX.getColors(card),
                        staticAbilities: card.staticAbilities,
                        controllerId: card.controllerId,
                        instanceId: card.id,
                    },
                    filter
                )
        )
        .map((card) => card.id);
}

/** The candidates of a source choice that are neither a permanent nor a spell,
 *  so that no board object stands for them: what the client lists and the Bot
 *  reads. Public by construction — every one is an object the public state
 *  names. */
export function offBoardSourceCandidates(
    state: GameState,
    candidateIds: readonly string[]
): OffBoardSourceCandidate[] {
    return candidateIds.flatMap((id): OffBoardSourceCandidate[] => {
        const emblem = (state.emblems ?? []).find((e) => e.id === id);
        if (emblem)
            return [{ id, cardId: emblem.emblemId, location: "command" }];
        if (!isOffBoardSourceId(id)) return [];
        const card = damageSourceCard(state, id);
        const cardId = (card?.card as { id?: string } | undefined)?.id;
        if (!cardId) return [];
        const instanceId = sourceKeyInstanceId(id);
        const location = isOnBoardSource(state, instanceId)
            ? "gone"
            : (publicPileCard(state, instanceId)?.location ?? "gone");
        return [{ id, cardId, location }];
    });
}
