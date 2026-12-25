// Factory for SPELL_CAST triggered abilities (CR 603.2 + 601.2i). Card
// authors declare scope + filter + resolve; the factory wires event-type
// narrowing, caster-scope gating, SpellFilter matching, and optional
// condition + engine-level intervening-if plumbing (both CR 603.4).
//
// Last-known-information (CR 603.10) for SPELL_CAST is delivered to the
// resolve callback via the `spell` derived payload — caller code never has
// to re-read the card registry or narrow the event type itself.

import type {
    CardType,
    Color,
    EffectOp,
    GameEvent,
    PermanentView,
    SpellCastEvent,
    SpellContext,
    SpellCopiedEvent,
    TargetRequirement,
    TriggerStateView,
    TriggeredAbility,
} from "../../types";
import type { SpellFilter } from "../../filters";
import { matchesSpellFilter } from "../../filters";
import { withTriggerGate } from "./shared";

/** Caster scope for a spell-cast trigger. Resolved against the source's
 *  controller at trigger-fire time (CR 109.4).
 *
 *  - "you"       — fires only when the source's controller is the caster
 *                  (Verduran Enchantress).
 *  - "opponents" — fires when any player other than the source's controller
 *                  is the caster.
 *  - "any"       — fires on any caster (Crystal Rod and the rest of the
 *                  color-sphere cycle).
 *  - "self"      — fires when the spell being cast is this very source
 *                  (CR 603.6e "when you cast this spell"). Identified by
 *                  matching the event's spell instance id to the source's
 *                  own id. No LEA card currently uses this scope.
 */
export type SpellCastScope = "you" | "opponents" | "any" | "self";

/** Last-known-information payload handed to a `spellCastTrigger.resolve`
 *  callback. Mirrors the fields the engine snapshots on `SpellCastEvent`
 *  (CR 601.2i + 603.10) so the resolve body can read the cast spell's
 *  identity without re-narrowing the event or hitting the registry. */
export interface SpellCastDerived {
    instanceId: string;
    casterId: string;
    cardId: string;
    types: ReadonlyArray<CardType>;
    subtypes: ReadonlyArray<string>;
    colors: ReadonlyArray<Color>;
}

export interface SpellCastTriggerArgs {
    /** Stable id on the source's `triggeredAbilities[]`. */
    id: string;
    /** Oracle text shown on the stack (CR 603.2). */
    oracleText: string;
    /** Caster gate (see `SpellCastScope`). */
    scope: SpellCastScope;
    /** "Whenever you cast OR COPY a … spell" (CR 707.10 — a copy isn't cast, so
     *  the one Oracle line fires on two events, CR 603.2). Only `scope`,
     *  `filter` and `effects` apply to a copy: `condition`, `interveningIf` and
     *  `resolve` are typed against the cast event's cast-only tallies, so
     *  pairing them with this flag throws, as does `scope: "self"`. */
    alsoOnCopy?: boolean;
    /** Optional filter against the cast spell's characteristics
     *  (CR 601.2i — types / subtypes / colors). Spells are not permanents,
     *  so `SpellFilter` is intentionally narrower than `PermanentFilter`. */
    filter?: SpellFilter;
    /** CR 603.3d — announcement-time target requirement for a TARGETED cast
     *  trigger ("When you cast this spell, exile up to one target permanent
     *  that's one or more colors" — Ugin, Eye of the Storms). Forwarded verbatim
     *  onto the built `TriggeredAbility`, exactly as `enteredTrigger` /
     *  `attacksTrigger` / `phaseTrigger` already forward theirs; the engine
     *  locks the target(s) as the trigger goes on the stack
     *  (`raiseTriggerTargetSelection`, `gre/rules.ts`). The `effects` body reads
     *  the announced slot as `{ target: 0 }`. */
    targetRequirement?: TargetRequirement;
    /** Additional predicate at trigger-check time (CR 603.4). Receives the
     *  narrowed event, the source view, and the read-only state view for
     *  cards that need to inspect persistent game state beyond scope+filter. */
    condition?: (
        event: SpellCastEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** A check-time predicate decided from the source alone (CR 603.4), so
     *  `withTriggerGate` stamps a DECIDED gate the bot's value model can
     *  evaluate. For `scope: "self"` the source is the spell itself: its stack
     *  item carries the cast-time payment records (CR 601.2b). */
    conditionOnSelf?: (self: PermanentView) => boolean;
    /** Intervening-if predicate (CR 603.4). Re-evaluated by the engine at
     *  resolve time; returning false fizzles the trigger. */
    interveningIf?: (
        event: SpellCastEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** CR 603.2 — "This ability triggers only once each turn", counted per
     *  source object (`TriggeredAbility.maxTriggersPerTurn`). Battlefield
     *  sources only: the tally lives on the permanent, so `scope: "self"`
     *  (the spell itself, off the stack) throws. */
    maxTriggersPerTurn?: number;
    /** Resolution body. Receives the engine `SpellContext`, the original
     *  `SpellCastEvent`, and the derived `spell` payload. Mutually exclusive
     *  with `effects` — supply exactly one (DSL-first, ADR 0045). Use
     *  `resolve` when the effect must inspect the firing spell (the `spell`
     *  payload); use `effects` for an event-independent effect. */
    resolve?: (
        ctx: SpellContext,
        event: SpellCastEvent,
        spell: SpellCastDerived
    ) => void;
    /** Effect Script (ADR 0045) — the trigger's resolution as declarative,
     *  JSON-pure Ops, run through the shared interpreter with the source's
     *  controller bound. The DSL-first default for a spell-cast trigger whose
     *  effect does NOT read the firing spell (e.g. Argothian Enchantress'
     *  mandatory "draw a card"). Mutually exclusive with `resolve`. */
    effects?: EffectOp[];
    /** aiEffects shadow script (PRD #1423, issue #1431/#1519) — a
     *  valuation-only Effect Script, NEVER executed, walked by the same
     *  `OP_VALUERS` a real `effects[]` script uses. Plugs the AI-blind gap
     *  for a `resolve()`-bodied cast trigger (a bare `resolve` gives the
     *  bot's card-quality signal nothing to walk). Only meaningful alongside
     *  `resolve` — a trigger already on `effects[]` doesn't need it. */
    aiEffects?: EffectOp[];
}

/** Reusable "this is exactly the caster's Nth spell this turn" trigger
 *  condition (issue #1343, CR 601.2i). Reads
 *  `SpellCastEvent.casterSpellCountThisTurn` — the caster's own tally of
 *  spells cast STRICTLY BEFORE this one this turn, the per-player
 *  counterpart of Storm's global `priorSpellCount` (ADR 0052). For the
 *  caster's Nth spell the prior count is exactly N-1, so `nthSpellThisTurn(2)`
 *  is connive's "whenever a player casts their SECOND spell each turn" (CR
 *  701.50, Ledger Shredder); `nthSpellThisTurn(1)` is "their first spell",
 *  and so on for any future cube resident sharing the template (Nashi-style
 *  effects). An undefined field (a pre-#1343 hand-built test fixture, or an
 *  emitter that predates it) reads as the caster's FIRST spell (count 0),
 *  mirroring `priorSpellCount`'s own fallback convention. Pass the result to
 *  `spellCastTrigger`'s `condition` — combine with `scope: "any"` for
 *  connive's "a PLAYER casts their second spell" (any caster, not just this
 *  permanent's controller). */
export function nthSpellThisTurn(
    n: number
): NonNullable<SpellCastTriggerArgs["condition"]> {
    return (event) => (event.casterSpellCountThisTurn ?? 0) === n - 1;
}

/** "If you've cast another spell this turn" (CR 603.4) for a `scope: "self"`
 *  trigger, as both `condition` and `interveningIf`. Reads the caster's LIVE
 *  tally rather than the event's frozen snapshot, so the check on resolution is
 *  a real one. The tally already counts this spell (`emitSpellCastEvent`
 *  advances it before the trigger scan), so "another" means two. */
export const castAnotherSpellThisTurn: NonNullable<
    SpellCastTriggerArgs["condition"]
> = (event, _self, state) =>
    (state?.players.find((p) => p.id === event.casterId)?.spellsCastThisTurn ??
        0) >= 2;

/** The one card type an `nthSpellOfTypeThisTurn` count is scoped to:
 *  `types` counts spells WITH the type ("your second creature spell"),
 *  `excludeTypes` spells WITHOUT it ("your fourth noncreature spell"). A
 *  single type on one side only — that is all a per-type tally can answer
 *  (CR 205.2b: a spell counts once under each of its types, so the joint
 *  count of two types is not recoverable from it). Field names mirror
 *  `SpellFilter`. */
export type SpellTypeCountScope =
    | { types: CardType; excludeTypes?: never }
    | { excludeTypes: CardType; types?: never };

/** "This is exactly the caster's Nth <type> spell this turn" (CR 601.2i,
 *  CR 205.2b) — the type-scoped sibling of {@link nthSpellThisTurn}. True when
 *  the cast spell itself matches `scope` and the caster had cast exactly N-1
 *  matching spells before it this turn. Reads the event's pre-cast snapshots
 *  (`casterSpellTypeCountsThisTurn`, `casterSpellCountThisTurn`), so the
 *  count is the one at the moment of casting: a third creature spell cast
 *  while the second's trigger waits does not retroactively change it. A
 *  non-type count is the caster's total minus the type's entry. Usable as both
 *  `condition` and `interveningIf` (CR 603.4 checks it at trigger time and
 *  again on resolution). */
export function nthSpellOfTypeThisTurn(
    n: number,
    scope: SpellTypeCountScope
): NonNullable<SpellCastTriggerArgs["condition"]> {
    return (event) => {
        const counts = event.casterSpellTypeCountsThisTurn ?? {};
        if (scope.types !== undefined) {
            if (!event.spellTypes.includes(scope.types)) return false;
            return (counts[scope.types] ?? 0) === n - 1;
        }
        if (event.spellTypes.includes(scope.excludeTypes)) return false;
        const prior =
            (event.casterSpellCountThisTurn ?? 0) -
            (counts[scope.excludeTypes] ?? 0);
        return prior === n - 1;
    };
}

/** "This is the first <subtype> spell [other than <this card>] you've cast this
 *  turn" (CR 601.2i, CR 205.3) — true when the cast spell has `subtype` and the
 *  caster had cast no earlier spell of that subtype this turn. With
 *  `exceptSelf`, spells of the source's own card never count: the cast spell
 *  itself must not be it, and an earlier cast of it is not an earlier Otter
 *  ("the first Otter spell other than Alania"). Reads the event's pre-cast
 *  record (`casterPriorSpellsThisTurn`), so it is the answer at the moment of
 *  casting. Usable as `condition` and `interveningIf` (CR 603.4). */
export function firstSpellOfSubtypeThisTurn(
    subtype: string,
    opts: { exceptSelf?: boolean } = {}
): NonNullable<SpellCastTriggerArgs["condition"]> {
    return (event, self) => {
        const selfCardId = (self.card as { id?: string }).id;
        const excluded = (cardId: string) =>
            opts.exceptSelf === true && cardId === selfCardId;
        if (!event.spellSubtypes.includes(subtype)) return false;
        if (excluded(event.spellCardId)) return false;
        return !(event.casterPriorSpellsThisTurn ?? []).some(
            (prior) =>
                prior.subtypes.includes(subtype) && !excluded(prior.cardId)
        );
    };
}

function castInScope(
    event: SpellCastEvent | SpellCopiedEvent,
    self: PermanentView,
    scope: SpellCastScope
): boolean {
    // CR 707.10 — a copy belongs to the player who copied it, never to the
    // original spell's caster.
    const playerId =
        event.type === "SPELL_COPIED" ? event.copierId : event.casterId;
    if (scope === "any") return true;
    if (scope === "you") return playerId === self.controllerId;
    if (scope === "opponents") return playerId !== self.controllerId;
    // "self" — the spell being cast IS this source (CR 603.6e).
    return event.spellInstanceId === self.id;
}

/** Returns a `TriggeredAbility` for a SPELL_CAST trigger (CR 603.2 + 601.2i).
 *  The factory handles event-type narrowing, scope gating, SpellFilter
 *  matching, and last-known-information delivery so card definitions stay
 *  declarative. */
export function spellCastTrigger(args: SpellCastTriggerArgs): TriggeredAbility {
    if ((args.resolve === undefined) === (args.effects === undefined)) {
        throw new Error(
            `spellCastTrigger(${args.id}): supply exactly one of resolve / effects`
        );
    }
    if (
        args.alsoOnCopy &&
        (args.resolve ||
            args.condition ||
            args.conditionOnSelf ||
            args.interveningIf ||
            args.scope === "self")
    ) {
        throw new Error(
            `spellCastTrigger(${args.id}): alsoOnCopy takes only scope you/opponents/any, filter and effects`
        );
    }
    if (args.maxTriggersPerTurn !== undefined && args.scope === "self") {
        throw new Error(
            `spellCastTrigger(${args.id}): maxTriggersPerTurn needs a battlefield source, not scope "self"`
        );
    }
    const built: TriggeredAbility = {
        id: args.id,
        oracleText: args.oracleText,
        event: args.alsoOnCopy ? ["SPELL_CAST", "SPELL_COPIED"] : "SPELL_CAST",
        ...(args.maxTriggersPerTurn !== undefined
            ? { maxTriggersPerTurn: args.maxTriggersPerTurn }
            : {}),
        matches: (event: GameEvent, self, state) => {
            if (
                event.type !== "SPELL_CAST" &&
                !(args.alsoOnCopy && event.type === "SPELL_COPIED")
            ) {
                return false;
            }
            if (!castInScope(event, self, args.scope)) return false;
            if (args.filter !== undefined) {
                const spell = {
                    types: event.spellTypes,
                    subtypes: event.spellSubtypes,
                    colors: event.spellColors,
                    // CR 202.3e — the cast spell's mana value on the stack, X
                    // included; absent (a copy, a hand-built fixture), a
                    // mana-value bound fails closed.
                    ...(event.type === "SPELL_CAST" &&
                    event.spellManaValue !== undefined
                        ? { manaValue: event.spellManaValue }
                        : {}),
                };
                if (!matchesSpellFilter(spell, args.filter)) return false;
            }
            if (
                args.condition &&
                event.type === "SPELL_CAST" &&
                !args.condition(event, self, state)
            ) {
                return false;
            }
            if (args.conditionOnSelf && !args.conditionOnSelf(self)) {
                return false;
            }
            return true;
        },
    };
    // CR 603.6e (issue #2319) — a "when you cast THIS spell" trigger's source
    // is the spell on the stack, not a battlefield permanent, so it is invisible
    // to `collectTriggers`' battlefield/graveyard sweep. Mark it for
    // `collectCastTriggers`, which scans the just-announced spell at the cast
    // choke point. Only `scope: "self"` earns the marker: every other scope
    // watches OTHER spells from a permanent already on the battlefield, where
    // the normal scan finds it.
    if (args.scope === "self") built.functionsFromStack = true;
    // CR 603.3d — the trigger announces its own targets as it goes on the stack.
    if (args.targetRequirement !== undefined) {
        built.targetRequirement = args.targetRequirement;
    }
    if (args.effects !== undefined) {
        built.effects = args.effects;
    } else {
        if (args.aiEffects !== undefined) built.aiEffects = args.aiEffects;
        const resolveFn = args.resolve!;
        built.resolve = (ctx, event) => {
            if (event.type !== "SPELL_CAST") return;
            resolveFn(ctx, event, {
                instanceId: event.spellInstanceId,
                casterId: event.casterId,
                cardId: event.spellCardId,
                types: event.spellTypes,
                subtypes: event.spellSubtypes,
                colors: event.spellColors,
            });
        };
    }
    if (args.interveningIf) {
        const ifFn = args.interveningIf;
        built.interveningIf = (event: GameEvent, self, state) => {
            if (event.type !== "SPELL_CAST") return false;
            return ifFn(event, self, state);
        };
    }
    return withTriggerGate(built, args);
}
