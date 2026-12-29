// damageDealtTrigger — declarative factory for "whenever ~ deals damage"
// triggered abilities (CR 120.3 / 603.4). Card authors describe the source
// scope, optional source characteristics filter, and an optional target
// discriminator; the factory builds the underlying `TriggeredAbility` with
// `event.type` narrowing, scope resolution, and last-known-information
// payload delivery baked in.
//
// Pairs with `damageTakenTrigger.ts` — same engine event, mirrored gates.

import type {
    AbilityMode,
    DamageDealtEvent,
    EffectOp,
    GameEvent,
    PermanentView,
    SpellContext,
    TargetRequirement,
    TriggerStateView,
    TriggeredAbility,
} from "../../types";
import type {
    DamageSourceFilter,
    PermanentFilter,
    PlayerFilter,
} from "../../filters";
import {
    buildDamagePayload,
    isDamageDealtEvent,
    matchesSourceScope,
    passesSourceFilter,
    passesTargetPermanentFilter,
    passesTargetPlayerFilter,
    type DamageSourceScope,
    type DamageTriggerPayload,
    withTriggerGate,
} from "./shared";

/** Discriminator over the target of the damage event. CR 120.3 — damage is
 *  dealt to a creature, planeswalker, player, or battle. The factory honors
 *  the discriminator before applying the optional refinement (`filter` for
 *  permanents, `player` filter for players).
 *
 *  `"player-or-planeswalker"` is the modern Oracle combat-damage template
 *  ("deals combat damage to a player or planeswalker" — Psychic Frog, issue
 *  #1855). It is NOT expressible with the other two members, because the
 *  clause spans the player/permanent axis the event itself discriminates on:
 *  a planeswalker is a permanent (CR 110.1 — a permanent is a card or token
 *  on the battlefield), so damage to it is emitted as
 *  `target: { type: "permanent" }`, byte-identical in shape to damage to a
 *  creature (`phases.ts` `dealToAttackedPlaneswalker`; CR 120.3c — damage
 *  dealt to a planeswalker removes that many loyalty counters). Answering
 *  "was that a planeswalker?" therefore needs a battlefield lookup on the
 *  recipient's types, which is what `passesTargetPermanentFilter` does
 *  against the `TriggerStateView` every `matches` call already receives.
 *
 *  Deliberately carries no refinement: every printing of this template is
 *  unconstrained on both halves ("a player", "a planeswalker" — neither
 *  "an opponent" nor "you control"). A filter nobody passes is a fail-open
 *  invariant waiting to happen; add the field with its first real caller. */
export type DamageDealtTargetSpec =
    | { kind: "player"; player: PlayerFilter }
    | { kind: "permanent"; filter?: PermanentFilter }
    | { kind: "player-or-planeswalker" }
    | { kind: "any" };

export interface DamageDealtTriggerArgs {
    id: string;
    oracleText: string;
    /** Controller-relation of the damage source to the trigger source's
     *  controller (CR 109.4). `self` — the trigger source IS the damage
     *  source; `yours` — same controller as trigger source; `opponents` —
     *  different controller; `any` — no constraint. */
    source: DamageSourceScope;
    /** Optional further constraints on the damage source's characteristics
     *  (CR 202.2 colors / 205 types / 702 keywords). Snapshotted from
     *  the event's source description fields. */
    sourceFilter?: DamageSourceFilter;
    /** Optional target discriminator. Omitted = match any target kind. */
    target?: DamageDealtTargetSpec;
    /** Only match combat damage (CR 510) when `true`, only non-combat when
     *  `false`. Omitted = no constraint. */
    isCombat?: boolean;
    /** CR 603.2c — "whenever ONE OR MORE creatures you control deal combat
     *  damage to a player": every matching event of one batch (combat damage
     *  is dealt simultaneously, CR 510.2) collapses into ONE trigger. Same
     *  opt-in as `EnteredTriggerArgs.oncePerEventBatch`. */
    oncePerEventBatch?: boolean;
    /** Extra CR 603.4 check-time gate. Applied AFTER scope/filter checks. */
    condition?: (
        event: DamageDealtEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** CR 603.4 intervening-if — checked at trigger time AND re-checked at
     *  resolve time by the engine. False at either point fizzles the trigger. */
    interveningIf?: (
        event: DamageDealtEvent,
        self: PermanentView,
        state?: TriggerStateView
    ) => boolean;
    /** Effect Script (ADR 0045) — the DSL-first default. Rides straight to
     *  the interpreter with the source's controller and `$source` bound; the
     *  damage event's last-known-info payload is a separate argument, not
     *  reachable from the script, so a `resolve` callback is still the escape
     *  hatch for an effect that needs it. Mutually exclusive with `resolve`. */
    effects?: EffectOp[];
    /** Effect to run when the trigger resolves. Receives a pre-narrowed
     *  payload — no need to re-check `event.type`. Mutually exclusive with
     *  `effects`. */
    resolve?: (
        ctx: SpellContext,
        event: DamageDealtEvent,
        damage: DamageTriggerPayload
    ) => void;
    /** AI-only shadow Effect Script (issue #4142) — a `resolve()` body sketched
     *  for the bot's valuer, never executed. Passed straight onto the trigger,
     *  like `phaseTrigger`'s `aiEffects`. */
    aiEffects?: EffectOp[];
    /** CR 603.3d — targets announced as the trigger goes on the stack
     *  ("…is dealt damage, destroy target nonland permanent"). Forwarded
     *  verbatim, like `attacksTrigger`; the script reads slot `{ target: 0 }`. */
    targetRequirement?: TargetRequirement;
    /** CR 700.2b / 603.3c — announce-time mode list for a MODAL damage
     *  trigger ("Whenever this creature deals damage, choose one — • … •
     *  …"): the controller chooses the mode as the ability goes on the
     *  stack, and the mode carries the body. Mutually exclusive with
     *  `resolve` / `effects`; forwarded verbatim. */
    modes?: AbilityMode[];
}

export function damageDealtTrigger(
    args: DamageDealtTriggerArgs
): TriggeredAbility {
    const {
        id,
        oracleText,
        source,
        sourceFilter,
        target,
        isCombat,
        condition,
        interveningIf,
        effects,
        resolve,
        aiEffects,
        targetRequirement,
        modes,
    } = args;

    if (effects === undefined && resolve === undefined && modes === undefined) {
        throw new Error(
            `damageDealtTrigger("${id}"): declare either effects[] or resolve (or modes[] for a modal trigger) — none was given`
        );
    }

    function targetPasses(
        event: DamageDealtEvent,
        self: PermanentView,
        state: TriggerStateView | undefined
    ): boolean {
        // Omitted target = no constraint, same as an explicit `"any"`.
        if (target === undefined) return true;
        // Exhaustive over `DamageDealtTargetSpec` (CLAUDE.md § Exhaustive
        // target-type matching): the `never` default is what turns a future
        // member added to the union into a TYPE ERROR here instead of a
        // silently non-matching trigger — the exact failure this issue fixed.
        switch (target.kind) {
            case "any":
                return true;
            case "player":
                return passesTargetPlayerFilter(
                    event,
                    self,
                    state,
                    target.player
                );
            case "permanent":
                return passesTargetPermanentFilter(
                    event,
                    self,
                    state,
                    target.filter
                );
            case "player-or-planeswalker":
                // The player half needs no lookup — the event already says so.
                if (event.target.type === "player") return true;
                // The planeswalker half does: CR 120.3c damage to a planeswalker
                // arrives shaped exactly like damage to a creature, so the
                // recipient's types are read off the live battlefield through
                // the shared permanent-filter authority, or off the event's
                // snapshot of the recipient once it has left (CR 603.10). Fails
                // CLOSED — an event with neither yields empty `types`, so an
                // unknown permanent never satisfies "Planeswalker".
                return passesTargetPermanentFilter(event, self, state, {
                    types: "Planeswalker",
                });
            default: {
                const exhaustive: never = target;
                return exhaustive;
            }
        }
    }

    function matches(
        event: GameEvent,
        self: PermanentView,
        state?: TriggerStateView
    ): boolean {
        if (!isDamageDealtEvent(event)) return false;
        if (isCombat !== undefined && event.isCombat !== isCombat) return false;
        if (!matchesSourceScope(event, self, source)) return false;
        if (!passesSourceFilter(event, self, sourceFilter)) return false;
        if (!targetPasses(event, self, state)) return false;
        if (condition && !condition(event, self, state)) return false;
        if (interveningIf && !interveningIf(event, self, state)) return false;
        return true;
    }

    const ability: TriggeredAbility = {
        id,
        oracleText,
        event: "DAMAGE_DEALT",
        ...(targetRequirement ? { targetRequirement } : {}),
        ...(args.oncePerEventBatch === true ? { oncePerEventBatch: true } : {}),
        matches,
        ...(aiEffects ? { aiEffects } : {}),
        ...(effects
            ? { effects }
            : modes !== undefined && resolve === undefined
              ? {}
              : {
                    resolve: (ctx: SpellContext, event: GameEvent) => {
                        if (!isDamageDealtEvent(event)) return;
                        resolve!(ctx, event, buildDamagePayload(event));
                    },
                }),
    };
    if (modes !== undefined) ability.modes = modes;
    if (interveningIf) {
        ability.interveningIf = (
            event: GameEvent,
            self: PermanentView,
            state?: TriggerStateView
        ) => isDamageDealtEvent(event) && interveningIf(event, self, state);
    }
    return withTriggerGate(ability, args);
}
