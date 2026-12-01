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
import type {
    CardDefinition,
    DrawReplacementEffect,
    DrawReplacementOutcome,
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
     * word "prevent" is absent).
     */
    | {
          readonly kind: "damage-bonus";
          readonly id: string;
          readonly oracleText: string;
          readonly amount: number;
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
      };

/** Which graveyard-bound events a `graveyard-exile` replacement redirects.
 *  Closed. */
export type GraveyardExileScope =
    /** CR 700.4 — "If a creature an opponent controls would die": a creature
     *  put into a graveyard from the battlefield, controlled by a player
     *  other than the effect's controller as it would leave (CR 102.2). */
    | { readonly kind: "creature-dies"; readonly controller: "opponent" }
    /** CR 400.3 — "If a card or token would be put into your graveyard from
     *  anywhere": any object whose OWNER is the effect's controller, since an
     *  object only ever goes to its owner's graveyard, from any zone. */
    | { readonly kind: "into-graveyard"; readonly owner: "you" };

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

/** CR 614.1a / 109.5 — the rebuilt damage replacement: a source the effect's
 *  controller controls, dealing damage to a player other than that
 *  controller or to a permanent such a player controls. */
export function compiledDamageBonusReplacement(
    descriptor: Extract<CompiledReplacementEffect, { kind: "damage-bonus" }>
): ReplacementEffect {
    const { amount, condition } = descriptor;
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
            if (!replacementConditionHolds(condition, self, state))
                return false;
            if (event.target.type === "player")
                return event.target.id !== self.controllerId;
            if (event.target.type !== "permanent") return false;
            const targetId = event.target.id;
            const playerList = state.players;
            for (let i = 0; i < playerList.length; i++) {
                const player = playerList[i];
                const permanent = player.battlefield.find(
                    (c) => c.id === targetId
                );
                if (permanent !== undefined)
                    return permanent.controllerId !== self.controllerId;
            }
            return false;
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
                    return event.ownerId === self.controllerId;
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

/**
 * ADR 0054 seam — rebuild `compiledReplacements` into `replacementEffects[]`
 * and `drawReplacement`, and REMOVE the field. A card holds one
 * `drawReplacement`, so a second draw descriptor, or one beside a declared
 * draw replacement, throws: the lowering refuses that card first.
 */
export function expandCompiledReplacements(
    base: CardDefinition
): CardDefinition {
    const descriptors = base.compiledReplacements;
    if (descriptors === undefined) return base;
    const replacementEffects = (base.replacementEffects ?? []).slice();
    let drawReplacement = base.drawReplacement;
    for (let i = 0; i < descriptors.length; i++) {
        const descriptor = descriptors[i];
        switch (descriptor.kind) {
            case "draw-count":
                if (drawReplacement !== undefined)
                    throw new Error(
                        `${base.name}: a second draw replacement (${descriptor.id})`
                    );
                drawReplacement = compiledDrawReplacement(descriptor);
                break;
            case "damage-bonus":
                if (!replacementEffects.some((r) => r.id === descriptor.id))
                    replacementEffects.push(
                        compiledDamageBonusReplacement(descriptor)
                    );
                break;
            case "token-count":
                if (!replacementEffects.some((r) => r.id === descriptor.id))
                    replacementEffects.push(
                        compiledTokenCountReplacement(descriptor)
                    );
                break;
            case "counter-count":
                if (!replacementEffects.some((r) => r.id === descriptor.id))
                    replacementEffects.push(
                        compiledCounterCountReplacement(descriptor)
                    );
                break;
            case "graveyard-exile":
                if (!replacementEffects.some((r) => r.id === descriptor.id))
                    replacementEffects.push(
                        compiledGraveyardExileReplacement(descriptor)
                    );
                break;
            default: {
                const never: never = descriptor;
                throw new Error(
                    `no rebuild for compiled replacement ${JSON.stringify(never)}`
                );
            }
        }
    }
    const expanded: CardDefinition = {
        ...base,
        ...(replacementEffects.length > 0 ? { replacementEffects } : {}),
        ...(drawReplacement !== undefined ? { drawReplacement } : {}),
    };
    delete expanded.compiledReplacements;
    return expanded;
}
