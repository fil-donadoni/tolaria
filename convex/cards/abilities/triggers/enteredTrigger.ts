// `enteredTrigger` — specialized factory for `PERMANENT_ENTERED` triggered
// abilities (CR 603.6a — "when ~ enters the battlefield" triggers). Card
// authors declare scope, optional filter, optional condition and
// intervening-if predicates, and a resolve callback that receives a
// flattened payload identifying the permanent that entered. By far the most
// common scope is `self` (self-ETB triggers like Lich's drain or Elvish
// Visionary's draw).
//
// Mirrors `diedTrigger`'s shape on purpose: same scope vocabulary, same
// scope resolver (reused from `shared.ts`), same filter/condition/
// interveningIf wiring. The only differences are the event kind and the
// payload field naming exposed to `resolve`.

import type {
    AbilityMode,
    CardType,
    EffectOp,
    TargetRequirement,
} from "../../types";
import type {
    GameEvent,
    PermanentEnteredEvent,
    PermanentView,
    SpellContext,
    TriggeredAbility,
    TriggerStateView,
} from "../../types";
import type { PermanentFilter } from "../../filters";
import { matchesPermanentFilter, type MatchablePermanent } from "../../filters";
import {
    matchesPermanentScope,
    withTriggerGate,
    type PermanentScope,
} from "./shared";

/** Flattened payload (CR 603.6a) handed to an `enteredTrigger`'s resolve
 *  callback. The entering permanent is freshly on the battlefield by the time
 *  the trigger resolves; these fields snapshot the event's identifying
 *  information so resolvers don't have to narrow `event.type` themselves. */
export interface EnteredPermanentInfo {
    id: string;
    controllerId: string;
    types: ReadonlyArray<CardType>;
}

export interface EnteredTriggerArgs {
    id: string;
    oracleText: string;
    /** Source-relative scope (CR 109.2). For "another-yours" / "any-other"
     *  the entering permanent's instance id is compared to `self.id` so the
     *  source's own ETB doesn't fire the trigger. */
    scope: PermanentScope;
    /** Zone the source functions from (CR 113.6b). Defaults to the
     *  battlefield; `"graveyard"` makes `collectTriggers`' graveyard scan fire
     *  it when ANOTHER permanent enters ("When a creature with mana value 6 or
     *  greater enters, return this card from your graveyard …"). Meaningless
     *  with `scope: "self"` — a card in a graveyard is not the one entering. */
    zone?: "graveyard";
    /** Optional structural filter over the entering permanent (CR 603.6a —
     *  "whenever a creature with X enters"). Matches what the event snapshots:
     *  types, subtypes, keywords (`requireAbility` / `excludeAbility`), P/T,
     *  mana value, token-ness, tapped status and the controller relation. */
    filter?: PermanentFilter;
    /** CR 201.5 — "whenever THIS creature or another creature you control
     *  with flying enters": the source's own entry triggers whatever `filter`
     *  says, because "this creature" refers to the object itself and the
     *  narrowing describes only the OTHER permanents. Every other entrant is
     *  still gated by `scope` and `filter`. */
    orSelf?: boolean;
    /** CR 305.1 — "whenever you PLAY a land": only a land played as the
     *  special action (`PermanentEnteredEvent.wasPlayed`), never one an
     *  effect puts onto the battlefield (a fetched or reanimated land). */
    played?: boolean;
    /** CR 400.3 — "enters FROM YOUR GRAVEYARD": the entrant moved straight
     *  out of a graveyard, and that graveyard is the ability controller's —
     *  a card goes only to its owner's graveyard, so the entrant is owned by
     *  that player. A permanent spell cast from a graveyard does not count:
     *  it moved to the stack first (CR 601.2a) and enters from there
     *  (CR 608.3a), though its event carries `enteredFromGraveyard` too. */
    fromGraveyard?: "yours";
    /** CR 603.3d (issue #1193) — announcement-time target requirement for a
     *  TARGETED ETB trigger (Fury's "deals 4 damage divided among target
     *  creatures/planeswalkers", Subtlety's "target creature or planeswalker
     *  spell"). Forwarded verbatim onto the built `TriggeredAbility`; the
     *  engine locks the target(s) as the trigger goes on the stack. The
     *  resolve/effects body reads the announced slot via `ctx.targets` /
     *  `{ target: 0 }`. */
    targetRequirement?: TargetRequirement;
    /** CR 603.3d (issue #8475) — further INDEPENDENT target groups, chosen in
     *  order after `targetRequirement`. Forwarded verbatim. */
    additionalTargetRequirements?: TargetRequirement[];
    /** CR 603.4 check-time predicate. Evaluated once when the event fires;
     *  if false the trigger never goes on the stack. Use for arbitrary
     *  domain logic that can't be expressed by `scope` + `filter`. */
    condition?: (
        event: PermanentEnteredEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** CR 603.4 check-time predicate NARROWED to the source permanent alone —
     *  the decidable form of `condition` (issue #1936). Gates `matches`
     *  identically; the difference is that it is also retained on the built
     *  ability as a `{ onSelf }` `TriggerGate`, so a reader holding the
     *  instance (the bot's Effect Script value model) can decide whether this
     *  ability fires instead of assuming it always does. Prefer it over
     *  `condition` whenever the predicate reads only `self` — the "if its
     *  evoke/dash cost was paid" alternative-cost markers are the reference
     *  shape. Mutually exclusive with `condition` in practice (supplying both
     *  gates on both, but only this one is retained). */
    conditionOnSelf?: (self: PermanentView) => boolean;
    /** CR 603.4 intervening-if predicate. Evaluated at trigger-fire AND
     *  re-evaluated by the engine at resolve time; if false at resolve, the
     *  trigger fizzles (no `resolve` invocation, TRIGGER_FIZZLED event
     *  emitted). */
    interveningIf?: (
        event: PermanentEnteredEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** Effect run when the trigger resolves from the stack. Receives the
     *  full event plus a flattened `EnteredPermanentInfo` view so card bodies
     *  don't have to know the event's field naming. Mutually exclusive with
     *  `effects` (the DSL-first alternative below) — use exactly one. */
    resolve?: (
        ctx: SpellContext,
        event: PermanentEnteredEvent,
        entered: EnteredPermanentInfo
    ) => void;
    /** Effect Script (ADR 0045, issues #803/#727) — declarative alternative
     *  to `resolve`. It rides straight to the interpreter with the trigger's
     *  controller and `$source` bound (the firing event is NOT threaded in —
     *  a self-ETB effect that must inspect the entering permanent's
     *  characteristics stays imperative via `resolve`). Unlike
     *  `phaseTrigger` / `drawTrigger`, an ETB trigger's ability always
     *  belongs to the SOURCE permanent (the thing that has the "when this
     *  enters" ability) — the entering permanent is a separate payload, never
     *  the acting player — so `ctx.controller` inside the script is always the
     *  source's controller regardless of `scope`. That means `effects` is safe
     *  for every scope value (no `scope: "your"`-only restriction like
     *  `phaseTrigger`/`drawTrigger`); Glacial Chasm — "when this enters,
     *  sacrifice a land" — is the canonical example. Mutually exclusive with
     *  `resolve`. */
    effects?: EffectOp[];
    /** CR 603.3c (issue #2461) — announce-time mode list for a MODAL ETB
     *  trigger ("When this creature enters, choose one — • … • …"). Each mode
     *  carries its own `targetRequirement` and its own Effect Script; the
     *  controller announces exactly one as the trigger is put on the stack,
     *  before targets. Mutually exclusive with `resolve` / `effects` — the
     *  body lives on the modes — and forwarded verbatim onto the built
     *  `TriggeredAbility`. */
    modes?: AbilityMode[];
    /** CR 603.3b — "whenever ONE OR MORE ... enter" (Enduring Innocence). A
     *  single game action can put several permanents onto the battlefield at
     *  once, emitting one `PERMANENT_ENTERED` per permanent in the SAME
     *  `collectTriggers` batch; with this set the ability triggers ONCE for
     *  that batch instead of once per event. Opt-in and rare — a plain
     *  "whenever a creature enters" (Soul Warden) must keep firing per event.
     *  Forwarded verbatim onto the built `TriggeredAbility`, where
     *  `gre/triggers.ts` enforces it. */
    oncePerEventBatch?: boolean;
    /** CR 603.2 per-turn TRIGGER cap — "This ability triggers only once each
     *  turn" (Enduring Innocence). Bounds how many times the ability may
     *  TRIGGER, per SOURCE OBJECT; past the cap no stack item is created at
     *  all. Forwarded verbatim onto the built `TriggeredAbility`, where
     *  `gre/triggers.ts` enforces it against
     *  `CardInstanceState.triggersThisTurn`. Mirrors `attacksTrigger`'s own
     *  passthrough. */
    maxTriggersPerTurn?: number;
    /** CR 608.2b — "This ability still resolves if its target becomes
     *  illegal". Forwarded verbatim onto the built `TriggeredAbility`, where
     *  the target-legality gate reads it. */
    resolvesIfTargetsIllegal?: boolean;
    /** AI-only SHADOW Effect Script for a `resolve()` body (PRD #1423, issue
     *  #1519) — never executed, only walked by `OP_VALUERS` so the value model
     *  can see what an imperative ETB trigger does. Passed straight through to
     *  the built `TriggeredAbility`; see `CardDefinition.aiEffects` for the
     *  full contract. Meaningless alongside `effects` (a real script is
     *  already valued). */
    aiEffects?: EffectOp[];
}

/**
 * CR 400.3 — whether the entrant came out of the graveyard of `self`'s
 * controller: straight out of a graveyard (not cast from one, CR 601.2a), and
 * owned by that player. The source's own entry reads its owner off `self`;
 * another permanent's off the battlefield view, failing closed when absent.
 */
function enteredFromYourGraveyard(
    event: PermanentEnteredEvent,
    self: PermanentView,
    state: TriggerStateView | undefined
): boolean {
    if (event.enteredFromGraveyard !== true || event.wasCast === true)
        return false;
    const ownerId =
        event.instanceId === self.id
            ? self.ownerId
            : state?.players
                  .flatMap((p) => p.battlefield)
                  .find((p) => p.id === event.instanceId)?.ownerId;
    return ownerId === self.controllerId;
}

/** Whether a JSON-shaped node mentions the `$source` binding anywhere. */
function mentionsSource(node: unknown): boolean {
    if (node === "$source") return true;
    if (Array.isArray(node)) return node.some(mentionsSource);
    if (node === null || typeof node !== "object") return false;
    return Object.values(node).some(mentionsSource);
}

/** Does any body of this trigger — its script, its shadow script or a mode's
 *  script — schedule, at any nesting depth, a delayed trigger (CR 603.7a)
 *  whose pending consequence belongs to the entering permanent (issue #4758)?
 *
 *  Such a delayed trigger keeps its ETB realized, because what it will do
 *  still shows nowhere in the state the evaluation reads: one anchored to the
 *  source itself (Dash's return, a cleanup-step sacrifice of `$source`), or
 *  to no object at all (a draw at the next upkeep). One whose `watch` and
 *  `capture` name only OTHER objects is not: what it did and waits on stands
 *  on those objects (the land an earthbend animated, on the board; a card a
 *  flicker exiled, priced by `pendingBattlefieldReturns`), so the ETB that
 *  scheduled it is spent like any other, and counting it on the source too
 *  would price it twice. */
export function schedulesSourcePendingDelayedTrigger(
    args: Pick<EnteredTriggerArgs, "effects" | "aiEffects" | "modes">
): boolean {
    const bodies: unknown[] = [args.effects, args.aiEffects].concat(
        (args.modes ?? []).map((m) => m.effects)
    );
    const walk = (node: unknown): boolean => {
        if (Array.isArray(node)) return node.some(walk);
        if (node === null || typeof node !== "object") return false;
        const op = node as {
            op?: unknown;
            watch?: unknown;
            capture?: Record<string, unknown>;
        };
        if (op.op === "delayedTrigger") {
            const anchors = [
                op.watch,
                ...Object.values(op.capture ?? {}),
            ].filter((a) => a !== undefined);
            if (anchors.length === 0 || anchors.some(mentionsSource)) {
                return true;
            }
        }
        return Object.values(node).some(walk);
    };
    return walk(bodies);
}

/** Builds a `TriggeredAbility` listening for `PERMANENT_ENTERED` events
 *  (CR 603.6a). The factory handles event-type narrowing, scope gating,
 *  filter matching, and CR 603.4 wiring so card authors write only
 *  the effect body. */
export function enteredTrigger(args: EnteredTriggerArgs): TriggeredAbility {
    // The graveyard scan (`collectTriggers`) reads neither the per-turn cap nor
    // the batch collapse, and a graveyard card is never the one entering: refuse
    // the combinations that would be silently inert or silently ignored.
    if (
        args.zone !== undefined &&
        (args.scope === "self" ||
            args.oncePerEventBatch ||
            args.maxTriggersPerTurn !== undefined)
    )
        throw new Error(
            `enteredTrigger ${args.id}: zone "${args.zone}" cannot combine with scope "self", oncePerEventBatch or maxTriggersPerTurn`
        );
    const ability: TriggeredAbility = {
        id: args.id,
        oracleText: args.oracleText,
        event: "PERMANENT_ENTERED",
        matches: (event, self, state) => {
            if (event.type !== "PERMANENT_ENTERED") return false;
            const identity = {
                instanceId: event.instanceId,
                controllerId: event.controllerId,
            };
            if (!matchesPermanentScope(args.scope, identity, self))
                return false;
            if (args.played === true && event.wasPlayed !== true) return false;
            if (
                args.fromGraveyard === "yours" &&
                !enteredFromYourGraveyard(event, self, state)
            )
                return false;
            const ownEntry =
                args.orSelf === true && event.instanceId === self.id;
            if (args.filter !== undefined && !ownEntry) {
                const subject: MatchablePermanent = {
                    id: event.instanceId,
                    types: event.types,
                    // CR 205.3 — snapshotted by `emitPermanentEntered`; an
                    // event without it matches no subtype filter.
                    subtypes: event.subtypes ? event.subtypes.slice() : [],
                    // CR 603.10 + CR 613.1f — the keywords it has as it
                    // entered, layer 6 applied (`emitPermanentEntered`); an
                    // event without them matches no `requireAbility` filter.
                    staticAbilities: event.keywords ?? [],
                    controllerId: event.controllerId,
                    // CR 603.2 / 613.4 — the entering permanent's EFFECTIVE
                    // power/toughness, snapshotted by `emitPermanentEntered`
                    // with continuous effects already applied (an anthem, a
                    // +1/+1 counter it entered with). Present only for a
                    // creature; a `powerAtMost`/`powerAtLeast` filter against
                    // an absent value fails CLOSED (`matchesPermanentFilter`),
                    // which is what an older serialized event without the
                    // field must do. Mirrors `diedTrigger`'s own subject,
                    // which has carried the `CREATURE_DIED` P/T LKI since it
                    // shipped.
                    power: event.power,
                    toughness: event.toughness,
                    // CR 202.3 — mana value snapshot for `manaValueAtLeast`;
                    // absent on an older event → that filter fails CLOSED.
                    manaValue: event.manaValue,
                    // CR 111.1 (issue #3220) — "whenever a creature TOKEN you
                    // control enters". Snapshotted by `emitPermanentEntered`
                    // like the P/T above. An event without the field leaves
                    // this undefined, and `matchesPermanentFilter` compares
                    // `isToken === true`, so the two filter directions degrade
                    // OPPOSITELY: `isToken: true` fails CLOSED (never fires,
                    // which is what this issue found) and `isToken: false`
                    // fails OPEN (fires on tokens too). Both directions are
                    // pinned in `gre/__tests__/tokenEnteredTrigger.test.ts` —
                    // only the first has a shipped card.
                    isToken: event.isToken,
                    // CR 603.6a + CR 110.5b — the tapped status AS IT ENTERED
                    // ("when this land enters untapped"), snapshotted by
                    // `emitPermanentEntered`; absent = entered untapped.
                    isTapped: event.enteredTapped === true,
                };
                // CR 105.2 — the colours it entered with, read only when the
                // filter asks about colour (an eager read is seen by the
                // migration corpus as a dependency of every enters closure).
                // CR 105.2c — an event without the colour snapshot cannot
                // tell colourless from unknown: a colour filter fails CLOSED.
                if (
                    args.filter.colors !== undefined ||
                    args.filter.excludeColors !== undefined ||
                    args.filter.colorCountAtLeast !== undefined
                ) {
                    if (event.colors === undefined) return false;
                    subject.colors = event.colors;
                }
                if (
                    !matchesPermanentFilter(subject, args.filter, {
                        selfInstanceId: self.id,
                        selfControllerId: self.controllerId,
                    })
                ) {
                    return false;
                }
            }
            if (
                args.condition !== undefined &&
                !args.condition(event, self, state)
            ) {
                return false;
            }
            if (
                args.conditionOnSelf !== undefined &&
                !args.conditionOnSelf(self)
            ) {
                return false;
            }
            return true;
        },
        // ADR 0045 (issues #803/#727) — a declarative Effect Script bypasses
        // the event-narrowing `resolve` wrapper entirely: it rides straight to
        // the interpreter, which binds the controller and `$source` from the
        // resolution context. Because an ETB ability belongs to its source,
        // `ctx.controller` is the source's controller for every scope.
        // Mutually exclusive with `resolve`.
        // CR 603.3c / 700.2b (issue #2461) — a MODAL trigger normally has
        // NEITHER: its body lives on the announced mode, so with `modes` alone
        // the factory synthesizes no `resolve` wrapper (there would be no
        // `args.resolve` to call).
        //
        // A body passed ALONGSIDE `modes` is NOT swallowed here: it is
        // forwarded verbatim so `validateAbilityEffectScript` — the
        // catalogue-wide authority on modes[]-XOR-body — actually SEES the
        // conflict and fails the gate. Dropping it silently is how an author's
        // mode-less body would ship inert, and it would make that check
        // unreachable for every factory-authored card.
        ...(args.effects ? { effects: args.effects } : {}),
        ...(args.resolve || (!args.effects && !args.modes)
            ? {
                  resolve: (ctx: SpellContext, event: GameEvent) => {
                      if (event.type !== "PERMANENT_ENTERED") return;
                      const entered: EnteredPermanentInfo = {
                          id: event.instanceId,
                          controllerId: event.controllerId,
                          types: event.types,
                      };
                      args.resolve!(ctx, event, entered);
                  },
              }
            : {}),
    };
    if (args.zone !== undefined) {
        ability.zone = args.zone;
    }
    if (args.modes !== undefined) {
        ability.modes = args.modes;
    }
    if (args.targetRequirement !== undefined) {
        ability.targetRequirement = args.targetRequirement;
    }
    if (args.additionalTargetRequirements !== undefined) {
        ability.additionalTargetRequirements =
            args.additionalTargetRequirements;
    }
    if (args.aiEffects !== undefined) {
        ability.aiEffects = args.aiEffects;
    }
    if (args.resolvesIfTargetsIllegal) {
        ability.resolvesIfTargetsIllegal = true;
    }
    if (args.oncePerEventBatch) {
        ability.oncePerEventBatch = true;
    }
    if (args.maxTriggersPerTurn !== undefined) {
        ability.maxTriggersPerTurn = args.maxTriggersPerTurn;
    }
    if (args.interveningIf !== undefined) {
        const userInterveningIf = args.interveningIf;
        ability.interveningIf = (event, self, state) => {
            if (event.type !== "PERMANENT_ENTERED") return false;
            return userInterveningIf(event, self, state);
        };
    }
    return withTriggerGate(ability, args);
}
