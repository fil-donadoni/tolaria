// exertedTrigger — CR 701.43a (exert).
//
// Produces a TriggeredAbility listening to PERMANENT_EXERTED, emitted by both
// exert payment sites (`gre/exert.ts`): the optional attack cost (CR 701.43d /
// 508.1g) and the `cost.exertThis` activation-cost leg (CR 602.1a). Card
// authors declare scope (relation between the exerted permanent and the
// source) plus an optional filter, as every permanent-event factory does.
//
// Two readings share this one head:
//  - `scope: "self"` — the LINKED "when you do" trigger printed in the same
//    paragraph as "You may exert this creature as it attacks" (CR 701.43d /
//    607.2h): it refers only to the exert its own static ability caused, so
//    it matches this permanent's own exert and nothing else (Glorybringer).
//  - `scope: "yours"` + a creature filter — "Whenever you exert a creature"
//    (CR 701.43a: only a permanent's controller chooses to exert it), any
//    exert of a creature you control, by either payment site.
//
// `condition` runs at trigger-check time only (CR 603.4). `interveningIf` runs
// both at check time and is re-evaluated at resolve time by the engine
// (CR 603.4) — if false at resolve, the trigger fizzles.

import type { PermanentFilter } from "../../filters";
import { matchesPermanentFilter } from "../../filters";
import type {
    CardType,
    EffectOp,
    GameEvent,
    PermanentExertedEvent,
    PermanentView,
    SpellContext,
    TargetRequirement,
    TriggerStateView,
    TriggeredAbility,
} from "../../types";
import {
    matchesPermanentScope,
    type PermanentScope,
    withTriggerGate,
} from "./shared";

export interface ExertedTriggerArgs {
    /** Stable id on the source CardDefinition's triggeredAbilities[]. */
    id: string;
    /** Oracle text shown on the stack and in context menus. */
    oracleText: string;
    /** Relation between the exerted permanent and the source (CR 109.2). */
    scope: PermanentScope;
    /** Optional declarative filter over the exerted permanent (types,
     *  subtypes, ...). Combined with `scope` via AND. Exert is NOT
     *  creature-only (CR 701.43a: "a permanent"), so "exert a creature" is
     *  this filter, never the event's own. */
    filter?: PermanentFilter;
    /** CR 603.3d — the trigger's targets, chosen as it is put on the stack. */
    targetRequirement?: TargetRequirement;
    /** CR 603.4 check-time predicate. Runs after scope + filter pass. */
    condition?: (
        event: PermanentExertedEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** CR 603.4 intervening-if. Engine re-evaluates at resolve time; false
     *  resolves to a fizzle (no `resolve` invocation, TRIGGER_FIZZLED event). */
    interveningIf?: (
        event: PermanentExertedEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** Effect Script (ADR 0045) — the DSL-first default. Rides straight to the
     *  interpreter with the source's controller and `$source` bound.
     *  Mutually exclusive with `resolve`. */
    effects?: EffectOp[];
    /** Resolution effect. Receives a pre-narrowed event + a derived payload
     *  exposing the exerted permanent's last-known fields. Card authors never
     *  narrow `event.type` inside the body. Mutually exclusive with `effects`. */
    resolve?: (
        ctx: SpellContext,
        event: PermanentExertedEvent,
        exerted: {
            id: string;
            controllerId: string;
            types: ReadonlyArray<CardType>;
            subtypes: ReadonlyArray<string>;
            asAttacks: boolean;
        }
    ) => void;
}

export function exertedTrigger(args: ExertedTriggerArgs): TriggeredAbility {
    if (args.effects === undefined && args.resolve === undefined) {
        throw new Error(
            `exertedTrigger("${args.id}"): declare either effects[] or resolve — neither was given`
        );
    }
    const exertedMatches = (
        event: PermanentExertedEvent,
        self: PermanentView,
        state?: TriggerStateView
    ): boolean => {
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

    const resolveCb = args.resolve;
    const ability: TriggeredAbility = {
        id: args.id,
        oracleText: args.oracleText,
        event: "PERMANENT_EXERTED",
        matches: (event: GameEvent, self, state) => {
            if (event.type !== "PERMANENT_EXERTED") return false;
            return exertedMatches(event, self, state);
        },
        ...(args.targetRequirement
            ? { targetRequirement: args.targetRequirement }
            : {}),
        ...(args.effects
            ? { effects: args.effects }
            : {
                  resolve: (ctx: SpellContext, event: GameEvent) => {
                      if (event.type !== "PERMANENT_EXERTED") return;
                      resolveCb!(ctx, event, {
                          id: event.permanentId,
                          controllerId: event.controllerId,
                          types: event.permanentTypes,
                          subtypes: event.permanentSubtypes,
                          asAttacks: event.asAttacks,
                      });
                  },
              }),
    };

    if (args.interveningIf) {
        const cb = args.interveningIf;
        ability.interveningIf = (event, self, state) => {
            if (event.type !== "PERMANENT_EXERTED") return false;
            return cb(event, self, state);
        };
    }

    return withTriggerGate(ability, args);
}
