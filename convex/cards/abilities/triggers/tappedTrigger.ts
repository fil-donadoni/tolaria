// tappedTrigger — CR 701.26a (becomes tapped) + CR 605 (mana ability tap).
//
// Produces a TriggeredAbility listening to PERMANENT_TAPPED. Card authors
// declare scope (relation between the tapped permanent and the source),
// optional permanent filter (types/subtypes/keywords), and optional
// `forMana` discriminator that gates on whether the tap paid a mana
// ability's cost (CR 605). Emitted by the shared tap choke point
// (`tapPermanent`: attack taps, tap-other costs, Twiddle-style effects) so
// non-mana taps feed Lifetap-style / Magda triggers, and by the mana-payment
// paths so mana taps feed Mana Flare / Manabarbs / Wild Growth.
//
// `condition` runs at trigger-check time only (CR 603.4). `interveningIf`
// runs both at check time and is re-evaluated at resolve time by the
// engine (CR 603.4) — if false at resolve, the trigger fizzles.

import type {
    AbilityMode,
    EffectOp,
    GameEvent,
    PermanentTappedEvent,
    PermanentView,
    SpellContext,
    TriggerStateView,
    TriggeredAbility,
    TapManaBonusForPotential,
    ManaCost,
    CardType,
    TargetRequirement,
} from "../../types";
import { matchesPermanentFilter, type PermanentFilter } from "../../filters";
import {
    matchesPermanentScope,
    type PermanentScope,
    withTriggerGate,
} from "./shared";

export interface TappedTriggerArgs {
    /** Stable id on the source CardDefinition's triggeredAbilities[]. */
    id: string;
    /** Oracle text shown on the stack and in context menus. */
    oracleText: string;
    /** Relation between the tapped permanent and the source (CR 109.2). */
    scope: PermanentScope;
    /** Optional declarative filter over the tapped permanent (types,
     *  subtypes, controllerRelation, ...). Combined with `scope` via AND. */
    filter?: PermanentFilter;
    /** CR 605.1 — gate on "tapped for mana". `true` only mana-ability taps,
     *  `false` only non-mana taps, undefined matches either. */
    forMana?: boolean;
    /** CR 605.1b / 605.4 — this tap trigger is itself a MANA ABILITY (it could
     *  add mana when it resolves and has no target: Wild Growth, Mana Flare,
     *  Gauntlet of Might, Snowfall). The engine resolves it immediately without
     *  using the stack, so the extra mana is in the pool within the same cost
     *  payment that tapped the land. Leave `false`/undefined for a `forMana` tap
     *  trigger that adds NO mana (Manabarbs' damage) — that one uses the stack. */
    manaAbility?: boolean;
    /** CR 605.4 — declarative descriptor of the guaranteed extra mana this
     *  mana-ability tap trigger adds, for the PREDICTIVE potential-mana models
     *  (castability gate + auto-tap solver). See
     *  `TriggeredAbility.manaBonusForPotential`. Omit for a restricted-mana
     *  bonus (Snowfall) — it must stay invisible to spell affordability. */
    manaBonusForPotential?: TapManaBonusForPotential;
    /** CR 603.3d — targets this tap trigger announces as it is PUT ON THE
     *  STACK, the way a spell announces them ("whenever this creature becomes
     *  tapped, it deals 1 damage to any target"). Passed through verbatim to
     *  the built ability, where `raiseTriggerTargetSelection` (`gre/rules.ts`)
     *  drives the choice; the script reads the announced slot as
     *  `{ target: 0 }`. */
    targetRequirement?: TargetRequirement;
    /** CR 603.4 check-time predicate. Runs after scope+filter+forMana pass. */
    condition?: (
        event: PermanentTappedEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** CR 603.4 intervening-if. Engine re-evaluates at resolve time; false
     *  resolves to a fizzle (no `resolve` invocation, TRIGGER_FIZZLED event). */
    interveningIf?: (
        event: PermanentTappedEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** Effect Script (ADR 0045) — the DSL-first default. Rides straight to the
     *  interpreter with the source's controller and `$source` bound, and the
     *  firing event as `ctx.triggerEvent` (on the stack and on the CR 605.4
     *  immediate mana-ability path alike). The tapped permanent's controller —
     *  "THAT land's controller" (Psychic Venom), "its controller adds"
     *  (Wild Growth) — is `{ ref: "$event.controllerId" }`, the
     *  `PERMANENT_TAPPED` row of `EVENT_FIELD_REGISTRY` (ADR 0049). Its
     *  `manaProduced` map is NOT reachable from a script (issue #3742), so
     *  "one mana of any type that land produced" (Mana Flare) still needs a
     *  `resolve` callback. Mutually exclusive with `resolve`. */
    effects?: EffectOp[];
    /** CR 603.3c — announce-time mode list for a MODAL tap trigger ("Whenever
     *  enchanted artifact becomes tapped, choose one — • … • …", Relic Bind).
     *  Each mode carries its own `targetRequirement` and Effect Script; the
     *  controller announces exactly one as the trigger goes on the stack.
     *  Mutually exclusive with `resolve` / `effects`; forwarded verbatim. */
    modes?: AbilityMode[];
    /** Resolution effect. Receives a pre-narrowed event + a derived payload
     *  exposing the tapped permanent's last-known fields plus `manaProduced`
     *  (CR 605.4) when `forMana` was true. Card authors never narrow
     *  `event.type` inside the body. Mutually exclusive with `effects`. */
    resolve?: (
        ctx: SpellContext,
        event: PermanentTappedEvent,
        tapped: {
            id: string;
            controllerId: string;
            types: ReadonlyArray<CardType>;
            subtypes: ReadonlyArray<string>;
            forMana: boolean;
            manaProduced?: ManaCost;
        }
    ) => void;
    /** aiEffects shadow script (PRD #1423, issue #1431/#1519) — a
     *  valuation-only Effect Script, NEVER executed, walked by the same
     *  `OP_VALUERS` a real `effects[]` script uses. Plugs the AI-blind gap
     *  for a `resolve()`-bodied tap trigger (a bare `resolve` gives the
     *  bot's card-quality signal nothing to walk). Only meaningful alongside
     *  `resolve` — a card already on `effects[]` doesn't need it. */
    aiEffects?: EffectOp[];
}

export function tappedTrigger(args: TappedTriggerArgs): TriggeredAbility {
    if (
        args.effects === undefined &&
        args.resolve === undefined &&
        args.modes === undefined
    ) {
        throw new Error(
            `tappedTrigger("${args.id}"): declare either effects[] or resolve (or modes[] for a modal trigger) — none was given`
        );
    }
    const userResolve = args.resolve;
    const tappedMatches = (
        event: PermanentTappedEvent,
        self: PermanentView,
        state?: TriggerStateView
    ): boolean => {
        if (args.forMana !== undefined && event.forMana !== args.forMana) {
            return false;
        }
        if (
            !matchesPermanentScope(
                args.scope,
                {
                    instanceId: event.permanentId,
                    controllerId: event.controllerId,
                },
                self
            )
        ) {
            return false;
        }
        if (args.filter) {
            const candidate = {
                id: event.permanentId,
                types: event.permanentTypes,
                subtypes: event.permanentSubtypes,
                supertypes: event.permanentSupertypes,
                staticAbilities: [] as ReadonlyArray<string>,
                controllerId: event.controllerId,
            };
            const ok = matchesPermanentFilter(candidate, args.filter, {
                selfInstanceId: self.id,
                selfControllerId: self.controllerId,
            });
            if (!ok) return false;
        }
        if (args.condition && !args.condition(event, self, state)) return false;
        return true;
    };

    const ability: TriggeredAbility = {
        id: args.id,
        oracleText: args.oracleText,
        event: "PERMANENT_TAPPED",
        ...(args.targetRequirement
            ? { targetRequirement: args.targetRequirement }
            : {}),
        // CR 605.1b / 605.4 — a mana-adding tap trigger resolves immediately
        // without using the stack; the engine reads this flag in
        // `processPendingActionTriggers`.
        ...(args.manaAbility ? { manaAbility: true } : {}),
        // CR 605.4 — declarative extra-mana descriptor for the predictive
        // potential-mana models (castability gate + auto-tap solver).
        ...(args.manaBonusForPotential
            ? { manaBonusForPotential: args.manaBonusForPotential }
            : {}),
        matches: (event: GameEvent, self, state) => {
            if (event.type !== "PERMANENT_TAPPED") return false;
            return tappedMatches(event, self, state);
        },
        // ADR 0045 — an `effects[]` script is compiled downstream by
        // `getAbilityEffectFn` (effectRegistry.ts); the factory only passes it
        // through. Otherwise wrap the imperative resolve with the tapped-payload.
        ...(args.effects
            ? { effects: args.effects }
            : args.modes && !args.resolve
              ? {}
              : {
                    resolve: (ctx: SpellContext, event: GameEvent) => {
                        if (event.type !== "PERMANENT_TAPPED") return;
                        userResolve!(ctx, event, {
                            id: event.permanentId,
                            controllerId: event.controllerId,
                            types: event.permanentTypes,
                            subtypes: event.permanentSubtypes,
                            forMana: event.forMana,
                            manaProduced: event.manaProduced,
                        });
                    },
                }),
        ...(args.aiEffects ? { aiEffects: args.aiEffects } : {}),
    };

    if (args.modes !== undefined) ability.modes = args.modes;

    if (args.interveningIf) {
        const cb = args.interveningIf;
        ability.interveningIf = (event, self, state) => {
            if (event.type !== "PERMANENT_TAPPED") return false;
            return cb(event, self, state);
        };
    }

    return withTriggerGate(ability, args);
}
