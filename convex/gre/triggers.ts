// Trigger scan and stack push (CR 603).
//
// Flow: the engine applies a game action that emits one or more `GameEvent`s,
// then calls `collectTriggers` which returns one StackItem per (permanent,
// ability, event) match. Caller appends them to the stack and restarts
// priority from the active player.
//
// APNAP ordering of SIMULTANEOUS same-controller triggers (CR 603.3b, ADR 0058)
// is handled by `placeTriggersOnStack` below: `collectTriggers` builds the batch
// in collection order (active player's permanents first, then opponents', in
// battlefield-declaration order), and the placement helper lets each controller
// order their own slice before the batch lands on the stack.

import type {
    EffectOp,
    EmblemInstance,
    GameEvent,
    GameEventType,
    PermanentView,
    StateCheckEvent,
    TargetRequirement,
    TriggerGrantPayload,
    TriggeredAbility,
} from "../cards/types";
import { tryGetDefinition } from "../cards";
import { MONARCH_DESIGNATION, SPEED_DESIGNATION } from "../cards/designations";
import { INLINE_DELAYED_TRIGGER_ID } from "./effects/interpreter";
import { delayedHeadAbility, delayedTriggerSelf } from "./delayedTriggerHead";
import { occurredBeforeDelayed } from "./delayedTriggerOrder";
import { tryGetEmblemDefinition } from "../cards/emblems";
import type {
    CardInstanceState,
    DelayedTriggerInstance,
    GameState,
    PendingChoice,
    StackItem,
} from "./state/declarations";
import { getPlayer, allocInstanceId } from "./lookup";
import { indicatedActionTaken } from "./oncePerTurnAction";
import { buildEncodedCardTrigger } from "./cipher";
import { buildMiracleTrigger } from "./miracle";
import { isFaceDownExile } from "./faceDown";
import { stackTransformStamp } from "./transform";
import {
    effectiveTriggeredAbilities,
    findTriggeredAbility,
    lookBackSelf,
    mayHaveTriggeredAbilityOn,
} from "./copy";
import { raiseTriggerTargetSelection } from "./rules";
import { withoutSuppressedTriggerEvents } from "./triggerSuppression";
import { lookBackEventsBeforeEntry } from "./entryLookBackCutoff";
import {
    attackWatchFirings,
    watchedCreatureAttacksMonarch,
    UNTIL_NEXT_TURN_ATTACK_WATCHES,
} from "./attackWatch";

/** Builds the StackItem a fired delayed triggered ability resolves from (CR
 *  603.7a, ADR 0048). Shared by the phase-boundary fire path
 *  (`fireDelayedTriggers`, phases.ts) and the instance leave-watch fire path
 *  (`collectTriggers`, issue #731): an INLINE-body instance carries its Effect
 *  Script + payload onto the stack item, so resolution needs no card-def
 *  lookup. */
export function buildDelayedTriggerStackItem(
    state: GameState,
    t: DelayedTriggerInstance
): StackItem {
    return {
        id: allocInstanceId(state),
        card: { id: t.sourceCardId },
        controllerId: t.controller,
        ownerId: t.controller,
        zone: "stack",
        types: [],
        subtypes: [],
        staticAbilities: [],
        isTapped: false,
        castById: t.controller,
        delayedTriggerId: t.triggerId,
        // A COPY, never the instance's own object: a repeating timing keeps its
        // instance queued after firing, and the CR 400.7 capture scrub
        // (`dropDelayedCapturesOfNewObject`) must be able to treat the
        // pending instance and the resolving stack item separately — as they
        // already are after a save/reload.
        delayedPayload: { ...t.payload },
        // ADR 0048 — an inline-body instance carries its Effect Script onto the
        // stack item, so resolution needs no card-def lookup.
        ...(t.effects ? { delayedEffects: t.effects } : {}),
        // ADR 0048 — an inline delayed trigger's oracle text is not on any card
        // def (its id is the constant INLINE_DELAYED_TRIGGER_ID), so carry it
        // onto the stack item for the client to render the ability tile.
        ...(t.oracleText ? { delayedOracleText: t.oracleText } : {}),
        // CR 603.3d — the ability's own targets, announced as it is placed
        // (`raiseTriggerTargetSelection`), by the seam a reflexive trigger uses.
        ...(t.targetRequirement
            ? { inlineTargetRequirement: t.targetRequirement }
            : {}),
        // CR 701.27g (issue #3249) — carry the creation moment and the
        // creating permanent, so a transform instruction in the body can tell
        // whether its own source has transformed since.
        ...delayedOriginOf(t),
    };
}

/** `delayed-N` → `{ delayedOrigin: { seq: N, sourceInstanceId } }`, or nothing
 *  for an instance whose id does not carry its creation counter. Every
 *  scheduler mints the id as `delayed-${state.nextDelayedSeq}` right after
 *  incrementing the counter, so N IS the creation moment. */
function delayedOriginOf(
    t: DelayedTriggerInstance
): Pick<StackItem, "delayedOrigin"> {
    const match = /^delayed-(\d+)$/.exec(t.id);
    if (!match) return {};
    return {
        delayedOrigin: {
            seq: Number(match[1]),
            ...(t.sourceInstanceId
                ? { sourceInstanceId: t.sourceInstanceId }
                : {}),
        },
    };
}

/** CR 726.2 (issue #1199) — the monarch's inherent end-step draw is a real
 *  TRIGGERED ABILITY that USES THE STACK ("At the beginning of the monarch's
 *  end step, that player draws a card"), NOT an immediate turn-based action:
 *  both players receive priority and may respond before it resolves, and — per
 *  the official ruling — the player who was the monarch when it triggered draws
 *  even if the monarch designation changes hands before it resolves. The
 *  ability has no source and is controlled by that monarch (CR 113.8), captured
 *  here as `controllerId`/`castById` so the draw stays pinned to them.
 *
 *  Built as an inline-body delayed-trigger stack item (ADR 0048): the `draw` Op
 *  rides ON the item (`delayedEffects`, no card-def lookup) and routes through
 *  the unified draw seam (CR 614, ADR 0061) at resolution, so a draw
 *  replacement (Zur's Weirding) still applies. `player: "controller"` resolves
 *  to the pinned monarch via `buildSpellContext`. */
export function buildMonarchDrawStackItem(
    state: GameState,
    monarchId: string
): StackItem {
    const draw: EffectOp = { op: "draw", player: "controller", count: 1 };
    // Cosmetic per-source art (issue #1305, ADR 0140 §6, issue #4120): the
    // marker themes to the card that crowned this monarch (Forth Eorlingas →
    // LTR "The Monarch", Palace Jailer → the Conspiracy one), the way a
    // token's art matches its producer. The engine only stamps the crowning
    // card's Card ID as the opaque `sourcePrintId` — the client picks the
    // Token Print. No themed source (a CR 726.2 combat-damage steal) → none,
    // and the designation's global marker shows.
    return {
        id: allocInstanceId(state),
        card: { id: "" },
        controllerId: monarchId,
        ownerId: monarchId,
        zone: "stack",
        types: [],
        subtypes: [],
        staticAbilities: [],
        isTapped: false,
        castById: monarchId,
        delayedTriggerId: INLINE_DELAYED_TRIGGER_ID,
        delayedEffects: [draw],
        delayedOracleText:
            "At the beginning of the monarch's end step, that player draws a card.",
        // Cosmetic: keys the Monarch marker art + name for the stack tile
        // (a card-less inline trigger would otherwise render an empty tile).
        designationId: MONARCH_DESIGNATION.id,
        ...(state.monarchSourceCardId
            ? { sourcePrintId: state.monarchSourceCardId }
            : {}),
    };
}

/** CR 702.179d — the inherent speed trigger on the stack: "This ability has no
 *  source and is controlled by that player", so like the monarch's draw it is
 *  card-less, and its designation gives the stack tile its marker art. It waits
 *  in the reflexive queue and so is flagged `reflexiveTrigger`: an ability its
 *  controller may order against the rest of the batch (CR 603.3b), never one the
 *  engine places by itself. The increase lives on the resolver
 *  (`resolveSpeedIncrease`), which re-reads the intervening if (CR 603.4). */
export function buildSpeedIncreaseStackItem(
    state: GameState,
    controllerId: string
): StackItem {
    return {
        id: allocInstanceId(state),
        card: { id: "" },
        controllerId,
        ownerId: controllerId,
        zone: "stack",
        types: [],
        subtypes: [],
        staticAbilities: [],
        isTapped: false,
        castById: controllerId,
        delayedTriggerId: INLINE_DELAYED_TRIGGER_ID,
        delayedEffects: [],
        delayedOracleText:
            "Whenever one or more opponents lose life during your turn, if your speed is less than 4, your speed increases by 1. This ability triggers only once each turn.",
        reflexiveTrigger: true,
        designationId: SPEED_DESIGNATION.id,
    };
}

/** CR 107.3m — whether the firing batch is `self` entering the battlefield:
 *  the one trigger whose X is the X of the spell that became it. */
function entersAsSelf(self: CardInstanceState, events: GameEvent[]): boolean {
    for (let i = 0; i < events.length; i++) {
        const event = events[i];
        if (event.type === "PERMANENT_ENTERED" && event.instanceId === self.id)
            return true;
    }
    return false;
}

/** Builds a StackItem representing a triggered ability on the stack.
 *  `events` is the firing batch (always at least one member); the first member
 *  rides `triggerEvent` for the singular-event paths, and — for a
 *  `oncePerEventBatch` ability that fired on several events at once — the whole
 *  set rides `triggerEventBatch` so a batch-aware resolver can enumerate every
 *  member (CR 603.3b, issue #2954).
 *
 *  Exported for the scenario REBUILD (issue #3516): a declared `trigger` entry
 *  is put on the stack through this same primitive, never a hand-built item,
 *  so the CR 113.7a id pairing, the CR 603.3c/d stale-spread strips and the
 *  CR 701.27g transform stamp are the engine's own rather than a literal that
 *  drifts from it. */
export function buildTriggerItem(
    state: GameState,
    self: CardInstanceState,
    triggeredAbilityId: string,
    events: GameEvent[],
    /** CR 611.2c (issue #3379) — the frozen payload of the grant the ability
     *  came from (`TriggeredAbility.grantPayload`); resolution re-binds it as
     *  the body's initial environment, the `delayedPayload` contract. */
    grantPayload?: TriggerGrantPayload
): StackItem {
    return {
        ...self,
        id: allocInstanceId(state),
        zone: "stack",
        castById: self.controllerId,
        triggeredAbilityId,
        triggerSourceId: self.id,
        triggerEvent: events[0],
        ...(events.length > 1 ? { triggerEventBatch: events } : {}),
        // CR 603.3d — a triggered ability's targets are chosen when it is put
        // on the stack, never inherited from its source. A source on the
        // battlefield no longer carries its spell's `targets`
        // (`stripSpellAnnouncement`), but a source still ON the stack does, so
        // the key is cleared here for every source, and the resolution-time
        // legality gate (CR 608.2b) never fizzles the trigger against a target
        // that was never its own. Targeted triggers set their own `targets`
        // after this builder runs.
        targets: undefined,
        // CR 107.3m — "if an object's enters-the-battlefield triggered ability
        // … refers to X, and the spell that became that object as it resolved
        // had a value of X chosen …, the value of X for that ability is the
        // same as the value of X for that spell, although the value of X for
        // that permanent is 0." So the X of the permanent's OWN enter trigger
        // is the spell's, read off the typed `chosenXOnCast` snapshot (the
        // spell's raw `chosenX` does not ride the object off the stack,
        // `stripSpellAnnouncement`), and every other trigger it puts on the
        // stack has none.
        chosenX: entersAsSelf(self, events) ? self.chosenXOnCast : undefined,
        // CR 603.3c / 700.2b (issue #2461) — the SAME stale-spread hazard for
        // the MODE. A battlefield permanent legitimately carries an
        // instance-level `chosenModeId` (its own modal cast:
        // `resetStackTransientState` strips it only on a non-battlefield exit,
        // because `getEffectiveStaticEffects` reads it there), and `...self`
        // would copy that id onto its trigger — which
        // `raiseTriggerModeAnnouncement` reads as "already announced" and skips,
        // so a modal trigger would go to resolution with a mode nobody chose
        // and resolve as nothing. The mode is announced as the ability is put
        // on the stack, never inherited. (ADR 0094: the announcement now
        // lives on `chosenModeIds`, which a permanent never carries, but the
        // permanent-domain id is still stripped so it cannot ride the item.)
        ...({ chosenModeId: undefined } as object),
        chosenModeIds: undefined,
        // CR 701.27g (issue #3537) — the moment this ability is put onto the
        // stack, as its source and that source's transform count.
        stackTransformStamp: stackTransformStamp(self),
        // CR 610.3b — the crown-change epoch at the moment this ability
        // triggered, so an "until an opponent becomes the monarch" exile can
        // tell at resolution whether its event already occurred.
        ...(state.monarchCrownings
            ? { monarchCrowningsAtTrigger: state.monarchCrownings }
            : {}),
        ...(grantPayload ? { delayedPayload: { ...grantPayload } } : {}),
    };
}

/** CR 702.35a — builds the synthetic reflexive triggered ability StackItem a
 *  card discarded via Madness puts on the stack ("When this card is discarded
 *  and exiled this way, its owner may cast it..."). Engine-owned: it carries no
 *  card-def ability, only the `madnessTrigger` marker (the exiled card's id),
 *  which `resolveTopOfStack` reads to open the owner's cast window. Controlled
 *  by the card's owner. */
export function buildMadnessReflexiveTrigger(
    state: GameState,
    card: CardInstanceState,
    ownerId: string
): StackItem {
    return {
        id: allocInstanceId(state),
        card: { id: (card.card as { id?: string }).id ?? "" },
        controllerId: ownerId,
        ownerId,
        zone: "stack",
        types: [],
        subtypes: [],
        staticAbilities: [],
        isTapped: false,
        castById: ownerId,
        madnessTrigger: card.id,
    };
}

/** CR 702.88a — builds the synthetic reflexive triggered ability StackItem a
 *  fired Rebound delayed trigger puts on the stack ("At the beginning of your
 *  next upkeep, you may cast this spell from exile..."). Engine-owned: it
 *  carries no card-def ability, only the `reboundTrigger` marker (the exiled
 *  card's id), which `resolveTopOfStack` reads to open the caster's cast
 *  window. Controlled by the card's caster (its owner in every shipped
 *  case — Rebound has no "control change" variant). Mirrors
 *  `buildMadnessReflexiveTrigger`; called from `fireDelayedTriggers`
 *  (phases.ts) instead of `collectTriggers`, since Rebound's window opens at
 *  a scheduled phase boundary rather than immediately off a discard event. */
export function buildReboundReflexiveTrigger(
    state: GameState,
    card: CardInstanceState,
    casterId: string
): StackItem {
    return {
        id: allocInstanceId(state),
        card: { id: (card.card as { id?: string }).id ?? "" },
        controllerId: casterId,
        ownerId: casterId,
        zone: "stack",
        types: [],
        subtypes: [],
        staticAbilities: [],
        isTapped: false,
        castById: casterId,
        reboundTrigger: card.id,
    };
}

/** CR 702.185a — builds the synthetic StackItem for a fired WARP delayed
 *  trigger ("exile the permanent this spell becomes at the beginning of the
 *  next end step"). Engine-owned like `buildReboundReflexiveTrigger` above: the
 *  ability belongs to the keyword, not to any card-def `triggeredAbilities`
 *  entry, so the item carries only the `warpTrigger` marker (the watched
 *  permanent's instance id) and `resolveTopOfStackInner` dispatches on it.
 *
 *  The subject is named by ID and re-found at RESOLUTION, never captured here:
 *  the permanent can still leave (or leave and return — CR 400.7) between this
 *  trigger going on the stack and resolving, and `applyWarpExile` is what asks
 *  whether the object under that id is still the same one.
 *
 *  `controllerId` is the delayed ability's OWN controller (CR 603.7d — the
 *  player who controlled the warp spell as it resolved), which is what decides
 *  APNAP ordering against any other trigger at the same end step. The RECAST
 *  permission it opens names the card's OWNER instead (CR 702.185a), and
 *  `applyWarpExile` reads that off the exiled card — two clauses about two
 *  different players, answered separately. */
export function buildWarpExileTrigger(
    state: GameState,
    permanentCardId: string,
    permanentInstanceId: string,
    controllerId: string,
    /** The delayed instance's `triggerId` (`WARP_EXILE_TRIGGER_ID` or
     *  `DASH_RETURN_TRIGGER_ID`). Stamped as `delayedTriggerId` so the item is
     *  an ABILITY, not a spell (`isSpellStackItem`): Stifle can target it and a
     *  Counterspell cannot, CR 603.7 / 113.1. */
    triggerId: string = "warp-exile"
): StackItem {
    return {
        delayedTriggerId: triggerId,
        id: allocInstanceId(state),
        card: { id: permanentCardId },
        controllerId,
        ownerId: controllerId,
        zone: "stack",
        types: [],
        subtypes: [],
        staticAbilities: [],
        isTapped: false,
        castById: controllerId,
        warpTrigger: permanentInstanceId,
    };
}

/** CR 114 (issue #1221) — a source-less synthetic `PermanentView` standing in
 *  for a command-zone emblem, passed as `self` to an emblem triggered ability's
 *  `matches` predicate. `controllerId`/`ownerId` are the emblem's owner
 *  (CR 114.3), so a "whenever you cast a spell" predicate (comparing the event's
 *  caster to `self.controllerId`) scopes to the emblem's owner. */
function emblemAsTriggerSelf(emblem: EmblemInstance): PermanentView {
    return {
        id: emblem.id,
        controllerId: emblem.ownerId,
        ownerId: emblem.ownerId,
        types: [],
        subtypes: [],
        isTapped: false,
        // Registry-keyed like a card's `card.id`, for any predicate that reads
        // the source's underlying definition.
        card: { id: emblem.emblemId },
    } as PermanentView;
}

/** CR 114 — builds the source-less StackItem for a triggered ability that fired
 *  from a command-zone emblem. Mirrors `buildMadnessReflexiveTrigger`: no
 *  battlefield permanent is spread in. `emblemSourceId` (the emblem's registry
 *  key) tells `resolveTopOfStack` to resolve the ability from the emblem
 *  registry; `triggerSourceId` pins the emblem instance for LKI. Controlled by
 *  the emblem's owner. Issue #1221.
 *
 *  An emblem has no `CardDefinition`, so `raiseTriggerTargetSelection`'s normal
 *  `findTriggeredAbility` lookup (which reads the CARD registry) can't see a
 *  targeted emblem ability's `targetRequirement`. Ride it on the stack item via
 *  `inlineTargetRequirement` — the same seam a reflexive trigger uses (CR
 *  603.3d) — so a targeting emblem (Chandra's −7: "deals 5 damage to any
 *  target", issue #1478) gets its target chosen exactly like a card-def
 *  trigger. Omitted for a non-targeting emblem. */
function buildEmblemTriggerItem(
    state: GameState,
    emblem: EmblemInstance,
    triggeredAbilityId: string,
    event: GameEvent,
    targetRequirement?: TargetRequirement
): StackItem {
    return {
        id: allocInstanceId(state),
        card: { id: emblem.emblemId },
        controllerId: emblem.ownerId,
        ownerId: emblem.ownerId,
        zone: "stack",
        types: [],
        subtypes: [],
        staticAbilities: [],
        isTapped: false,
        castById: emblem.ownerId,
        triggeredAbilityId,
        triggerSourceId: emblem.id,
        triggerEvent: event,
        emblemSourceId: emblem.emblemId,
        ...(targetRequirement
            ? { inlineTargetRequirement: targetRequirement }
            : {}),
    };
}

/** True if `type` is one of the event kinds `ability` fires on — a scalar
 *  `event` compared directly, an array `event` (a single Oracle line spanning
 *  several engine events, e.g. "put into a graveyard from anywhere") tested for
 *  membership. CR 603.2. */
export function triggerHandlesEventType(
    ability: TriggeredAbility,
    type: GameEventType
): boolean {
    return Array.isArray(ability.event)
        ? ability.event.includes(type)
        : ability.event === type;
}

/**
 * CR 508.3a — the events ONE ability is offered, given how its head counts.
 *
 * `ATTACKERS_DECLARED` carries the whole declare-attackers batch as a single
 * event (CR 508.1m), which is what "Whenever [a player] attacks" (CR 508.3d)
 * and "whenever one or more creatures you control attack" want: one firing
 * however many creatures were declared. "Whenever [a creature] attacks"
 * (CR 508.3a) wants one firing PER creature, each naming its own — so a
 * `perAttacker` ability is handed one SYNTHETIC single-attacker
 * `ATTACKERS_DECLARED` per declared attacker instead.
 *
 * The synthetic event is the same shape the batch already has with a length-1
 * `attackerIds`, which is exactly what the `combatant` / `soleAttacker`
 * `EVENT_FIELD_REGISTRY` rows flatten (ADR 0049) — the same construction the
 * `until-next-turn-creature-attacks-you` delayed timing uses below, rather
 * than a second spelling of it. The ability's own `matches` then does the
 * scope test per attacker with no change: it already filters `attackerIds`.
 *
 * Every other event passes through untouched, so a `perAttacker` ability with
 * an array `event` ("attacks or blocks") still sees its per-creature
 * `BLOCKER_DECLARED` events as emitted — that side is already one per creature
 * (CR 509.3a), so there is nothing to fan out.
 */
function firingEvents(
    ability: TriggeredAbility,
    events: GameEvent[]
): GameEvent[] {
    if (ability.perAttacker !== true) return events;
    const out: GameEvent[] = [];
    for (let i = 0; i < events.length; i++) {
        const event = events[i];
        if (event.type !== "ATTACKERS_DECLARED") {
            out.push(event);
            continue;
        }
        const attackerIdList = event.attackerIds;
        for (let j = 0; j < attackerIdList.length; j++) {
            const attackerId = attackerIdList[j];
            out.push({
                type: "ATTACKERS_DECLARED",
                attackingPlayerId: event.attackingPlayerId,
                attackerIds: [attackerId],
            });
        }
    }
    return out;
}

/** True if `ability` has already triggered its per-turn maximum on this exact
 *  source object (CR 603.2 — "this ability triggers only twice each turn"), or
 *  its source has already taken its once-each-turn action (CR 603.2h).
 *  Uncapped abilities (the overwhelming majority) always return false. The
 *  tally is per PERMANENT INSTANCE, so a battlefield-wide grant gives each
 *  recipient its own quota. */
function triggerCapReached(
    permanent: CardInstanceState,
    ability: TriggeredAbility
): boolean {
    // CR 603.2h — "Do this only once each turn": gated on the indicated
    // action having been TAKEN, not on how often the ability fired.
    if (indicatedActionTaken(permanent, ability)) return true;
    const max = ability.maxTriggersPerTurn;
    if (max === undefined) return false;
    return (permanent.triggersThisTurn?.[ability.id] ?? 0) >= max;
}

/** Records that `ability` triggered once on `permanent` this turn (CR 603.2).
 *  No-op for an uncapped ability so the common path allocates nothing — the
 *  tally exists only to serve `maxTriggersPerTurn`. Reset at the turn boundary
 *  by `resetPerTurnCounters` (gre/phases.ts). */
function noteTriggerFired(
    permanent: CardInstanceState,
    ability: TriggeredAbility
): void {
    if (ability.maxTriggersPerTurn === undefined) return;
    const tally: Record<string, number> = permanent.triggersThisTurn ?? {};
    tally[ability.id] = (tally[ability.id] ?? 0) + 1;
    permanent.triggersThisTurn = tally;
}

/** CR 113.8 — a card in a graveyard or exile has no controller, so its
 *  trigger (and the "you" its condition reads, CR 109.5) is its owner's,
 *  whoever controlled the permanent it was. */
function asOwnersCard(card: CardInstanceState): CardInstanceState {
    return card.controllerId === card.ownerId
        ? card
        : { ...card, controllerId: card.ownerId };
}

/** CR 113.6b — the triggers of one card sitting in `zone` whose abilities
 *  state that they function from there (`TriggeredAbility.zone`). The
 *  graveyard and exile scans of `collectTriggers` share it. */
function collectZoneTriggers(
    state: GameState,
    events: GameEvent[],
    card: CardInstanceState,
    zone: "graveyard" | "exile",
    out: StackItem[]
): void {
    const cardId = (card.card as { id?: string }).id;
    if (!cardId) return;
    const abilities = tryGetDefinition(cardId)?.triggeredAbilities;
    if (!abilities || abilities.length === 0) return;
    const source = asOwnersCard(card);
    for (let i = 0; i < abilities.length; i++) {
        const ability = abilities[i];
        if (ability.zone !== zone) continue;
        for (let j = 0; j < events.length; j++) {
            const event = events[j];
            if (!triggerHandlesEventType(ability, event.type)) continue;
            if (!ability.matches(event, source, state)) continue;
            out.push(
                buildTriggerItem(
                    state,
                    source,
                    ability.id,
                    [event],
                    ability.grantPayload
                )
            );
        }
    }
}

/** CR 603.7a / 603.7b — the `control-lost` pass of `collectTriggers`: each
 *  watch fires on the first event of the batch in which its controller stops
 *  controlling the watched permanent (a control change away from them, or a
 *  departure while theirs), is pushed onto `out` and dequeued. A departure
 *  under another controller drops the watch unfired — read off the RAW batch,
 *  since a suppressed departure still ends the object (CR 400.7). Returns the
 *  delayed triggers that stay queued. */
function fireControlLostWatches(
    state: GameState,
    events: readonly GameEvent[],
    rawEvents: readonly GameEvent[],
    out: StackItem[]
): DelayedTriggerInstance[] | undefined {
    const remaining: DelayedTriggerInstance[] = [];
    const pending = state.delayedTriggers ?? [];
    for (let i = 0; i < pending.length; i++) {
        const t = pending[i];
        if (t.timing !== "control-lost" || t.watchInstanceId === undefined) {
            remaining.push(t);
            continue;
        }
        const watched = t.watchInstanceId;
        const lost = events.find(
            (e) =>
                (e.type === "PERMANENT_CONTROL_CHANGED" &&
                    e.instanceId === watched &&
                    e.previousControllerId === t.controller &&
                    e.controllerId !== t.controller) ||
                (e.type === "PERMANENT_LEFT" &&
                    e.instanceId === watched &&
                    e.controllerId === t.controller)
        );
        if (lost) {
            out.push(buildDelayedTriggerStackItem(state, t));
            continue;
        }
        const gone = rawEvents.some(
            (e) => e.type === "PERMANENT_LEFT" && e.instanceId === watched
        );
        if (!gone) remaining.push(t);
    }
    return remaining.length > 0 ? remaining : undefined;
}

/** Scans all battlefield permanents for triggered abilities matching `events`.
 *  Returns new StackItems in the order they should be placed on the stack.
 *
 *  CR 603.10: a triggered ability fires based on whether the source had the
 *  ability when the trigger condition arose, even if the source has since
 *  left the battlefield (e.g. Fungusaur taking lethal damage — its
 *  "is dealt damage" trigger should still go on the stack). To honor that,
 *  we also scan creatures that died in this same trigger batch (their ids
 *  are carried in CREATURE_DIED events) by looking them up in the relevant
 *  player's graveyard. The trigger lands on the stack and resolves with
 *  last-known information; effect primitives that target a non-battlefield
 *  permanent simply no-op. */
export function collectTriggers(
    state: GameState,
    rawEvents: GameEvent[]
): StackItem[] {
    if (rawEvents.length === 0) return [];
    // CR 603.2 — the entering / dying events a `trigger-suppression` static
    // stops from causing abilities to trigger are gone before any scan, so
    // every source below — battlefield, zone, emblem, delayed — sees the same
    // batch. `rawEvents` still LOCATES look-back sources and drives the
    // CR 400.7 watch drops: a suppressed death is still a departure.
    const events = withoutSuppressedTriggerEvents(state, rawEvents);

    const active = getPlayer(state, state.activePlayerId);
    const opponents = state.players.filter(
        (p) => p.id !== state.activePlayerId
    );
    const ordered = [active].concat(opponents);

    const recentlyDead = new Set<string>();
    // CR 603.10 — PERMANENT_LEFT triggers on the leaving permanent itself
    // ("when this Aura leaves the battlefield, ...") need to find the source
    // in its destination zone. Track (instanceId → toZone) so we know which
    // zone to scan for each id.
    const recentlyLeft = new Map<
        string,
        "graveyard" | "exile" | "hand" | "library"
    >();
    for (let j = 0; j < rawEvents.length; j++) {
        const ev = rawEvents[j];
        if (ev.type === "CREATURE_DIED") {
            recentlyDead.add(ev.creatureInstanceId);
        } else if (ev.type === "PERMANENT_LEFT") {
            recentlyLeft.set(ev.instanceId, ev.toZone);
        }
    }
    // The departures that may still FIRE a watch: the raw sets less the
    // suppressed deaths (the same set when nothing was suppressed).
    let firingDead: ReadonlySet<string> = recentlyDead;
    let firingLeft: Pick<ReadonlySet<string>, "has" | "size"> = recentlyLeft;
    if (events !== rawEvents) {
        const dead = new Set<string>();
        const left = new Set<string>();
        for (let j = 0; j < events.length; j++) {
            const ev = events[j];
            if (ev.type === "CREATURE_DIED") {
                dead.add(ev.creatureInstanceId);
            } else if (ev.type === "PERMANENT_LEFT") {
                left.add(ev.instanceId);
            }
        }
        firingDead = dead;
        firingLeft = left;
    }

    // CR 603.10a — the source OBJECTS this scan found in a destination zone,
    // and so the exact set that owes the look-back (`lookBackSelf`) rather than
    // a read of the object sitting there. Keyed by reference, never by instance
    // id: a permanent blinked and returned WITHIN this same batch (Ephemerate,
    // Displacer Kitten) is back on the battlefield wearing the SAME id — ids
    // are never reallocated (`removePermanentTo`, `gre/state.ts`) — and
    // `GameState.lastKnownCopiable` is pruned only at cleanup (CR 514), so an
    // id-keyed test would route a LIVE permanent through the look-back and
    // evaluate it as the object it was before the blink: a morph's ETB trigger
    // suppressed, a returned-transformed permanent's front face firing.
    const lookBackSources = new Set<CardInstanceState>();
    // CR 603.10a — a permanent that entered partway through this batch never
    // sees a departure that happened before it existed (`entryLookBackCutoff`).
    // Read off `rawEvents` and matched by reference against `events`:
    // `withoutSuppressedTriggerEvents` keeps the original event objects, and
    // a suppressed entry (CR 603.2) still puts the permanent on the
    // battlefield, so it still cuts.
    const beforeEntry = lookBackEventsBeforeEntry(rawEvents);

    const out: StackItem[] = [];
    /** One source's battlefield-zone triggered abilities against the batch,
     *  as `permanent` (the object the rules see). `skip` / `only` bound which
     *  events that object existed for (CR 603.10a, `entryLookBackCutoff`). */
    const scanSource = (
        source: CardInstanceState,
        permanent: CardInstanceState,
        skip: ReadonlySet<GameEvent> | undefined,
        only: ReadonlySet<GameEvent> | undefined
    ): void => {
        const sees = (event: GameEvent): boolean =>
            !(skip?.has(event) ?? false) && (only?.has(event) ?? true);
        const cardId = (permanent.card as { id?: string }).id;
        if (!cardId) return;
        // CR 707.9d — includes abilities retained through a copy effect
        // (Vesuvan Doppelganger's upkeep re-copy).
        const abilities = effectiveTriggeredAbilities(permanent);
        if (abilities.length === 0) return;
        for (let m = 0; m < abilities.length; m++) {
            const ability = abilities[m];
            // Battlefield-zone abilities only here; graveyard-zone
            // abilities (zone: "graveyard") are scanned separately below.
            if (ability.zone) continue;
            // CR 603.3b — "whenever one or more X" abilities collapse
            // every matching event in this batch into a single trigger
            // (see `TriggeredAbility.oncePerEventBatch`); everything else
            // fires once per matching event, as before. For the
            // batch-collapsed ability, ALL matching events ride the ONE
            // trigger item (`triggerEventBatch`, issue #2954) so a
            // batch-aware resolver (Twilight Diviner's "copy one of them")
            // can enumerate the whole set rather than only the first.
            if (ability.oncePerEventBatch) {
                const matching: GameEvent[] = [];
                for (let i2 = 0; i2 < events.length; i2++) {
                    const event = events[i2];
                    if (!triggerHandlesEventType(ability, event.type)) continue;
                    if (!sees(event)) continue;
                    // CR 603.2 — the per-turn cap is checked per event, so
                    // a reached cap empties the batch (no trigger fires).
                    if (triggerCapReached(source, ability)) continue;
                    if (!ability.matches(event, permanent, state)) continue;
                    matching.push(event);
                }
                if (matching.length > 0) {
                    noteTriggerFired(source, ability);
                    out.push(
                        buildTriggerItem(
                            state,
                            permanent,
                            ability.id,
                            matching,
                            ability.grantPayload
                        )
                    );
                }
                continue;
            }
            // CR 508.3a — a per-attacker ability sees the declaration
            // fanned out into one synthetic single-attacker event per
            // declared creature, so the loop below fires it once per
            // attacker and each firing names its own (`$event.combatant`).
            // Every other ability sees the batch exactly as emitted.
            const eventList = firingEvents(ability, events);
            for (let i2 = 0; i2 < eventList.length; i2++) {
                const event = eventList[i2];
                if (!triggerHandlesEventType(ability, event.type)) continue;
                if (!sees(event)) continue;
                // CR 603.2 — "this ability triggers only N times each turn"
                // (Nadu, Winged Wisdom). The cap is checked BEFORE
                // `matches`, so an over-quota ability never fires: no stack
                // item is created, which is the difference between this and
                // a trigger that goes on the stack and then fizzles.
                if (triggerCapReached(source, ability)) continue;
                if (!ability.matches(event, permanent, state)) continue;
                noteTriggerFired(source, ability);
                out.push(
                    buildTriggerItem(
                        state,
                        permanent,
                        ability.id,
                        [event],
                        ability.grantPayload
                    )
                );
            }
        }
    };

    for (let j = 0; j < ordered.length; j++) {
        const player = ordered[j];
        const sources: CardInstanceState[] = player.battlefield.slice();
        if (recentlyDead.size > 0) {
            const cList = player.graveyard;
            for (let k = 0; k < cList.length; k++) {
                const c = cList[k];
                if (!recentlyDead.has(c.id)) continue;
                sources.push(c);
                lookBackSources.add(c);
            }
        }
        if (recentlyLeft.size > 0) {
            // CR 603.10 last-known-information: the leaving permanent has
            // already been moved to its destination zone. Scan each zone
            // referenced by recentlyLeft.toZone so an aura that just hit
            // the graveyard can still place its LTB-trigger on the stack.
            const visitedIds = new Set<string>();
            recentlyLeft.forEach((zone, id) => {
                if (visitedIds.has(id)) return;
                const pile =
                    zone === "graveyard"
                        ? player.graveyard
                        : zone === "exile"
                          ? player.exile
                          : zone === "hand"
                            ? player.hand
                            : player.library;
                for (let i = 0; i < pile.length; i++) {
                    const c = pile[i];
                    if (c.id === id && !sources.includes(c)) {
                        sources.push(c);
                        lookBackSources.add(c);
                        visitedIds.add(id);
                        break;
                    }
                }
            });
        }
        for (let k = 0; k < sources.length; k++) {
            const source = sources[k];
            // CR 603.10 / 603.10a — a source that has just LEFT the
            // battlefield contributes the triggers of what it WAS there, not
            // of the printed card the departure funnel's copy / transform /
            // face-down reverts restored on the way out (issue #2967). The
            // view is the same reference for every other source, and a
            // battlefield-resident permanent is never in `lookBackSources` at
            // all, so nothing about one changes here.
            //
            // `permanent` is the object the RULES see — the ability list, the
            // `self` every predicate receives, and the identity
            // `buildTriggerItem` spreads onto the stack item, so the ability
            // is still findable at resolution (`findTriggeredAbility` reads
            // the item's own `card.id`). `source` stays the LIVE instance, and
            // is what the CR 603.2 per-turn cap is read from and written to: a
            // count noted on the throwaway view would be dropped on the floor.
            const permanent = lookBackSources.has(source)
                ? lookBackSelf(state, source)
                : source;
            // CR 603.10a — a permanent that entered partway through this
            // batch sees none of the look-back events before its entry; the
            // ones its EARLIER objects (same id, flickered) saw are evaluated
            // against the look-back view (`entryLookBackCutoff`), first — they
            // happened first, so they take a per-turn cap first.
            // A source already found in a destination zone is that view.
            const cutoff = beforeEntry.get(source.id);
            if (cutoff && cutoff.oldObjectSees.size > 0) {
                scanSource(
                    source,
                    lookBackSources.has(source)
                        ? permanent
                        : lookBackSelf(state, source),
                    undefined,
                    cutoff.oldObjectSees
                );
            }
            scanSource(source, permanent, cutoff?.unseen, undefined);
        }
    }

    // CR 113.6b — abilities that state the zone they function in: the
    // graveyard (Nether Shadow's upkeep self-reanimation) or exile (a card
    // waiting there with counters, ticked by its own upkeep trigger — All
    // Hallow's Eve). ONE scan for both zones, each pile read only for the
    // abilities opted into it via `zone`. The trigger's
    // `matches`/`interveningIf` inspects card position via `TriggerStateView`.
    // A face-down exiled card has no characteristics (CR 406.3a), so it
    // contributes nothing.
    for (let j = 0; j < ordered.length; j++) {
        const player = ordered[j];
        const zonePiles = [
            ["graveyard", player.graveyard],
            ["exile", player.exile],
        ] as const;
        for (let k = 0; k < zonePiles.length; k++) {
            const [zone, pile] = zonePiles[k];
            const cardList = pile;
            for (let m = 0; m < cardList.length; m++) {
                const card = cardList[m];
                if (zone === "exile" && isFaceDownExile(card)) continue;
                collectZoneTriggers(state, events, card, zone, out);
            }
        }
    }

    // CR 114 (issue #1221) — command-zone emblems' triggered abilities. Emblems
    // have no permanent source, so they are scanned here with a synthetic
    // owner-scoped `self`. APNAP grouping is applied later in
    // `placeTriggersOnStack` (which buckets by `controllerId`), so collection
    // order here need not be APNAP-perfect.
    const emblemList = state.emblems ?? [];
    for (let j = 0; j < emblemList.length; j++) {
        const emblem = emblemList[j];
        const abilities = tryGetEmblemDefinition(
            emblem.emblemId
        )?.triggeredAbilities;
        if (!abilities || abilities.length === 0) continue;
        const self = emblemAsTriggerSelf(emblem);
        for (let k = 0; k < abilities.length; k++) {
            const ability = abilities[k];
            let firedThisBatch = false;
            for (let m = 0; m < events.length; m++) {
                const event = events[m];
                if (!triggerHandlesEventType(ability, event.type)) continue;
                if (ability.oncePerEventBatch && firedThisBatch) continue;
                if (!ability.matches(event, self, state)) continue;
                firedThisBatch = true;
                out.push(
                    buildEmblemTriggerItem(
                        state,
                        emblem,
                        ability.id,
                        event,
                        ability.targetRequirement
                    )
                );
            }
        }
    }

    // CR 603.7a / 603.10 (issues #731 / #1470) — instance leave-watch delayed
    // triggers. A `timing: "leaves-battlefield"` delayed trigger fires when its
    // watched instance leaves the battlefield ("when THAT creature leaves the
    // battlefield this turn, …"); `"leaves-battlefield-indefinite"` is the same
    // watch with no turn bound (earthbend N — "when it dies or is
    // exiled, return it to the battlefield tapped"), and diverges at the
    // CLEANUP purge (phases.ts) and in its destinations. The this-turn watch
    // fires on ANY zone change off the battlefield. The indefinite one fires
    // only on a departure to the graveyard or to exile (CR 701.66a "dies or
    // is put into exile"; a `graveyardDestinationFor` redirect reads as the
    // exile it became); a bounce or a tuck fires nothing and ENDS the watch,
    // since the land that comes back is a new object (CR 400.7). Match each
    // pending watch against the PERMANENT_LEFT ids in this same event batch,
    // push the matched triggers onto the stack (as delayed-trigger
    // StackItems, resolved through the inline-body path), and remove the
    // fired instances from the pending list so they can't fire twice.
    if (state.delayedTriggers?.length && firingLeft.size > 0) {
        const remaining: DelayedTriggerInstance[] = [];
        const tList = state.delayedTriggers;
        for (let j = 0; j < tList.length; j++) {
            const t = tList[j];
            const departed =
                (t.timing === "leaves-battlefield" ||
                    t.timing === "leaves-battlefield-indefinite") &&
                t.watchInstanceId !== undefined &&
                firingLeft.has(t.watchInstanceId);
            if (!departed) {
                remaining.push(t);
                continue;
            }
            const toZone = recentlyLeft.get(t.watchInstanceId!);
            if (
                t.timing === "leaves-battlefield" ||
                toZone === "graveyard" ||
                toZone === "exile"
            ) {
                out.push(buildDelayedTriggerStackItem(state, t));
            }
        }
        state.delayedTriggers = remaining.length > 0 ? remaining : undefined;
    }

    // CR 603.7a / 603.7b — "when you lose control of this creature" watches
    // (`control-lost`): fire when the trigger's controller stops controlling
    // the watched permanent, by a control change away from them or by its
    // leaving the battlefield while theirs; a departure under another
    // controller ends the watch unfired (CR 400.7).
    if (state.delayedTriggers?.some((t) => t.timing === "control-lost")) {
        state.delayedTriggers = fireControlLostWatches(
            state,
            events,
            rawEvents,
            out
        );
    }

    // CR 603.7a / 700.4 — instance DIES-watch delayed triggers. A
    // `timing: "dies"` instance ("When that creature dies this turn, …" —
    // Sandals of Abdallah) is the leave-watch above narrowed to ONE departure:
    // put into a graveyard from the battlefield. It matches the watched id
    // against this batch's CREATURE_DIED ids (`recentlyDead`), never
    // PERMANENT_LEFT, so a bounce or an exile leaves it pending until CLEANUP
    // purges it (the "this turn" bound, CR 514.2). Dequeued by firing.
    // The death rides onto the stack item (CR 603.10a), so the body reads what
    // it recorded: the card, its last controller, its power.
    if (state.delayedTriggers?.length && firingDead.size > 0) {
        const remaining: DelayedTriggerInstance[] = [];
        const tList2 = state.delayedTriggers;
        for (let j = 0; j < tList2.length; j++) {
            const t = tList2[j];
            const death =
                t.timing === "dies" &&
                t.watchInstanceId !== undefined &&
                firingDead.has(t.watchInstanceId)
                    ? events.find(
                          (e) =>
                              e.type === "CREATURE_DIED" &&
                              e.creatureInstanceId === t.watchInstanceId
                      )
                    : undefined;
            if (death) {
                out.push({
                    ...buildDelayedTriggerStackItem(state, t),
                    triggerEvent: death,
                });
            } else {
                remaining.push(t);
            }
        }
        state.delayedTriggers = remaining.length > 0 ? remaining : undefined;
    }

    // CR 603.7a / 509.1h — instance UNBLOCKED-ATTACK watch delayed triggers.
    // An `timing: "attacks-unblocked"` instance ("This turn, when target
    // creature you control attacks and isn't blocked, …" — Delif's Cone /
    // Cube) fires when its watched instance is among the attackers that went
    // unblocked, i.e. on that instance's ATTACKER_UNBLOCKED event, emitted
    // once per unblocked attacker when blockers are confirmed. Same shape as
    // the leave-watch above — matched against the ids in THIS event batch,
    // dequeued by firing ("when", not "whenever") so it can't fire twice, and
    // purged at CLEANUP if it never fired (the "this turn" bound, CR 514.2).
    const unblockedAttackerIds = new Set<string>();
    for (let j = 0; j < events.length; j++) {
        const ev = events[j];
        if (ev.type === "ATTACKER_UNBLOCKED")
            unblockedAttackerIds.add(ev.attackerId);
    }
    if (state.delayedTriggers?.length && unblockedAttackerIds.size > 0) {
        const remaining: DelayedTriggerInstance[] = [];
        const tList3 = state.delayedTriggers;
        for (let j = 0; j < tList3.length; j++) {
            const t = tList3[j];
            const fires =
                t.timing === "attacks-unblocked" &&
                t.watchInstanceId !== undefined &&
                unblockedAttackerIds.has(t.watchInstanceId);
            if (fires) {
                out.push(buildDelayedTriggerStackItem(state, t));
            } else {
                remaining.push(t);
            }
        }
        state.delayedTriggers = remaining.length > 0 ? remaining : undefined;
    }

    // CR 603.7d / 603.10 (issue #884) — repeating combat-event delayed
    // triggers: a `timing: "this-turn-creature-blocks"` instance (Battle Cry)
    // fires once per BLOCKERS_CONFIRMED event in THIS batch, for the rest of
    // the turn — unlike every other delayed-trigger timing, it is NOT removed
    // from `state.delayedTriggers` after firing (it stays queued, purged only
    // at CLEANUP, phases.ts). The firing event is threaded onto the built
    // StackItem as `triggerEvent`, exactly like a normal triggered ability
    // (`buildTriggerItem` above) — the one delayed-trigger case where the
    // firing event is still live at fire time, so the inline body may read
    // `$event.blockerId` directly (validate.ts allows `$event` only for this
    // timing's body).
    if (state.delayedTriggers?.length) {
        const repeaters = state.delayedTriggers.filter(
            (t) => t.timing === "this-turn-creature-blocks"
        );
        if (repeaters.length > 0) {
            for (let j = 0; j < events.length; j++) {
                const event = events[j];
                if (event.type !== "BLOCKERS_CONFIRMED") continue;
                for (let k = 0; k < repeaters.length; k++) {
                    const t = repeaters[k];
                    out.push({
                        ...buildDelayedTriggerStackItem(state, t),
                        triggerEvent: event,
                    });
                }
            }
        }
    }

    // CR 509.3d (issue #3809, Zombie Boa) — a `timing: "becomes-blocked-by"`
    // instance watches ONE creature and fires once per creature that blocks
    // it ("triggers once for each creature that blocks the specified
    // creature"): `BLOCKERS_CONFIRMED` is already one event per
    // attacker/blocker pair, so each pair whose attacker is the watched
    // instance is one firing. The blocker-colour condition belongs to the
    // trigger EVENT — a blocker with none of `blockerColors` (read off the
    // event's own layer-5 colours) does not trigger at all, so nothing
    // reaches the stack. Repeating like `this-turn-creature-blocks`: stays
    // queued after firing, purged at CLEANUP (phases.ts). The event rides
    // onto the StackItem so the body reads `$event.blockerId`.
    // CR 400.7 — the watch refers to the OBJECT it was created for. Instance
    // ids survive zone changes, so a watched creature that left the
    // battlefield in this batch drops its watch here: a flickered Zombie Boa
    // is a new object its old activation must not reach.
    if (state.delayedTriggers?.length && recentlyLeft.size > 0) {
        const kept = state.delayedTriggers.filter(
            (t) =>
                !(
                    t.timing === "becomes-blocked-by" &&
                    t.watchInstanceId !== undefined &&
                    recentlyLeft.has(t.watchInstanceId)
                )
        );
        state.delayedTriggers = kept.length > 0 ? kept : undefined;
    }
    if (state.delayedTriggers?.length) {
        const blockWatchers = state.delayedTriggers.filter(
            (t) =>
                t.timing === "becomes-blocked-by" &&
                t.watchInstanceId !== undefined
        );
        if (blockWatchers.length > 0) {
            for (let j = 0; j < events.length; j++) {
                const event = events[j];
                if (event.type !== "BLOCKERS_CONFIRMED") continue;
                for (let k = 0; k < blockWatchers.length; k++) {
                    const t = blockWatchers[k];
                    if (event.attackerId !== t.watchInstanceId) continue;
                    // An event carrying no colours (a colourless blocker,
                    // CR 105.2c) matches no colour condition — fail closed.
                    const wanted = t.blockerColors;
                    const have = event.blockerColors ?? [];
                    if (
                        wanted !== undefined &&
                        !wanted.some((c) => have.includes(c))
                    ) {
                        continue;
                    }
                    out.push({
                        ...buildDelayedTriggerStackItem(state, t),
                        triggerEvent: event,
                    });
                }
            }
        }
    }

    // CR 603.7b / 510.2 (issue #2142, Vigorous Charge) — a `timing:
    // "this-turn-watched-creature-deals-combat-damage"` instance watches ONE
    // creature and fires once per combat DAMAGE_DEALT event it is the source
    // of: no recipient restriction and no per-batch collapse (a trampler
    // assigning to a blocker AND the player is two events, so two firings).
    // Repeating — stays queued, purged at CLEANUP (phases.ts). The event
    // rides onto the StackItem so the body reads `$event.amount`. Fired
    // BEFORE the CR 400.7 drop below, so a creature that deals damage and
    // leaves in the same batch still triggers; afterwards the watch is gone
    // (its return would be a new object).
    if (state.delayedTriggers?.length) {
        const damageWatchers = state.delayedTriggers.filter(
            (t) =>
                t.timing === "this-turn-watched-creature-deals-combat-damage" &&
                t.watchInstanceId !== undefined
        );
        if (damageWatchers.length > 0) {
            for (let j = 0; j < events.length; j++) {
                const event = events[j];
                if (event.type !== "DAMAGE_DEALT" || !event.isCombat) continue;
                for (let k = 0; k < damageWatchers.length; k++) {
                    const t = damageWatchers[k];
                    if (event.sourceInstanceId !== t.watchInstanceId) continue;
                    out.push({
                        ...buildDelayedTriggerStackItem(state, t),
                        triggerEvent: event,
                    });
                }
            }
            if (recentlyLeft.size > 0) {
                const kept = state.delayedTriggers.filter(
                    (t) =>
                        !(
                            t.timing ===
                                "this-turn-watched-creature-deals-combat-damage" &&
                            t.watchInstanceId !== undefined &&
                            recentlyLeft.has(t.watchInstanceId)
                        )
                );
                state.delayedTriggers = kept.length > 0 ? kept : undefined;
            }
        }
    }

    // CR 603.7b / 615.1a — a `timing: "this-turn-damage-prevented-this-way"`
    // instance watches ONE prevention shield (the one created beside it,
    // which carries this instance's id as its `preventionWatchId`) and fires
    // once per DAMAGE_PREVENTED event that shield emitted — each prevented
    // event its own trigger with its own amount. The source-colour condition
    // belongs to the trigger EVENT: damage from a source with none of
    // `preventedSourceColors` (read off the event's colours at the moment of
    // prevention) was still prevented, but nothing reaches the stack.
    // Repeating — stays queued, purged at CLEANUP with its shield
    // (phases.ts). The event rides onto the StackItem so the body reads
    // `$event.amount`.
    if (state.delayedTriggers?.length) {
        for (let j = 0; j < events.length; j++) {
            const event = events[j];
            if (event.type !== "DAMAGE_PREVENTED") continue;
            const tList4 = state.delayedTriggers;
            for (let k = 0; k < tList4.length; k++) {
                const t = tList4[k];
                if (t.timing !== "this-turn-damage-prevented-this-way")
                    continue;
                if (event.preventionWatchId !== t.id) continue;
                const wanted = t.preventedSourceColors;
                if (
                    wanted !== undefined &&
                    !wanted.some((c) => event.sourceColors.includes(c))
                ) {
                    continue;
                }
                out.push({
                    ...buildDelayedTriggerStackItem(state, t),
                    triggerEvent: event,
                });
            }
        }
    }

    // CR 508.3a / 603.7b (issue #7202, Okoye, Mighty and Adored) — a `timing:
    // "this-turn-watched-creature-attacks-monarch"` instance watches ONE
    // creature and fires on each declaration that has it attacking the monarch
    // (`attackWatch.ts`). Repeating — stays queued for an extra combat, purged
    // at CLEANUP (phases.ts). CR 400.7 — dropped when the creature leaves the
    // battlefield: instance ids survive zone changes, and its return is a new
    // object this watch must not reach.
    if (state.delayedTriggers?.length) {
        for (let j = 0; j < events.length; j++) {
            const event = events[j];
            if (event.type !== "ATTACKERS_DECLARED") continue;
            const tList5 = state.delayedTriggers;
            for (let k = 0; k < tList5.length; k++) {
                const t = tList5[k];
                if (
                    t.timing === "this-turn-watched-creature-attacks-monarch" &&
                    t.watchInstanceId !== undefined &&
                    watchedCreatureAttacksMonarch(
                        state,
                        event,
                        t.watchInstanceId
                    )
                ) {
                    out.push(buildDelayedTriggerStackItem(state, t));
                }
            }
        }
        if (recentlyLeft.size > 0) {
            const kept = state.delayedTriggers.filter(
                (t) =>
                    !(
                        t.timing ===
                            "this-turn-watched-creature-attacks-monarch" &&
                        t.watchInstanceId !== undefined &&
                        recentlyLeft.has(t.watchInstanceId)
                    )
            );
            state.delayedTriggers = kept.length > 0 ? kept : undefined;
        }
    }

    // CR 606 / 603.7a / 506.2 (issue #2385, Tamiyo, Seasoned Scholar's +2)
    // — a `timing: "until-next-turn-creature-attacks-you"` instance is the
    // "until your next turn" (NOT "this turn") twin of the repeating
    // combat-event family above: it stays queued after firing too (purged
    // only at the controller's own next-turn start, `advanceTurn`,
    // phases.ts), but its firing EVENT differs. `ATTACKERS_DECLARED` carries
    // the WHOLE declare-attackers batch as one event (`attackerIds:
    // string[]`), unlike `BLOCKERS_CONFIRMED`'s one-event-per-pair shape, so
    // firing once per EVENT would only ever expose ONE (arbitrary) attacker
    // to the body. Instead this fires once PER ATTACKER, each carrying a
    // synthetic single-attacker `ATTACKERS_DECLARED` event — reusing the
    // already-censused `soleAttacker` `EVENT_FIELD_REGISTRY` row (ADR 0049,
    // `cards/mechanicsRegistry.ts`) rather than adding a new one, since a
    // length-1 `attackerIds` array is exactly what that row already
    // flattens. CR 506.2 — during the combat phase of a two-player game,
    // the nonactive player is the defending player, and only that player
    // (or planeswalkers they control) may be attacked, so in this engine's
    // 2-player scope `event.attackingPlayerId !== t.controller` already
    // identifies every attacker in the batch as attacking the instance's
    // controller (or a planeswalker they control): no per-attacker
    // `combat.attackTargets` check is needed. The other windows, and what each
    // one fires on, are rows of `UNTIL_NEXT_TURN_ATTACK_WATCHES`
    // (`gre/attackWatch.ts`, issue #8166).
    if (state.delayedTriggers?.length) {
        for (let j = 0; j < events.length; j++) {
            const event = events[j];
            if (event.type !== "ATTACKERS_DECLARED") continue;
            const tList6 = state.delayedTriggers;
            for (let k = 0; k < tList6.length; k++) {
                const t = tList6[k];
                const watch = UNTIL_NEXT_TURN_ATTACK_WATCHES[t.timing];
                if (!watch) continue;
                const firingList = attackWatchFirings(
                    state,
                    event,
                    t.controller,
                    watch
                );
                for (let m = 0; m < firingList.length; m++) {
                    const firing = firingList[m];
                    out.push({
                        ...buildDelayedTriggerStackItem(state, t),
                        triggerEvent: firing,
                    });
                }
            }
        }
    }

    // CR 508.3a / 603.7b — a `timing: "this-turn-you-attack"` instance fires
    // once per declaration its controller makes ("Whenever you attack this
    // turn, …", Dalkovan Encampment). Repeating: stays queued after firing and
    // is purged at CLEANUP (phases.ts), so an extra combat fires it again.
    if (state.delayedTriggers?.length) {
        for (let j = 0; j < events.length; j++) {
            const event = events[j];
            if (event.type !== "ATTACKERS_DECLARED") continue;
            const tList7 = state.delayedTriggers;
            for (let k = 0; k < tList7.length; k++) {
                const t = tList7[k];
                if (t.timing !== "this-turn-you-attack") continue;
                if (t.controller !== event.attackingPlayerId) continue;
                out.push({
                    ...buildDelayedTriggerStackItem(state, t),
                    triggerEvent: event,
                });
            }
        }
    }

    // CR 603.7b — a `timing: "this-turn-whenever"` instance fires on every
    // event its Trigger Head matches, exactly as a printed ability with that
    // head would (`firingEvents` / `oncePerEventBatch`, as in `scanSource`).
    // Repeating: stays queued, purged at CLEANUP (phases.ts).
    if (state.delayedTriggers?.length) {
        const wheneverList = state.delayedTriggers;
        for (let j = 0; j < wheneverList.length; j++) {
            const t = wheneverList[j];
            if (t.timing !== "this-turn-whenever" || t.head === undefined)
                continue;
            const ability = delayedHeadAbility(t.head);
            const self = delayedTriggerSelf(t);
            const matching = firingEvents(ability, events).filter(
                (event) =>
                    triggerHandlesEventType(ability, event.type) &&
                    !occurredBeforeDelayed(event, t.id) &&
                    ability.matches(event, self, state)
            );
            if (matching.length === 0) continue;
            if (ability.oncePerEventBatch) {
                out.push({
                    ...buildDelayedTriggerStackItem(state, t),
                    triggerEvent: matching[0],
                    ...(matching.length > 1
                        ? { triggerEventBatch: matching }
                        : {}),
                });
                continue;
            }
            for (let k = 0; k < matching.length; k++) {
                out.push({
                    ...buildDelayedTriggerStackItem(state, t),
                    triggerEvent: matching[k],
                });
            }
        }
    }

    // CR 603.7b — a `timing: "this-turn-next-instant-sorcery-cast"` instance
    // fires on the FIRST instant or sorcery its controller casts after it was
    // created, and is dequeued by firing ("when", not "whenever"). The cast
    // spell is snapshotted so a copy still exists if it is countered before
    // the ability resolves (CR 608.2h).
    if (state.delayedTriggers?.length) {
        for (let j = 0; j < events.length; j++) {
            const event = events[j];
            if (event.type !== "SPELL_CAST") continue;
            if (
                !event.spellTypes.includes("Instant") &&
                !event.spellTypes.includes("Sorcery")
            ) {
                continue;
            }
            const spell = state.stack.find(
                (s) => s.id === event.spellInstanceId
            );
            const remaining: DelayedTriggerInstance[] = [];
            const tList8 = state.delayedTriggers ?? [];
            for (let k = 0; k < tList8.length; k++) {
                const t = tList8[k];
                if (
                    t.timing !== "this-turn-next-instant-sorcery-cast" ||
                    t.controller !== event.casterId
                ) {
                    remaining.push(t);
                    continue;
                }
                out.push({
                    ...buildDelayedTriggerStackItem(state, t),
                    triggerEvent: event,
                    ...(spell
                        ? { castCopySnapshot: structuredClone(spell) }
                        : {}),
                });
            }
            state.delayedTriggers =
                remaining.length > 0 ? remaining : undefined;
        }
    }

    // CR 603.7b — a `timing: "until-end-of-your-next-turn-spell-cast"` instance
    // has a stated duration, so it fires on EVERY spell its controller casts
    // and stays queued; `finalizeCleanup` (phases.ts) ends it.
    if (state.delayedTriggers?.length) {
        const castWatchers = state.delayedTriggers.filter(
            (t) => t.timing === "until-end-of-your-next-turn-spell-cast"
        );
        for (let j = 0; j < events.length; j++) {
            const event = events[j];
            if (event.type !== "SPELL_CAST") continue;
            for (let k = 0; k < castWatchers.length; k++) {
                const t = castWatchers[k];
                if (t.controller !== event.casterId) continue;
                out.push({
                    ...buildDelayedTriggerStackItem(state, t),
                    triggerEvent: event,
                });
            }
        }
    }

    // CR 603.7b (Forth Eorlingas!, issue #1199) — repeating combat-damage-to-
    // player delayed triggers: a `timing:
    // "this-turn-creature-deals-combat-damage-to-player"` instance fires AT
    // MOST ONCE per `collectTriggers` batch (the "one or more creatures … one
    // or more players" wording collapses several simultaneous hits from the
    // same damage step into a single firing, per the official ruling), for
    // each delayed-trigger instance whose scheduling controller matches the
    // damage's source controller. Unlike a one-shot delayed trigger it stays
    // queued after firing (purged only at CLEANUP, phases.ts) so a LATER,
    // separate damage step (an extra combat) fires it again.
    if (state.delayedTriggers?.length) {
        const damageRepeaters = state.delayedTriggers.filter(
            (t) =>
                t.timing === "this-turn-creature-deals-combat-damage-to-player"
        );
        for (let j = 0; j < damageRepeaters.length; j++) {
            const t = damageRepeaters[j];
            const matchEvent = events.find(
                (e) =>
                    e.type === "DAMAGE_DEALT" &&
                    e.isCombat &&
                    e.target.type === "player" &&
                    e.sourceControllerId === t.controller
            );
            if (matchEvent) {
                out.push({
                    ...buildDelayedTriggerStackItem(state, t),
                    triggerEvent: matchEvent,
                });
            }
        }
    }

    // CR 702.35a — the reflexive "may cast" triggered ability of a card discarded
    // via Madness. The ability lives on the discarded card itself (now in its
    // owner's exile), not a battlefield permanent, so every scan above misses it.
    // It triggers off the CARD_DISCARDED event the madness replacement emitted;
    // the `madnessTriggerPending` tag (set by `markMadnessExiled`) is consumed
    // here so the trigger is built exactly once. A card is only ever discarded
    // from its owner's hand, so the discarding player IS the owner (CR 702.35a —
    // "its owner may cast it").
    for (let j = 0; j < events.length; j++) {
        const event = events[j];
        if (event.type !== "CARD_DISCARDED") continue;
        const owner = getPlayer(state, event.playerId);
        const card = owner.exile.find(
            (c) => c.id === event.cardInstanceId && c.madnessTriggerPending
        );
        if (!card) continue;
        delete card.madnessTriggerPending;
        out.push(buildMadnessReflexiveTrigger(state, card, event.playerId));
    }

    // CR 702.94a / 603.11 — the triggered ability LINKED to a card's miracle
    // ability: "When you reveal this card this way, you may cast it …". The
    // card is in its owner's hand, so every scan above misses it. It triggers
    // ONLY off the dedicated MIRACLE_REVEALED event the miracle window emits
    // (`revealForMiracle`) — never a generic reveal — and only while the card
    // is still in that hand.
    for (let j = 0; j < events.length; j++) {
        const event = events[j];
        if (event.type !== "MIRACLE_REVEALED") continue;
        const owner = getPlayer(state, event.playerId);
        const card = owner.hand.find((c) => c.id === event.cardInstanceId);
        if (!card) continue;
        const item = buildMiracleTrigger(state, card, event.playerId);
        if (item) out.push(item);
    }

    // CR 702.99a — "whenever this creature deals combat damage to a player, you
    // may copy the encoded card". One trigger per encoded card and per damage
    // event, each naming its card, off what the event captured.
    for (let j = 0; j < events.length; j++) {
        const event = events[j];
        if (event.type !== "DAMAGE_DEALT") continue;
        const cardIdList = event.encodedCardIds ?? [];
        for (let k = 0; k < cardIdList.length; k++) {
            const cardId = cardIdList[k];
            const item = buildEncodedCardTrigger(state, cardId, event);
            if (item) out.push(item);
        }
    }

    // CR 702.29c — "When you cycle this card" and any other trigger on the
    // DISCARDED CARD ITSELF (`functionsFromOwnDiscard`). Same shape as the
    // Madness block above: the source is not on any battlefield, so every scan
    // above misses it, and it is located off the CARD_DISCARDED event rather
    // than by sweeping a fixed pile — "these abilities trigger from whatever
    // zone the card winds up in after it's cycled", which is the graveyard
    // normally and EXILE when a CR 614 graveyard-bound replacement (Dauthi
    // Voidwalker / Yawgmoth's Will) or Madness redirected it.
    //
    // Abilities are read from the PRINTED definition (CR 603.6 — no continuous
    // effect applies to a card outside the battlefield), and the marker is
    // fail-closed, so an unmarked battlefield trigger on the same card
    // (Marauding Mako's "whenever you discard") is never collected here — which
    // together with the single-event design is CR 702.29d: a "cycles or
    // discards" ability fires exactly once on a cycled card.
    for (let j = 0; j < events.length; j++) {
        const event = events[j];
        if (event.type !== "CARD_DISCARDED") continue;
        const owner = getPlayer(state, event.playerId);
        const card =
            owner.graveyard.find((c) => c.id === event.cardInstanceId) ??
            owner.exile.find((c) => c.id === event.cardInstanceId);
        if (!card) continue;
        const cardId = (card.card as { id?: string }).id;
        if (!cardId) continue;
        const abilities = tryGetDefinition(cardId)?.triggeredAbilities;
        if (!abilities || abilities.length === 0) continue;
        const source = asOwnersCard(card);
        for (let k = 0; k < abilities.length; k++) {
            const ability = abilities[k];
            if (!ability.functionsFromOwnDiscard) continue;
            if (!triggerHandlesEventType(ability, event.type)) continue;
            if (!ability.matches(event, source, state)) continue;
            out.push(
                buildTriggerItem(
                    state,
                    source,
                    ability.id,
                    [event],
                    ability.grantPayload
                )
            );
        }
    }

    return out;
}

/** True if a state trigger from `(sourceInstanceId, abilityId)` is currently
 *  on the stack. CR 603.8 — a state-triggered ability does not trigger again
 *  until it has resolved, been countered, or otherwise left the stack. */
function stateTriggerAlreadyOnStack(
    state: GameState,
    sourceInstanceId: string,
    abilityId: string
): boolean {
    return state.stack.some(
        (item) =>
            item.triggerSourceId === sourceInstanceId &&
            item.triggeredAbilityId === abilityId &&
            item.triggerEvent?.type === "STATE_CHECK"
    );
}

/** Scans all battlefield permanents for state-triggered abilities (CR 603.8)
 *  whose persistent condition is currently met. Skips abilities whose trigger
 *  is already on the stack to satisfy the no-retrigger clause of CR 603.8. */
export function collectStateTriggers(state: GameState): StackItem[] {
    const event: StateCheckEvent = { type: "STATE_CHECK" };
    const active = getPlayer(state, state.activePlayerId);
    const opponents = state.players.filter(
        (p) => p.id !== state.activePlayerId
    );
    const ordered = [active].concat(opponents);

    const out: StackItem[] = [];
    for (let i = 0; i < ordered.length; i++) {
        const player = ordered[i];
        const permanentList = player.battlefield;
        for (let j = 0; j < permanentList.length; j++) {
            const permanent = permanentList[j];
            const cardId = (permanent.card as { id?: string }).id;
            if (!cardId) continue;
            // CR 603.8 — only a state-triggered ability can trigger here, so a
            // permanent with no source of one (printed, retained through a
            // copy, granted, or a live keyword) is passed over without composing
            // its abilities (issue #10097).
            if (!mayHaveTriggeredAbilityOn(permanent, "STATE_CHECK")) continue;
            const abilities = effectiveTriggeredAbilities(permanent);
            if (abilities.length === 0) continue;
            for (let k = 0; k < abilities.length; k++) {
                const ability = abilities[k];
                if (ability.event !== "STATE_CHECK") continue;
                if (stateTriggerAlreadyOnStack(state, permanent.id, ability.id))
                    continue;
                if (!ability.matches(event, permanent, state)) continue;
                out.push(
                    buildTriggerItem(
                        state,
                        permanent,
                        ability.id,
                        [event],
                        ability.grantPayload
                    )
                );
            }
        }
    }
    return out;
}

/** Pushes any newly-triggered state abilities onto the stack (CR 603.8 — they
 *  "go onto the stack at the next available opportunity") and restarts priority
 *  at the active player, per CR 603.3b's last sentence, "Then the appropriate
 *  player gets priority". Called from the stable checkpoint that follows SBA
 *  evaluation (CR 117.5).
 *
 *  Unlike every other trigger-placement path this one does NOT run
 *  `raiseTriggerTargetSelection`, so a state trigger announces neither targets
 *  (CR 603.3d) nor a mode (CR 603.3c). Unreachable today — no shipped
 *  `STATE_CHECK` ability declares `targetRequirement` or `modes` — and
 *  pre-existing; drafted in `docs/findings/2461-state-triggers-skip-announcement.md`. */
export function applyStateTriggers(state: GameState): boolean {
    const triggers = collectStateTriggers(state);
    if (triggers.length === 0) return false;
    state.stack.push(...triggers);
    state.priorityPlayerId = state.activePlayerId;
    state.passCount = 0;
    return true;
}

/** Sentinel `stackItemId` on a `trigger-order` PendingChoice (CR 603.3b, ADR
 *  0058). The ordering decision happens BEFORE anything is on the stack, so —
 *  like `mulligan-bottom`'s `"mulligan"` sentinel — there is no owning stack
 *  item; this constant keys the choice's identity instead. */
export const TRIGGER_BATCH_STACK_ID = "trigger-batch";

/** True when a StackItem is a PLAIN card triggered ability — the only kind ADR
 *  0058 puts to a user ordering decision. Delayed triggers (Battle Cry
 *  repeaters, leave-watch triggers), Madness reflexive triggers and Storm
 *  cast-trigger snapshots are engine-internal firings the engine places in
 *  scheduling order; they are pushed as collected, never prompted (matching
 *  pre-ADR-0058 behavior). */
function isPlainTrigger(item: StackItem): boolean {
    // CR 603.12 — a REFLEXIVE triggered ability rides the inline-body
    // machinery (`delayedTriggerId` / `delayedEffects`) but is NOT an
    // engine-internal firing: it is an ordinary triggered ability its
    // controller may order against the other triggers that became waiting
    // during the same resolution (typically the dies-trigger of the very
    // sacrifice that produced it). Ordered like a plain trigger.
    if (item.reflexiveTrigger) return true;
    return (
        !item.madnessTrigger &&
        !item.delayedTriggerId &&
        !item.delayedEffects &&
        !item.castCopySnapshot &&
        !!item.triggeredAbilityId
    );
}

/** CR 603.3d — the ADR-0058 identity key for one plain trigger StackItem. Two
 *  items share a key iff they are the SAME printed triggered ability of the SAME
 *  card AND make no announcement of their own as they go on the stack. Only
 *  then are they outcome-interchangeable — swapping them has one meaningful
 *  result (ADR 0003) — and only then may the engine auto-order them.
 *
 *  Two announcing shapes break that premise and each gets a per-INSTANCE key:
 *  a reflexive trigger (its own inline `targetRequirement`) and, since issue
 *  #2461, a MODAL trigger (its own `modes` list). ADR 0003's original premise —
 *  that a triggered ability picks everything at RESOLUTION — stopped being true
 *  for targets with #1193 and for modes with #2461. */
function triggerOrderKey(item: StackItem): string {
    const cardId = (item.card as { id?: string }).id ?? "";
    // CR 603.12/603.3d — a reflexive ability DOES announce its own targets as
    // it goes on the stack, so two reflexive instances are NOT
    // outcome-interchangeable the way two copies of a plain trigger are (ADR
    // 0003's premise). Key each by its own instance id so a pair of them is
    // put to a real ordering decision rather than auto-ordered.
    if (item.reflexiveTrigger) return `${cardId}::reflexive::${item.id}`;
    // CR 603.3c (issue #2461) — a MODAL trigger announces its own mode as it is
    // put on the stack, and each copy announces separately: two copies of one
    // Deceiver Exarch ETB can become untap-then-tap or tap-then-untap, distinct
    // outcomes. Key per instance so the controller gets the real CR 603.3b
    // ordering decision instead of a silent auto-order.
    if (
        item.triggeredAbilityId &&
        (findTriggeredAbility(item, item.triggeredAbilityId)?.modes?.length ??
            0) > 0
    ) {
        return `${cardId}::${item.triggeredAbilityId}::modal::${item.id}`;
    }
    return `${cardId}::${item.triggeredAbilityId}`;
}

/** Whether a controller's ≥2-trigger slice requires a user ordering decision
 *  (CR 603.3b). It does NOT when: any member is a non-plain (delayed / Madness /
 *  Storm) trigger — those never prompt — or every member is the SAME printed
 *  ability (identical copies auto-order in collection order, ADR 0003). */
function sliceNeedsOrdering(slice: StackItem[]): boolean {
    if (slice.length < 2) return false;
    if (!slice.every(isPlainTrigger)) return false;
    const key = triggerOrderKey(slice[0]);
    return !slice.every((t) => triggerOrderKey(t) === key);
}

/** CR 603.3b (ADR 0058) — place a freshly-collected batch of triggered-ability
 *  StackItems on the stack, honoring each controller's right to order their own
 *  simultaneous triggers. `triggers` is the collection-order (bottom-first,
 *  APNAP-grouped) output of `collectTriggers`, already filtered of mana-ability
 *  triggers (those never touch the stack, CR 605.4).
 *
 *  Returns `true` (LANDED) when the whole batch was pushed onto the stack right
 *  now — either it was empty of ordering decisions or every ≥2 slice auto-orders
 *  (ADR 0003). The caller then grants priority as it did before ADR 0058.
 *
 *  Returns `false` (SUSPENDED, or empty) when at least one controller must order
 *  ≥2 distinct triggers: the batch is stashed off-stack on
 *  `state.pendingTriggerBatch`, one `trigger-order` PendingChoice is enqueued per
 *  such controller (APNAP — active player first, so their triggers end up on the
 *  bottom and resolve last), priority is handed to the head chooser, and nothing
 *  is on the stack yet. The batch lands in one shot once the last ordering is
 *  submitted (`applyPendingChoiceSubmit`). A `false` caller must NOT grant
 *  priority — the helper already parked it on the chooser. */
export function placeTriggersOnStack(
    state: GameState,
    triggers: StackItem[]
): boolean {
    if (triggers.length === 0) return false;

    // APNAP controller order: active player first, then the others in seat order.
    const apnap = [state.activePlayerId].concat(
        state.players
            .map((p) => p.id)
            .filter((id) => id !== state.activePlayerId)
    );

    const choices: PendingChoice[] = [];
    for (let i = 0; i < apnap.length; i++) {
        const playerId = apnap[i];
        const slice = triggers.filter((t) => t.controllerId === playerId);
        // No ordering owed: a single trigger, identical copies (auto-ordered,
        // ADR 0003), or a slice with any engine-internal (delayed / Madness /
        // Storm) trigger — all pushed in collection order.
        if (!sliceNeedsOrdering(slice)) continue;
        // Issue #9988 — the controller asked for the engine's order: the
        // slice goes on in collection order, no prompt (CR 603.3b leaves the
        // order to the controller, and this controller delegated it).
        if (state.autoOrderSeatIds?.includes(playerId)) continue;
        choices.push({
            stackItemId: TRIGGER_BATCH_STACK_ID,
            step: 0,
            choiceId: `trigger-order-${playerId}`,
            playerId,
            kind: "trigger-order",
            // This controller's slice in collection (bottom-first) order. The
            // submission is a permutation of these ids, TOPMOST-first (index 0 =
            // top of stack = resolves first).
            candidateIds: slice.map((t) => t.id),
            count: slice.length,
            prompt: "Order your triggered abilities on the stack — rightmost resolves first (CR 603.3b).",
        });
    }

    if (choices.length === 0) {
        // No ordering owed: push each controller's slice in collection order
        // (auto-ordered slices ride along unchanged), the slices themselves in
        // APNAP order (CR 603.3b — the active player's go on the stack first,
        // so the non-active player's resolve first). The battlefield scan is
        // already APNAP-ordered; the blocks collected after it (delayed,
        // emblem, Madness, cycling and Miracle triggers) are not, which is why
        // the slices are re-grouped here rather than trusted.
        state.stack.push(
            ...apnap.flatMap((id) =>
                triggers.filter((t) => t.controllerId === id)
            ),
            ...triggers.filter((t) => !apnap.includes(t.controllerId))
        );
        // CR 603.3d (issue #1193) — a triggered ability chooses its targets as
        // it is put on the stack. Lock them now; if any controller must make a
        // real choice, we suspend on a `kind:"trigger"` PendingTarget (parked on
        // the chooser), reported to callers as the not-yet-placed / suspended
        // signal (return false), same contract as the ordering-suspend path.
        // Despite its name it also runs the CR 603.3c MODE announcement first
        // (issue #2461) — a modal trigger is announced here, nowhere else.
        if (raiseTriggerTargetSelection(state)) return false;
        return true;
    }

    // Suspend on the ordering choice(s). Hold the whole batch off-stack; the
    // final APNAP push runs when the last `trigger-order` choice clears.
    state.pendingTriggerBatch = triggers;
    state.pendingChoices = (state.pendingChoices ?? []).concat(choices);
    state.priorityPlayerId = state.pendingChoices[0].playerId;
    state.passCount = 0;
    return false;
}
