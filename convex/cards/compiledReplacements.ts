/**
 * JSON-pure replacement-effect descriptors — the seam the Oracle compiler
 * emits a CR 614 replacement effect through, the way `compiledStatics.ts` is
 * the seam for a CR 611 continuous effect.
 *
 * An engine replacement is a closure (`ReplacementEffect.appliesTo` /
 * `replace`, `DrawReplacementEffect.applies`), and a compiled definition is
 * JSON only (gate 5, `oracle/gates.ts`). So the compiler writes a DESCRIPTOR
 * on `CardDefinition.compiledReplacements` and `expandCompiledReplacements`
 * rebuilds it at the `expandDefinition` seam into the field the engine reads,
 * then removes the descriptor — no engine read ever sees it.
 *
 * Each descriptor carries an optional condition slot: "Max speed — <ability>"
 * (CR 702.178a) means the object has the ability only as long as its
 * controller's speed is 4, so the gate is read every time the event would be
 * replaced, never once at the start.
 */

import { hasMaxSpeed } from "../gre/speed";
import type { CompiledStaticCondition } from "./compiledStatics";
import { matchesPermanentFilter } from "./filters";
import type {
    CardDefinition,
    DamageReplacementEvent,
    DrawReplacementEffect,
    DrawReplacementOutcome,
    PermanentFilter,
    PermanentView,
    ReplacementEffect,
    ReplacementStateView,
} from "./types";

/** The conditions a replacement's state view can answer. The view carries
 *  each player's speed and nothing a `controls` filter would need, so only
 *  the max speed gate is admitted (CR 702.179e). */
export type CompiledReplacementCondition = Extract<
    CompiledStaticCondition,
    { readonly kind: "you-have-max-speed" }
>;

/** The replacement effects the compiler can emit (CR 614). Closed. */
export type CompiledReplacementEffect =
    /**
     * CR 614.1a / 121.2 — "If you would draw a card, draw N cards instead":
     * each of the controller's single-card draws becomes N draws. Rebuilds
     * into the `drawReplacement` field with a `multiply-count` outcome.
     */
    | {
          readonly kind: "draw-count";
          readonly id: string;
          readonly oracleText: string;
          readonly count: number;
          readonly condition?: CompiledReplacementCondition;
      }
    /**
     * CR 614.1a — "If a source you control would deal damage to an opponent
     * or a permanent an opponent controls, it deals that much damage plus N
     * instead." Rebuilds into an `eventKind: "damage"` replacement whose
     * amount rewrite is neither prevention nor redirection (CR 615.1a — the
     * word "prevent" is absent). `source` narrows the source, `recipient`
     * widens who is dealt the damage; absent, any source you control and an
     * opponent or their permanents.
     */
    | {
          readonly kind: "damage-bonus";
          readonly id: string;
          readonly oracleText: string;
          readonly amount: number;
          readonly source?: DamageBonusSource;
          /** "to a permanent or player" — either side's. */
          readonly recipient?: "any";
          readonly condition?: CompiledReplacementCondition;
      }
    /**
     * CR 701.10g — "If <a source> would deal damage to <a recipient>, it deals
     * double that damage instead": the source deals `factor` times that much.
     * Rebuilds like `damage-bonus`; two of them compound (CR 614.5: one
     * opportunity each, 3 → 6 → 12).
     */
    | {
          readonly kind: "damage-multiply";
          readonly id: string;
          readonly oracleText: string;
          readonly factor: number;
          readonly source: DamageMultiplySource;
          /** "to a permanent or player" / "to an opponent" / "to an opponent
           *  or a permanent an opponent controls". */
          readonly recipient: DamageRecipientScope;
          readonly condition?: CompiledReplacementCondition;
      }
    /**
     * CR 615.1a — "Prevent all [combat | noncombat] damage that would be dealt
     * [to <parties>] [and dealt by <parties>]." Rebuilds into an
     * `eventKind: "damage"` prevention that consumes the event. `damage`
     * absent is every damage. The event matches when its recipient is one of
     * `to` OR its source is one of `by`, which is what "dealt to and dealt by"
     * says; at least one of the two is present.
     */
    | {
          readonly kind: "damage-prevention";
          readonly id: string;
          readonly oracleText: string;
          readonly damage?: "combat" | "noncombat";
          readonly to?: readonly DamageParty[];
          readonly by?: readonly DamageParty[];
          readonly condition?: CompiledReplacementCondition;
      }
    /**
     * CR 614.1a / 111.1 — "If one or more tokens would be created [under your
     * control], twice that many of those tokens are created instead." Rebuilds
     * into an `eventKind: "token-created"` replacement whose count rewrite is
     * the draw seam's own `multiply-count` outcome, so two of them compound
     * (CR 614.5: one opportunity each, 1 → 2 → 4). `controller` scopes on the
     * tokens' prospective controller (CR 111.2), never the creating effect's:
     * `"you"` is "under your control", `"any"` the unscoped form.
     */
    | {
          readonly kind: "token-count";
          readonly id: string;
          readonly oracleText: string;
          readonly controller: "you" | "any";
          readonly outcome: Extract<
              DrawReplacementOutcome,
              { readonly kind: "multiply-count" }
          >;
          readonly condition?: CompiledReplacementCondition;
      }
    /**
     * CR 614.1a / 122.6 — "If one or more +1/+1 counters would be put on a
     * creature you control, that many plus one +1/+1 counters are put on it
     * instead." Rebuilds into an `eventKind: "counter-placed"` replacement
     * whose count rewrite is the draw seam's own `modify-count` outcome
     * (`count + delta`). The event fires for counters put on a permanent AND
     * for counters it enters with (CR 122.6), so both are rewritten.
     * `counterType` scopes on the counter (CR 122.1), `controller` on the
     * object's controller (CR 110.2), and the object must be a creature.
     */
    | {
          readonly kind: "counter-count";
          readonly id: string;
          readonly oracleText: string;
          readonly counterType: "+1/+1";
          readonly controller: "you";
          /** CR 614.1a — "If a <keyword> triggered ability would put…": only
           *  counters put on by a resolving triggered ability with this id
           *  (a keyword trigger's injected id, e.g. `"modular"`). Absent =
           *  every source, the "enters with" declaration included. */
          readonly byTriggeredAbility?: string;
          readonly outcome: Extract<
              DrawReplacementOutcome,
              { readonly kind: "modify-count" }
          >;
          readonly condition?: CompiledReplacementCondition;
      }
    /**
     * CR 614.1a / 122.6a — "If you would put one or more counters on a
     * permanent or player, put twice that many of each of those kinds of
     * counters on that permanent or player instead." Scoped on the player who
     * PUTS the counters, never on the recipient: any counter type, on any
     * permanent or player. Each kind is its own `counter-placed` event, so
     * "of each of those kinds" needs no field.
     */
    | {
          readonly kind: "counter-count-you-put";
          readonly id: string;
          readonly oracleText: string;
          readonly outcome: Extract<
              DrawReplacementOutcome,
              { readonly kind: "multiply-count" }
          >;
          readonly condition?: CompiledReplacementCondition;
      }
    /**
     * CR 614.1a — "If <object> would be put into a graveyard, exile it
     * instead." Rebuilds into an `eventKind: "graveyard-bound"` replacement
     * that rewrites the destination to exile, scoped by `scope`.
     */
    | {
          readonly kind: "graveyard-exile";
          readonly id: string;
          readonly oracleText: string;
          readonly scope: GraveyardExileScope;
          readonly condition?: CompiledReplacementCondition;
      }
    /**
     * CR 104.3b — "You don't lose the game for having 0 or less life": the
     * loss `reason` names never happens to the controller. Rebuilds into an
     * `eventKind: "lose-game"` replacement that consumes that loss alone:
     * poison, an empty library and an effect that makes a player lose are
     * other ways of losing (CR 104.3c-e), untouched.
     */
    | {
          readonly kind: "loss-exemption";
          readonly id: string;
          readonly oracleText: string;
          readonly reason: "life-zero";
          readonly condition?: CompiledReplacementCondition;
      };

/** Which sources a `damage-bonus` applies to, past "you control". */
export interface DamageBonusSource {
    /** "a Lizard, Mouse, Otter, or Raccoon you control" — a permanent with
     *  any of these subtypes (CR 109.2, 205.3). */
    readonly subtypes: readonly string[];
}

/** Which sources a `damage-multiply` applies to. */
export interface DamageMultiplySource {
    /** `"you"` is "you control"; `"any"` the unscoped "a source". */
    readonly controller: "you" | "any";
    /** "a creature you control" (CR 109.2). */
    readonly type?: "Creature";
    /** "a Giant source you control" — a source with the subtype in any zone,
     *  a spell included (CR 109.2c). */
    readonly subtype?: string;
}

/** Who a `damage-prevention` shields, or whose damage it prevents. Closed. */
export type DamageParty =
    /** CR 109.5 — the controller of the permanent carrying the effect. */
    | { readonly kind: "you" }
    /** CR 201.5 — the permanent itself. */
    | { readonly kind: "self" }
    /** CR 303.4b / 301.5a — the enchanted or equipped creature. */
    | { readonly kind: "host" }
    /** CR 611.3a — whatever permanents match as the damage would be dealt. */
    | { readonly kind: "permanents"; readonly filter: PermanentFilter };

/** The `PermanentFilter` fields a {@link DamageParty} may carry: the ones
 *  `ReplacementStateView` answers. The grammar refuses any other. */
export const DAMAGE_PARTY_FILTER_FIELDS: ReadonlySet<string> = new Set([
    "types",
    "requireTypes",
    "excludeTypes",
    "subtypes",
    "excludeSubtypes",
    "colors",
    "controllerRelation",
    "isAttacking",
    "excludeSource",
    "isToken",
]);

/** Whom the damage would be dealt to, read against the effect's controller. */
export type DamageRecipientScope =
    /** A permanent or player, either side's. */
    | "any"
    /** An opponent, never a permanent. */
    | "opponent"
    /** An opponent or a permanent an opponent controls. */
    | "opponent-side";

/** Which graveyard-bound events a `graveyard-exile` replacement redirects.
 *  Closed. */
export type GraveyardExileScope =
    /** CR 700.4 — "If a creature an opponent controls would die": a creature
     *  put into a graveyard from the battlefield, controlled by a player
     *  other than the effect's controller as it would leave (CR 102.2). */
    | { readonly kind: "creature-dies"; readonly controller: "opponent" }
    /** CR 400.3 — "If a card or token would be put into your graveyard from
     *  anywhere" / "… into an opponent's graveyard …": scoped on the object's
     *  OWNER against the effect's controller, since an object only ever goes
     *  to its owner's graveyard, from any zone. */
    | {
          readonly kind: "into-graveyard";
          readonly owner: "you" | "opponent";
          /** CR 108.2b — "If a card would be put …": a token is not a card,
           *  so it still goes to the graveyard. Absent for the "card or
           *  token" wording. */
          readonly cardsOnly?: true;
      };

/** CR 702.178a / 702.179e — the gate, read against the source's CURRENT
 *  controller (CR 109.5). Fails closed on a controller the view lacks. */
function replacementConditionHolds(
    condition: CompiledReplacementCondition | undefined,
    source: PermanentView,
    state: ReplacementStateView
): boolean {
    if (condition === undefined) return true;
    const controller = state.players.find((p) => p.id === source.controllerId);
    return controller !== undefined && hasMaxSpeed(controller);
}

/** CR 614.1a / 121.2 — the rebuilt draw replacement: the controller's own
 *  draws ("you would draw"), each one card at a time. */
export function compiledDrawReplacement(
    descriptor: Extract<CompiledReplacementEffect, { kind: "draw-count" }>
): DrawReplacementEffect {
    const { condition } = descriptor;
    return {
        id: descriptor.id,
        oracleText: descriptor.oracleText,
        applies: (event, source, state) =>
            event.drawingPlayer === source.controllerId &&
            replacementConditionHolds(condition, source, state),
        outcome: { kind: "multiply-count", factor: descriptor.count },
    };
}

/** Whether the damage's source is one the descriptor names. CR 109.2 — a
 *  subtype named without "card", "spell" or "source" means a permanent, so an
 *  instant or sorcery that has the subtype (CR 308 kindred) is not one. */
function isNamedDamageSource(
    event: DamageReplacementEvent,
    source: DamageBonusSource | undefined
): boolean {
    if (source === undefined) return true;
    if (
        event.sourceTypes.includes("Instant") ||
        event.sourceTypes.includes("Sorcery")
    )
        return false;
    return (event.sourceSubtypes ?? []).some((s) =>
        source.subtypes.includes(s)
    );
}

/** Whether the damage would be dealt to a recipient `scope` names, read
 *  against the effect's controller as the event happens (CR 109.5). */
function isDamageRecipientInScope(
    event: DamageReplacementEvent,
    scope: DamageRecipientScope,
    self: PermanentView,
    state: ReplacementStateView
): boolean {
    const { target } = event;
    if (target.type === "player")
        return scope === "any" || target.id !== self.controllerId;
    if (target.type !== "permanent" || scope === "opponent") return false;
    if (scope === "any") return true;
    const permanent = state.players
        .flatMap((player) => player.battlefield)
        .find((c) => c.id === target.id);
    return (
        permanent !== undefined && permanent.controllerId !== self.controllerId
    );
}

/** CR 614.1a / 109.5 — the rebuilt damage replacement: a source the effect's
 *  controller controls, dealing damage to a player other than that
 *  controller or to a permanent such a player controls — or, with
 *  `recipient: "any"`, to any permanent or player. */
export function compiledDamageBonusReplacement(
    descriptor: Extract<CompiledReplacementEffect, { kind: "damage-bonus" }>
): ReplacementEffect {
    const { amount, condition, source, recipient } = descriptor;
    return {
        id: descriptor.id,
        oracleText: descriptor.oracleText,
        eventKind: "damage",
        damageEffectKind: "other",
        appliesTo: (event, self, state) => {
            if (event.kind !== "damage") return false;
            // CR 120.8 — damage of 0 is not dealt, so there is nothing to add to.
            if (event.amount <= 0) return false;
            if (event.sourceControllerId !== self.controllerId) return false;
            if (!isNamedDamageSource(event, source)) return false;
            if (!replacementConditionHolds(condition, self, state))
                return false;
            return isDamageRecipientInScope(
                event,
                recipient ?? "opponent-side",
                self,
                state
            );
        },
        replace: (event) => {
            if (event.kind !== "damage") return { kind: "consumed" };
            return {
                kind: "modified",
                event: { ...event, amount: event.amount + amount },
            };
        },
    };
}

/** CR 701.10g — the rebuilt damage doubling: the named source deals `factor`
 *  times the damage it would have dealt (a replacement effect, CR 614.1a). */
export function compiledDamageMultiplyReplacement(
    descriptor: Extract<CompiledReplacementEffect, { kind: "damage-multiply" }>
): ReplacementEffect {
    const { factor, condition, source, recipient } = descriptor;
    return {
        id: descriptor.id,
        oracleText: descriptor.oracleText,
        eventKind: "damage",
        damageEffectKind: "other",
        appliesTo: (event, self, state) =>
            event.kind === "damage" &&
            // CR 120.8 — damage of 0 is not dealt, so there is none to double.
            event.amount > 0 &&
            (source.controller === "any" ||
                event.sourceControllerId === self.controllerId) &&
            (source.type === undefined ||
                event.sourceTypes.includes(source.type)) &&
            (source.subtype === undefined ||
                (event.sourceSubtypes ?? []).includes(source.subtype)) &&
            replacementConditionHolds(condition, self, state) &&
            isDamageRecipientInScope(event, recipient, self, state),
        replace: (event) =>
            event.kind !== "damage"
                ? { kind: "consumed" }
                : {
                      kind: "modified",
                      event: { ...event, amount: event.amount * factor },
                  },
    };
}

/** Whether the permanent `id` is `party`, as the damage would be dealt
 *  (CR 611.3a). A permanent the battlefield no longer holds matches no set. */
function isPermanentParty(
    party: DamageParty,
    id: string,
    self: PermanentView,
    state: ReplacementStateView
): boolean {
    switch (party.kind) {
        case "you":
            return false;
        case "self":
            return id === self.id;
        case "host":
            return id === self.attachedTo;
        case "permanents": {
            const playerList = state.players;
            for (let i = 0; i < playerList.length; i++) {
                const card = playerList[i].battlefield.find((c) => c.id === id);
                if (card === undefined) continue;
                return matchesPermanentFilter(
                    {
                        ...card,
                        // CR 508.1k — an attacking creature, off the live combat.
                        isAttacking:
                            state.combat?.attackerIds.includes(id) === true,
                    },
                    party.filter,
                    {
                        selfInstanceId: self.id,
                        selfControllerId: self.controllerId,
                    }
                );
            }
            return false;
        }
        default: {
            const never: never = party;
            throw new Error(`no damage party ${JSON.stringify(never)}`);
        }
    }
}

/** CR 615.1a — the rebuilt static prevention: damage of the named kind, to
 *  one of the shielded parties or from one of the muzzled ones, is not
 *  dealt. */
export function compiledDamagePrevention(
    descriptor: Extract<
        CompiledReplacementEffect,
        { kind: "damage-prevention" }
    >
): ReplacementEffect {
    const { damage, to = [], by = [], condition } = descriptor;
    return {
        id: descriptor.id,
        oracleText: descriptor.oracleText,
        eventKind: "damage",
        damageEffectKind: "prevention",
        appliesTo: (event, self, state) => {
            if (event.kind !== "damage") return false;
            // CR 120.2a / 120.2b — dealt as a result of combat, or not.
            if (
                damage !== undefined &&
                event.isCombat !== (damage === "combat")
            )
                return false;
            if (!replacementConditionHolds(condition, self, state))
                return false;
            const { target } = event;
            const recipient =
                target.type === "player"
                    ? target.id === self.controllerId &&
                      to.some((party) => party.kind === "you")
                    : target.type === "permanent" &&
                      to.some((party) =>
                          isPermanentParty(party, target.id, self, state)
                      );
            if (recipient) return true;
            const source = event.sourcePermanentId ?? event.sourceInstanceId;
            return by.some((party) =>
                isPermanentParty(party, source, self, state)
            );
        },
        replace: () => ({ kind: "consumed" }),
    };
}

/** CR 614.1a / 111.2 — the rebuilt token-count replacement: a creation of
 *  one or more tokens under the scoped controller, its count multiplied. */
export function compiledTokenCountReplacement(
    descriptor: Extract<CompiledReplacementEffect, { kind: "token-count" }>
): ReplacementEffect {
    const { controller, condition } = descriptor;
    const { factor } = descriptor.outcome;
    return {
        id: descriptor.id,
        oracleText: descriptor.oracleText,
        eventKind: "token-created",
        appliesTo: (event, self, state) =>
            event.kind === "token-created" &&
            (controller === "any" ||
                event.controllerId === self.controllerId) &&
            replacementConditionHolds(condition, self, state),
        replace: (event) => {
            // The event never cancels (`TokenCreatedReplacementEvent`): a
            // foreign kind is passed through untouched rather than consumed.
            if (event.kind !== "token-created")
                return { kind: "modified", event };
            return {
                kind: "modified",
                event: { ...event, count: event.count * factor },
            };
        },
    };
}

/** CR 614.1a / 122.6 — the rebuilt counter-count replacement: counters of
 *  the scoped type put on (or entering with) a creature the effect's
 *  controller controls, their count rewritten. */
export function compiledCounterCountReplacement(
    descriptor: Extract<CompiledReplacementEffect, { kind: "counter-count" }>
): ReplacementEffect {
    const { counterType, condition, byTriggeredAbility } = descriptor;
    const { delta } = descriptor.outcome;
    return {
        id: descriptor.id,
        oracleText: descriptor.oracleText,
        eventKind: "counter-placed",
        appliesTo: (event, self, state) =>
            event.kind === "counter-placed" &&
            event.counterType === counterType &&
            event.controllerId === self.controllerId &&
            event.types.includes("Creature") &&
            (byTriggeredAbility === undefined ||
                event.byTriggeredAbilityId === byTriggeredAbility) &&
            replacementConditionHolds(condition, self, state),
        replace: (event) => {
            // The event never cancels (`CounterPlacedReplacementEvent`): a
            // foreign kind is passed through untouched rather than consumed.
            if (event.kind !== "counter-placed")
                return { kind: "modified", event };
            return {
                kind: "modified",
                event: { ...event, count: event.count + delta },
            };
        },
    };
}

/** CR 614.1a / 122.6a — the rebuilt "if you would put" replacement: counters
 *  of any kind the effect's controller puts on any permanent or player, their
 *  count multiplied. An event with no recorded placer is nobody's. */
export function compiledCounterCountYouPutReplacement(
    descriptor: Extract<
        CompiledReplacementEffect,
        { kind: "counter-count-you-put" }
    >
): ReplacementEffect {
    const { condition } = descriptor;
    const { factor } = descriptor.outcome;
    return {
        id: descriptor.id,
        oracleText: descriptor.oracleText,
        eventKind: "counter-placed",
        appliesTo: (event, self, state) =>
            event.kind === "counter-placed" &&
            event.placedBy === self.controllerId &&
            replacementConditionHolds(condition, self, state),
        replace: (event) => {
            // The event never cancels (`CounterPlacedReplacementEvent`): a
            // foreign kind is passed through untouched rather than consumed.
            if (event.kind !== "counter-placed")
                return { kind: "modified", event };
            return {
                kind: "modified",
                event: { ...event, count: event.count * factor },
            };
        },
    };
}

/** CR 700.4 / 102.2 — the dying object as it still sits on the battlefield
 *  (the death path consults the replacement before it moves the card), read
 *  with its live types and controller. */
function diesAsOpponentCreature(
    cardInstanceId: string,
    self: PermanentView,
    state: ReplacementStateView
): boolean {
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const permanent = playerList[i].battlefield.find(
            (c) => c.id === cardInstanceId
        );
        if (permanent !== undefined)
            return (
                permanent.types.includes("Creature") &&
                permanent.controllerId !== self.controllerId
            );
    }
    return false;
}

/** CR 614.1a — the rebuilt graveyard exile replacement: a matching
 *  graveyard-bound event lands in exile instead. */
export function compiledGraveyardExileReplacement(
    descriptor: Extract<CompiledReplacementEffect, { kind: "graveyard-exile" }>
): ReplacementEffect {
    const { scope, condition } = descriptor;
    return {
        id: descriptor.id,
        oracleText: descriptor.oracleText,
        eventKind: "graveyard-bound",
        appliesTo: (event, self, state) => {
            if (event.kind !== "graveyard-bound") return false;
            // CR 614.6 — an event another replacement already sent elsewhere
            // is no longer one that would put the object into a graveyard.
            if (event.destination !== "graveyard") return false;
            if (!replacementConditionHolds(condition, self, state))
                return false;
            switch (scope.kind) {
                case "creature-dies":
                    return (
                        event.fromZone === "battlefield" &&
                        diesAsOpponentCreature(
                            event.cardInstanceId,
                            self,
                            state
                        )
                    );
                case "into-graveyard":
                    if (scope.cardsOnly === true && event.isToken === true)
                        return false;
                    return (
                        (event.ownerId === self.controllerId) ===
                        (scope.owner === "you")
                    );
                default: {
                    const never: never = scope;
                    throw new Error(
                        `no graveyard exile scope ${JSON.stringify(never)}`
                    );
                }
            }
        },
        replace: (event) => {
            // The event never cancels (`GraveyardBoundReplacementEvent`): a
            // foreign kind is passed through untouched rather than consumed.
            if (event.kind !== "graveyard-bound")
                return { kind: "modified", event };
            return {
                kind: "modified",
                event: { ...event, destination: "exile" },
            };
        },
    };
}

/** CR 104.3b — the rebuilt loss exemption: the one loss it names never
 *  happens to its controller, any other goes through. */
export function compiledLossExemption(
    descriptor: Extract<CompiledReplacementEffect, { kind: "loss-exemption" }>
): ReplacementEffect {
    const { reason, condition } = descriptor;
    return {
        id: descriptor.id,
        oracleText: descriptor.oracleText,
        eventKind: "lose-game",
        appliesTo: (event, self, state) =>
            event.kind === "lose-game" &&
            event.reason === reason &&
            event.playerId === self.controllerId &&
            replacementConditionHolds(condition, self, state),
        replace: () => ({ kind: "consumed" }),
    };
}

/** The rebuilt `replacementEffects` entry of any descriptor but a draw one,
 *  whose rebuild is the card's `drawReplacement` field. */
function compiledReplacementEffect(
    descriptor: Exclude<CompiledReplacementEffect, { kind: "draw-count" }>
): ReplacementEffect {
    switch (descriptor.kind) {
        case "damage-bonus":
            return compiledDamageBonusReplacement(descriptor);
        case "damage-multiply":
            return compiledDamageMultiplyReplacement(descriptor);
        case "damage-prevention":
            return compiledDamagePrevention(descriptor);
        case "token-count":
            return compiledTokenCountReplacement(descriptor);
        case "counter-count":
            return compiledCounterCountReplacement(descriptor);
        case "counter-count-you-put":
            return compiledCounterCountYouPutReplacement(descriptor);
        case "graveyard-exile":
            return compiledGraveyardExileReplacement(descriptor);
        case "loss-exemption":
            return compiledLossExemption(descriptor);
        default: {
            const never: never = descriptor;
            throw new Error(
                `no rebuild for compiled replacement ${JSON.stringify(never)}`
            );
        }
    }
}

/** CR 717.2a — a Class section's replacements, rebuilt in place on their bar so
 *  `expandClassLevelBars`, which runs after this seam, gates them. A draw
 *  replacement has no section slot: the lowering refuses that card first. */
function expandBarReplacements(base: CardDefinition): CardDefinition {
    const bars = base.classLevelBars;
    if (bars?.some((b) => b.compiledReplacements) !== true) return base;
    return {
        ...base,
        classLevelBars: bars.map((bar) => {
            const { compiledReplacements: descriptors, ...rest } = bar;
            if (descriptors === undefined) return bar;
            return {
                ...rest,
                replacementEffects: (bar.replacementEffects ?? []).concat(
                    descriptors.map((descriptor) => {
                        if (descriptor.kind === "draw-count")
                            throw new Error(
                                `${base.name}: a draw replacement in a class level section (${descriptor.id})`
                            );
                        return compiledReplacementEffect(descriptor);
                    })
                ),
            };
        }),
    };
}

/** CR 702.169b — a Case's "Solved" replacements, rebuilt in place so
 *  `expandCaseSections` gates them. A draw replacement has no section slot
 *  here either. */
function expandCaseReplacements(base: CardDefinition): CardDefinition {
    const sections = base.caseSections;
    if (sections?.solved.compiledReplacements === undefined) return base;
    const { compiledReplacements: descriptors, ...rest } = sections.solved;
    return {
        ...base,
        caseSections: {
            ...sections,
            solved: {
                ...rest,
                replacementEffects: (rest.replacementEffects ?? []).concat(
                    descriptors.map((descriptor) => {
                        if (descriptor.kind === "draw-count")
                            throw new Error(
                                `${base.name}: a draw replacement in a "Solved" section (${descriptor.id})`
                            );
                        return compiledReplacementEffect(descriptor);
                    })
                ),
            },
        },
    };
}

/**
 * ADR 0054 seam — rebuild `compiledReplacements` into `replacementEffects[]`
 * and `drawReplacement`, and REMOVE the field. A card holds one
 * `drawReplacement`, so a second draw descriptor, or one beside a declared
 * draw replacement, throws: the lowering refuses that card first.
 */
export function expandCompiledReplacements(
    printed: CardDefinition
): CardDefinition {
    const base = expandCaseReplacements(expandBarReplacements(printed));
    const descriptors = base.compiledReplacements;
    if (descriptors === undefined) return base;
    const replacementEffects = (base.replacementEffects ?? []).slice();
    let drawReplacement = base.drawReplacement;
    for (let i = 0; i < descriptors.length; i++) {
        const descriptor = descriptors[i];
        if (descriptor.kind === "draw-count") {
            if (drawReplacement !== undefined)
                throw new Error(
                    `${base.name}: a second draw replacement (${descriptor.id})`
                );
            drawReplacement = compiledDrawReplacement(descriptor);
            continue;
        }
        if (!replacementEffects.some((r) => r.id === descriptor.id))
            replacementEffects.push(compiledReplacementEffect(descriptor));
    }
    const expanded: CardDefinition = {
        ...base,
        ...(replacementEffects.length > 0 ? { replacementEffects } : {}),
        ...(drawReplacement !== undefined ? { drawReplacement } : {}),
    };
    delete expanded.compiledReplacements;
    return expanded;
}
