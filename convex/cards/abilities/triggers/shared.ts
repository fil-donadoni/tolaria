// Shared helpers consumed by the trigger factories in
// `convex/cards/abilities/triggers/`. Three orthogonal helper groups live
// here:
//
//   1. Phase-anchored scope helpers (`TriggerScope`, `resolvePhaseScope`) for
//      `phaseTrigger` — gates CR 603.6a "at the beginning of [step]" triggers
//      by source-relative scope (your / each / opponents / host-controller).
//   2. Permanent-anchored scope helpers (`PermanentScope`,
//      `matchesPermanentScope`, `ScopedPermanentIdentity`) for
//      `diedTrigger` / `enteredTrigger` / `leftTrigger` / `tappedTrigger` —
//      gates CR 603.2 / 109.2 triggers by the affected permanent's identity
//      relative to the trigger source.
//   3. Damage trigger helpers (`DamageSourceScope`, `DamageTriggerPayload`,
//      `matchesSourceScope`, `passesSourceFilter`, `passesTargetPermanentFilter`,
//      `passesTargetPlayerFilter`, `buildSourceMatchable`, `buildDamagePayload`,
//      `findPermanentInView`, `findPlayerInView`, `isDamageDealtEvent`) for
//      `damageDealtTrigger` / `damageTakenTrigger` — both factories listen to
//      the same `DAMAGE_DEALT` event and differ only in which side of the
//      event they gate on (CR 120.3 / 603.10).
//   4. Check-time gate marking (`withTriggerGate`) — the one place a factory
//      records that its ability is CONDITIONAL (CR 603.4), plus the per-Kicker
//      check-time predicate (`additionalCostPaidCondition`) that the Battlemage
//      cycle's "if it was kicked with its {A} kicker" triggers are gated on
//      (CR 702.33, ADR 0079, issue #2015), plus the twin-half link
//      (`withAdditionalCostTwin`) an additional-cost keyword that "represents
//      two abilities" stamps so the catalogue guard can SEE its trigger half
//      (CR 702.175a, issue #2079).
//
// The scope vocabularies are fixed at ADR 0002 — keep this file as the single
// source of truth so the factories stay in lockstep.

import type {
    AdditionalCostTwin,
    CardType,
    Color,
    DamageDealtEvent,
    PermanentEnteredEvent,
    PermanentView,
    PhaseBeginEvent,
    PhaseTriggerScope,
    TargetSelection,
    TriggerGrantPayload,
    TriggeredAbility,
    TriggerStateView,
} from "../../types";
import { UNDECIDABLE_TRIGGER_GATE } from "../../types";
import type {
    DamageSourceFilter,
    FilterMatchContext,
    MatchableDamageSource,
    MatchablePermanent,
    MatchablePlayer,
    PermanentFilter,
    PlayerFilter,
} from "../../filters";
import {
    matchesDamageSourceFilter,
    matchesPermanentFilter,
    matchesPlayerFilter,
} from "../../filters";

// ─── Phase scope (phaseTrigger) ──────────────────────────────────────────────

/** Who the trigger cares about — drives both the `matches()` filter and the
 *  `scopedPlayerId` passed to the per-card resolve body. See
 *  `phaseTrigger.ts` for the per-scope contract. */
export type TriggerScope = PhaseTriggerScope;

/** Resolves a `TriggerScope` against the current PHASE_BEGIN event.
 *  Returns the playerId the trigger is "about", or `null` if the scope
 *  predicate fails and the trigger should not fire. */
export function resolvePhaseScope(
    scope: TriggerScope,
    event: PhaseBeginEvent,
    self: PermanentView,
    state?: TriggerStateView,
    grantPayload?: TriggerGrantPayload
): string | null {
    // CR 611.2c (issue #3379) — the player the granting effect FROZE when it
    // was created: no board relationship is consulted, so neither the
    // permanent's controller nor the granting object's matters. A payload
    // missing the key (or holding a list) fires on no step — fail closed,
    // never a fallback to the controller.
    if (typeof scope === "object") {
        const bound = boundScopePlayer(scope, grantPayload);
        return bound !== null && event.activePlayerId === bound ? bound : null;
    }
    if (scope === "each") return event.activePlayerId;
    if (scope === "your") {
        return event.activePlayerId === self.controllerId
            ? self.controllerId
            : null;
    }
    if (scope === "opponents") {
        return event.activePlayerId !== self.controllerId
            ? event.activePlayerId
            : null;
    }
    // CR 614.12 + CR 603.2b — "the chosen player's upkeep": the step of the
    // player the source stored as it entered. A source with no stored choice
    // (never entered through the choice, or the choice was cleared) fires on
    // no step.
    if (scope === "chosen-player") {
        return self.chosenPlayerId !== undefined &&
            event.activePlayerId === self.chosenPlayerId
            ? self.chosenPlayerId
            : null;
    }
    // CR 702.5d + CR 603.2b — "enchanted player's upkeep": the step of the
    // player the Aura is attached to. Attached to a permanent (or nothing),
    // it fires on no step.
    if (scope === "enchanted-player") {
        return self.attachedTo !== undefined &&
            event.activePlayerId === self.attachedTo
            ? self.attachedTo
            : null;
    }
    // host-controller (CR 303.4b — Aura trigger keyed on enchanted permanent).
    if (!self.attachedTo) return null;
    const pList = state?.players ?? [];
    for (let i = 0; i < pList.length; i++) {
        const p = pList[i];
        const host = p.battlefield.find((c) => c.id === self.attachedTo);
        if (host) {
            return host.controllerId === event.activePlayerId
                ? host.controllerId
                : null;
        }
    }
    return null;
}

/** CR 611.2c (issue #3379) — the player a `{ boundPlayer }` scope names, read
 *  off the grant's frozen payload (keys stored without the `$` sigil, ADR
 *  0048), or `null` when the payload does not supply one. */
export function boundScopePlayer(
    scope: { readonly boundPlayer: string },
    grantPayload: TriggerGrantPayload | undefined
): string | null {
    const key = scope.boundPlayer.startsWith("$")
        ? scope.boundPlayer.slice(1)
        : scope.boundPlayer;
    const value = grantPayload?.[key];
    return typeof value === "string" ? value : null;
}

// ─── Player relation (life-loss / life-gain triggers) ────────────────────────

/** CR 102.2 — the player whose event fires a player-anchored trigger,
 *  relative to the source's controller: "you" (`your`), "an opponent"
 *  (`opponents`), "a player" (`each`). */
export type PlayerRelationScope = "your" | "each" | "opponents";

/** True iff `playerId` stands in `scope`'s relation to the source's
 *  controller (CR 102.2 — every player other than the controller is an
 *  opponent, two-player). */
export function matchesPlayerRelation(
    scope: PlayerRelationScope,
    playerId: string,
    controllerId: string
): boolean {
    if (scope === "your") return playerId === controllerId;
    if (scope === "opponents") return playerId !== controllerId;
    return true; // "each"
}

// ─── Permanent scope (died/entered/left/tapped triggers) ─────────────────────

/** Source-relative scope vocabulary shared by permanent-anchored trigger
 *  factories. Mirrors the ADR 0002 scope axis for died/entered/left/tapped. */
export type PermanentScope =
    | "self"
    | "yours"
    | "opponents"
    | "any"
    | "another-yours"
    | "any-other"
    // CR 303.4b — Aura trigger keyed on the ENCHANTED permanent (the Aura's
    // host). Matches when the affected permanent is `self.attachedTo`
    // (Seizures — "whenever enchanted creature becomes tapped"). On an Aura not
    // attached to anything it matches nothing.
    | "host";

/** Identifying fields lifted from an event payload — instance id of the
 *  affected permanent and its controller at event time (CR 603.10 last
 *  known information). Different events expose these under different field
 *  names (`creatureInstanceId`/`creatureControllerId`,
 *  `permanentId`/`controllerId`, etc.) — the caller normalizes once and
 *  hands this shape to the resolver. */
export interface ScopedPermanentIdentity {
    instanceId: string;
    controllerId: string;
}

/** Returns true if the scoped event's affected permanent satisfies `scope`
 *  relative to the trigger's source `self`. Pure — reads only its inputs.
 *  CR 109.2 (self-exclusion) is enforced for `another-yours` / `any-other`. */
export function matchesPermanentScope(
    scope: PermanentScope,
    event: ScopedPermanentIdentity,
    self: PermanentView
): boolean {
    switch (scope) {
        case "self":
            return event.instanceId === self.id;
        case "yours":
            return event.controllerId === self.controllerId;
        case "opponents":
            return event.controllerId !== self.controllerId;
        case "any":
            return true;
        case "another-yours":
            return (
                event.controllerId === self.controllerId &&
                event.instanceId !== self.id
            );
        case "any-other":
            return event.instanceId !== self.id;
        case "host":
            // CR 303.4b — the affected permanent IS the Aura's host.
            return (
                self.attachedTo !== undefined &&
                event.instanceId === self.attachedTo
            );
    }
}

// ─── Damage triggers (damageDealtTrigger / damageTakenTrigger) ───────────────

/** Source-side scope vocabulary used by `damageDealtTrigger.source` and (as
 *  an optional refinement) by `damageTakenTrigger.source`. Tests the damage
 *  source's controller-relation to the trigger source (CR 109.4, 109.5). */
export type DamageSourceScope =
    | "self"
    | "yours"
    | "opponents"
    | "any"
    /** CR 303.4b — the Aura's host: "whenever ENCHANTED creature deals damage". */
    | "host";

/** Derived payload exposed to the user-facing `resolve` callback. Spares the
 *  card author from re-narrowing `event.type` and from looking up the source's
 *  characteristics by hand (CR 603.10 last-known information snapshotted at
 *  emit time on the event). */
export interface DamageTriggerPayload {
    source: {
        id: string;
        controllerId: string;
        colors: ReadonlyArray<Color>;
        types: ReadonlyArray<CardType>;
    };
    target: TargetSelection;
    amount: number;
    isCombat: boolean;
}

/** True if the source side of `event` matches `scope` relative to `self`.
 *  CR 109.4 (controller of a permanent), CR 109.5 (controller of a stack
 *  item). Sources are always permanents or stack items — never players. */
export function matchesSourceScope(
    event: DamageDealtEvent,
    self: PermanentView,
    scope: DamageSourceScope
): boolean {
    if (scope === "any") return true;
    if (scope === "self") return event.sourceInstanceId === self.id;
    if (scope === "host") {
        return (
            self.attachedTo !== undefined &&
            event.sourceInstanceId === self.attachedTo
        );
    }
    if (scope === "yours") {
        return event.sourceControllerId === self.controllerId;
    }
    // "opponents"
    return event.sourceControllerId !== self.controllerId;
}

/** Builds a `MatchableDamageSource` from the event's snapshotted source
 *  fields (CR 603.10). The emitter populates `sourceColors / sourceTypes /
 *  sourceSubtypes / sourceStaticAbilities` at damage time; if absent (e.g.
 *  synthetic event in tests), defaults to empty arrays so filters become
 *  no-ops rather than throwing. */
export function buildSourceMatchable(
    event: DamageDealtEvent
): MatchableDamageSource {
    return {
        types: event.sourceTypes ?? [],
        subtypes: event.sourceSubtypes ?? [],
        colors: event.sourceColors ?? [],
        staticAbilities: event.sourceStaticAbilities ?? [],
        controllerId: event.sourceControllerId,
        instanceId: event.sourceInstanceId,
    };
}

/** True if the damage source matches `filter` (CR 120.3 source-side). Returns
 *  `true` when `filter` is undefined (no constraint). */
export function passesSourceFilter(
    event: DamageDealtEvent,
    self: PermanentView,
    filter: DamageSourceFilter | undefined
): boolean {
    if (filter === undefined) return true;
    const ctx: FilterMatchContext = {
        selfInstanceId: self.id,
        selfControllerId: self.controllerId,
    };
    return matchesDamageSourceFilter(buildSourceMatchable(event), filter, ctx);
}

/** Effective power (CR 613.4) of the creature that just entered, as an
 *  ETB-trigger `condition` must weigh it — CR 603.2 evaluates a trigger
 *  condition against the game state with continuous effects APPLIED, so a
 *  "creature with power 4 or greater enters" gate must see the +1/+1 counters
 *  a kicked creature entered with, and any anthem already active at the
 *  moment of entry.
 *
 *  Reads the snapshot `emitPermanentEntered` takes through the layer pipeline
 *  (issue #1965) rather than the raw stored `.power` off `TriggerStateView`,
 *  which is the base characteristic server-side and silently disagrees with
 *  both (issue #1852). Falls back to the raw battlefield read only when the
 *  event carries no snapshot — a pre-#1965 serialized log or a hand-built
 *  fixture — so those keep their old behaviour instead of reading `undefined`
 *  and never firing.
 *
 *  Returns `undefined` when neither source has a value (the permanent is not
 *  a creature, or has already left); callers gate with `?? 0`. */
export function enteringEffectivePower(
    event: PermanentEnteredEvent,
    state?: TriggerStateView
): number | undefined {
    if (event.power !== undefined) return event.power;
    if (!state) return undefined;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const entered = player.battlefield.find(
            (c) => c.id === event.instanceId
        );
        if (entered) return entered.power;
    }
    return undefined;
}

/** Looks up a permanent on the battlefield via the narrow trigger state view.
 *  Returns `null` if not found (target has already left the battlefield —
 *  filter checks treat that as a non-match). */
export function findPermanentInView(
    state: TriggerStateView | undefined,
    instanceId: string
): MatchablePermanent | null {
    if (!state) return null;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const cardList = player.battlefield;
        for (let j = 0; j < cardList.length; j++) {
            const card = cardList[j];
            if (card.id === instanceId) {
                return {
                    id: card.id,
                    types: card.types,
                    subtypes: card.subtypes,
                    staticAbilities: card.staticAbilities,
                    controllerId: card.controllerId,
                };
            }
        }
    }
    return null;
}

/** CR 508.3a — the attacker attacks a player: the combat's `attackTargets`
 *  names no planeswalker or battle for it (no entry is the defending player).
 *  An entry outlives its planeswalker, so an attacker whose planeswalker left
 *  combat is attacking no player (CR 506.4c). No state view at all → not known
 *  to attack anything. */
export function attacksAPlayer(
    attackerId: string,
    state: TriggerStateView | undefined
): boolean {
    if (state === undefined) return false;
    return state.combat?.attackTargets?.[attackerId] === undefined;
}

/** Looks up a player in the narrow trigger state view. */
export function findPlayerInView(
    state: TriggerStateView | undefined,
    playerId: string
): MatchablePlayer | null {
    if (!state) return null;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        if (player.id === playerId) {
            return { id: player.id, life: player.life };
        }
    }
    return null;
}

/** True if the event's target permanent passes `filter` (CR 109.4
 *  controller-relations resolved via the source's `self` view). Returns
 *  `false` if the target isn't a permanent. A recipient that has left the
 *  battlefield is matched by the event's snapshot of it (CR 603.10). */
export function passesTargetPermanentFilter(
    event: DamageDealtEvent,
    self: PermanentView,
    state: TriggerStateView | undefined,
    filter: PermanentFilter | undefined
): boolean {
    if (event.target.type !== "permanent") return false;
    const ctx: FilterMatchContext = {
        selfInstanceId: self.id,
        selfControllerId: self.controllerId,
    };
    if (filter === undefined) return true;
    // CR 603.10 — the recipient as it is right after the damage. A creature
    // dealt lethal damage is still on the battlefield then, but the CR 704.5g
    // check runs before the trigger scan: once it is gone, the event's
    // snapshot of it (`damageRecipientSnapshot`) stands in. An event with no
    // snapshot (a synthetic one) keeps the bare id, so a `self` filter still
    // matches the source itself (CR 109.2, Fungusaur).
    const candidate: MatchablePermanent =
        findPermanentInView(state, event.target.id) ??
        ({
            id: event.target.id,
            types: event.targetTypes ?? [],
            subtypes: event.targetSubtypes ?? [],
            staticAbilities: [],
            controllerId: event.targetControllerId,
        } as MatchablePermanent);
    return matchesPermanentFilter(candidate, filter, ctx);
}

/** True if the event's target player passes `filter`. */
export function passesTargetPlayerFilter(
    event: DamageDealtEvent,
    self: PermanentView,
    state: TriggerStateView | undefined,
    filter: PlayerFilter
): boolean {
    if (event.target.type !== "player") return false;
    const candidate =
        findPlayerInView(state, event.target.id) ??
        // Player not visible in the view (shouldn't happen but stay
        // defensive): synthesise an entry; relation checks still resolve
        // off `ctx.selfControllerId`.
        ({ id: event.target.id, life: 0 } as MatchablePlayer);
    const ctx: FilterMatchContext = {
        selfControllerId: self.controllerId,
    };
    return matchesPlayerFilter(candidate, filter, ctx);
}

/** Constructs the derived payload handed to the user's `resolve` callback. */
export function buildDamagePayload(
    event: DamageDealtEvent
): DamageTriggerPayload {
    return {
        source: {
            id: event.sourceInstanceId,
            controllerId: event.sourceControllerId,
            colors: event.sourceColors ?? [],
            types: event.sourceTypes ?? [],
        },
        target: event.target,
        amount: event.amount,
        isCombat: event.isCombat,
    };
}

/** Narrows the broad `GameEvent` union from a `matches`/`interveningIf`
 *  callback down to `DamageDealtEvent`. Caller-side ergonomics. */
export function isDamageDealtEvent(event: {
    type: string;
}): event is DamageDealtEvent {
    return event.type === "DAMAGE_DEALT";
}

// ---------------------------------------------------------------------------
// 4. Check-time gate marking (CR 603.4, issue #1936)
// ---------------------------------------------------------------------------

/** Stamps the built ability with the `TriggerGate` implied by the factory
 *  args — the ONE place the trigger factories record that an ability is gated,
 *  so a non-engine reader (the bot's Effect Script value model) stops valuing
 *  a conditional ability as if it always fires. See {@link TriggerGate}.
 *
 *  `conditionOnSelf` (decidable from the source permanent alone) wins over a
 *  plain `condition` (opaque — it may read the firing event or the wider
 *  board); an ability with neither is left ungated. Every factory that accepts
 *  a `condition` MUST route its return through this helper —
 *  `convex/gre/ai/__tests__/triggerGate.bot.test.ts` fails when one doesn't. */
export function withTriggerGate<T extends TriggeredAbility>(
    ability: T,
    args: {
        condition?: unknown;
        conditionOnSelf?: (self: PermanentView) => boolean;
    }
): T {
    withFactoryHead(ability, args);
    if (args.conditionOnSelf !== undefined) {
        ability.gate = { onSelf: args.conditionOnSelf };
    } else if (args.condition !== undefined) {
        ability.gate = UNDECIDABLE_TRIGGER_GATE;
    }
    return ability;
}

/** The factory arguments that are the ability's BODY or identity, each
 *  already on the built ability (`resolve` as the factory's wrapper around
 *  it) and compared there by every reader — so {@link withFactoryHead} leaves
 *  them out. */
const FACTORY_HEAD_OMITTED_KEYS: ReadonlySet<string> = new Set([
    "id",
    "oracleText",
    "resolve",
    "effects",
    "aiEffects",
    "modes",
    "targetRequirement",
    "additionalTargetRequirements",
]);

/** ADR 0182 §2 — stamps the built ability with the head its factory was
 *  GIVEN: every argument (scope, filter, zone, counter type, …) the factory
 *  closes over in `matches` and otherwise drops. A function argument — a
 *  `condition`, an `interveningIf`, a narrowing predicate — is kept as the
 *  function: it is part of what `matches` was built from, and a reader that
 *  cannot compare it must see that it is there. The body keys above are left
 *  out, being on the ability already.
 *
 *  So every function the factory put on the ability other than `resolve` is
 *  DERIVED from this record, and a reader that is not the engine — the gold
 *  comparison (`convex/oracle/gold.ts`), where two `matches` closures render
 *  as one sentinel whatever scope they test — reads it in their place. The
 *  engine never reads it: `event` and `matches` stay the trigger scan's
 *  authority. Called by
 *  {@link withTriggerGate}, which every condition-taking factory routes its
 *  return through, and directly by the few factories that take no condition. */
export function withFactoryHead<T extends TriggeredAbility>(
    ability: T,
    args: object
): T {
    const head: Record<string, unknown> = {};
    const entries = Object.entries(args);
    for (let i = 0; i < entries.length; i++) {
        const [key, value] = entries[i];
        if (value === undefined || FACTORY_HEAD_OMITTED_KEYS.has(key)) continue;
        head[key] = value;
    }
    ability.factoryHead = head;
    return ability;
}

/** CR 702.175a — stamps the built ability as the TRIGGER half of an
 *  additional-cost keyword, linked to the `kickers[]` entry named by
 *  `twin.costId`. The ONE place the link is written, mirroring
 *  {@link withTriggerGate}: a keyword's trigger factory routes its return
 *  through this, and nothing else ever assigns the field.
 *
 *  Keyword-GENERIC on purpose. The behaviour the marker unlocks lives entirely
 *  in `ADDITIONAL_COST_KEYWORDS` (`gre/kicker.ts`) — `requiresTrigger` is what
 *  makes the twin mandatory — so Gift (CR 702.174) and Casualty become guarded
 *  by adding a table row and calling this helper, with no new guard code.
 *
 *  See {@link AdditionalCostTwin} for why the link has to be explicit at all. */
export function withAdditionalCostTwin<T extends TriggeredAbility>(
    ability: T,
    twin: AdditionalCostTwin
): T {
    ability.additionalCostTwin = { ...twin };
    return ability;
}

// ---------------------------------------------------------------------------
// 5. Per-Kicker check-time predicates (CR 702.33 / 603.4, issue #2015)
// ---------------------------------------------------------------------------

/** CR 702.33 — how many times the NAMED Kicker was paid to cast this
 *  permanent's spell, read from the per-Kicker payment record snapshotted onto
 *  the permanent as it entered the battlefield
 *  ({@link PermanentView.kickerPayments}, ADR 0079 / issue #1950).
 *
 *  FAIL-CLOSED by construction: an id the permanent has no entry for — a
 *  mistyped kicker id, a permanent that was never cast as a spell (a token, a
 *  reanimated card), a permanent whose payment record a CR 400.7 zone change
 *  already cleared — reads 0, never a truthy default. A gate built on this can
 *  therefore only ever fail to fire, never fire spuriously; a spurious fire is
 *  the strictly worse error, because a trigger that reaches the stack ANNOUNCES
 *  targets and emits `BECAME_TARGET` (issue #2015).
 *
 *  Deliberately a local read of the documented public fields rather than an
 *  import of `gre/kicker.ts`'s `additionalCostPaidCount` (the RESOLUTION-time
 *  authority
 *  over the same record): `gre/kicker.ts` pulls in `gre/state.ts`, and this
 *  module is imported — transitively — by every card file in the catalogue, so
 *  that edge would drag the whole engine into every card module's init graph.
 *  The two are pinned to identical behaviour by an agreement test
 *  (`__tests__/additionalCostPaidCondition.test.ts`). */
function additionalCostPaidTimes(
    self: PermanentView,
    kickerId: string
): number {
    // ADR 0085 — read across BOTH payment records, each sanitised on its own
    // (never summed raw: a corrupt string entry must still read 0, not
    // concatenate). The split at the write is about KICKED-ness (CR 702.33d),
    // which is a question about the SPELL; a per-id question is about ONE cost
    // entry, so "if its offspring cost was paid" (CR 702.175a) must answer yes
    // on a permanent that was never kicked. Mirrors `additionalCostPaidCount`
    // (`gre/kicker.ts`) leg for leg — the agreement test pins them.
    const times = (record: Record<string, number> | undefined): number => {
        const n = record?.[kickerId];
        return typeof n === "number" && n > 0 ? n : 0;
    };
    return times(self.kickerPayments) + times(self.unkickedCostPayments);
}

/** CR 603.4 check-time predicate — "if it was kicked with its {A} kicker",
 *  evaluated the instant the triggering event occurs, BEFORE the ability is
 *  put on the stack. A false answer means the ability never triggers at all
 *  (CR 603.4): no stack item, no target announcement, and therefore no
 *  `BECAME_TARGET` event to tax the auto-selected permanent's controller with
 *  a ward / "becomes the target" trigger (issue #2015).
 *
 *  Built for the Planeshift Battlemage cycle — "Kicker {A} and/or {B}" with one
 *  intervening-if ETB trigger per Kicker — where the AGGREGATE `wasKicked`
 *  boolean is not enough: it says "kicked with SOMETHING", so a Battlemage
 *  kicked with only its {G} Kicker would still put its {1}{B}-gated trigger on
 *  the stack. Pass it as `conditionOnSelf` (not `condition`) wherever the
 *  factory offers both: the predicate reads only `self`, so `withTriggerGate`
 *  can stamp a DECIDED gate the bot's value model can evaluate, instead of
 *  `UNDECIDABLE_TRIGGER_GATE` (issue #1936).
 *
 *  ALWAYS pair it with an `if { additionalCostPaid: "<id>" }` branch inside the
 *  ability's own `effects[]` — that branch, not an `interveningIf`, is the
 *  load-bearing resolution-time gate. It reads the RESOLVING STACK ITEM's own
 *  payment record (`buildTriggerItem`'s `...self` spread, `gre/triggers.ts`),
 *  so it still holds for an ability COPY put on the stack without re-running
 *  `matches` (CR 707.10 — "a copy of an activated ability isn't activated",
 *  and nothing re-checks a trigger condition for it), and for a
 *  `DelayedTriggerInstance`, which carries neither `triggerSourceId` nor
 *  `interveningIf`. All 12 Kicker call sites have it.
 *
 *  Also declaring this predicate as the ability's `interveningIf` is no longer
 *  WRONG — that prohibition is retired (issue #2042). It used to be a real
 *  CR 400.7 re-entry hazard: `resolveTopOfStackInner` (`gre/state.ts`)
 *  re-evaluated the predicate against the LIVE permanent, and a blink that
 *  reused the instance id re-read a `resetBattlefieldTransientState`-cleared
 *  `kickerPayments`. `removePermanentTo` now stamps a departure-time LKI
 *  snapshot (`StackItem.sourceLki`) onto every stack item sourced from the
 *  departing instance and `resolveTopOfStackInner` prefers it over the live
 *  permanent, so a live source reads live `kickerPayments` and a
 *  departed/blinked one reads the snapshot — both correct (CR 608.2h; not
 *  CR 603.10, the unrelated "look back in time" rule about whether an ability
 *  TRIGGERS at all). It is simply REDUNDANT: the `effects[]` branch already
 *  covers CR 603.4's resolution-time check and covers strictly more cases.
 *  The one thing an `interveningIf` adds is CR 603.4's literal outcome — the
 *  ability is "removed from the stack and does nothing" rather than resolving
 *  into an empty branch. So: no reason to add one, and no reason to churn the
 *  existing call sites onto it.
 *
 *  The mirror-image bug — a one-shot fact `resetBattlefieldTransientState`
 *  fails to clear, so the new object INHERITS it (`echoPending`,
 *  `startedTurnUntapped`, …) — is a separate gap, #2223. */
export function additionalCostPaidCondition(
    kickerId: string
): (self: PermanentView) => boolean {
    return (self) => additionalCostPaidTimes(self, kickerId) >= 1;
}

/** CR 702.33d + CR 603.4 check-time predicate — "if it was kicked", with no
 *  kicker named: at least one of the object's kicker costs was paid. Reads
 *  `kickerPayments` ALONE (ADR 0085): the sibling `unkickedCostPayments` record
 *  holds costs that never make a spell kicked. Local for the reason
 *  {@link additionalCostPaidTimes} is; the agreement test pins it to
 *  `totalKickerCount` (`gre/kicker.ts`). Pair it with an
 *  `if { kickerCount: true }` branch in the ability's own `effects[]`, the
 *  resolution-time gate. */
export function wasKickedCondition(self: PermanentView): boolean {
    return Object.values(self.kickerPayments ?? {}).some(
        (n) => typeof n === "number" && n > 0
    );
}
