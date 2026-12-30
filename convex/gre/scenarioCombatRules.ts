// The Lowering of the turn- and combat-scoped rules about who must or cannot
// attack or block (ADR 0189): what a resolved effect left behind, which
// nothing on the rebuilt board could re-derive. None is inert — each changes
// the legal declarations of attackers and blockers.
//
// On a battlefield permanent, `ScenarioCard.combatRules`:
//  - CR 508.1d — `mustAttackThisTurn`, `grantedAttackRequirements`;
//  - CR 508.1c / 702.3b — `cantAttackThisTurn`,
//    `canAttackDespiteDefenderThisTurn`;
//  - CR 509.1a — `canBlockAdditional`;
//  - CR 509.1b — `cantBlockThisTurn`, `cantBeBlockedThisTurn`,
//    `cantBeBlockedBySubtypesThisTurn`, `cantBeBlockedExceptByThisTurn`;
//  - CR 509.1c / 702.39a — `mustBlockAllThisTurn`,
//    `mustBlockAttackersThisTurn`, `mustBlockAttackersThisCombat`.
//
// On the game, `spec.combatRules`:
//  - CR 508.1d — `allCreaturesMustAttack`;
//  - CR 508.1c / 611.2c — `cantAttackThisTurn`, `cantAttackThisCombat`,
//    `playerAttackRequirements`;
//  - CR 509.1b / 611.2c — `allCreaturesCantBlockThisTurn`,
//    `combatBlockRestrictions`;
//  - CR 509.1 — `blocksPredeterminedThisCombat`, `blocksDeclaredByAttacker`.
//
// Each key is named after its engine field. Another object is a zone reference
// and a player a seat, because a rebuild reassigns both ids. Every reader of
// the card fields reads a permanent on the battlefield, and a card returning
// there is reset first (CR 400.7), so one left on a card in another zone says
// nothing and is not lowered.

import {
    SCENARIO_CARD_COMBAT_FLAGS,
    SCENARIO_COMBAT_FLAGS,
    type ScenarioCardCombatRules,
    type ScenarioCombatRules,
    type ScenarioContinuousEffectDuration,
    type ScenarioSpec,
    type ScenarioZoneObjectRef,
} from "../debugScenarioSpec";
import type { PermanentFilter } from "../cards/filters";
import {
    allocStaticTimestamp,
    type CardInstanceState,
    type Duration,
    type GameState,
    type GrantedAttackRequirement,
} from "./state";

type Seat = "me" | "opp";

/** How the Lowering names what a field points at, supplied by
 *  `scenarioBuilder.ts` so this module stays below it. */
export type CombatRuleNames = {
    /** The seat of a player, `undefined` for an id that seats nobody. */
    seatOf: (playerId: string) => Seat | undefined;
    /** Where an object sits: a zone reference, `"nowhere"` when no zone of
     *  the game holds it, `"unplaceable"` when one the spec cannot name does. */
    refOf: (id: string) => ScenarioZoneObjectRef | "nowhere" | "unplaceable";
    durationOf: (duration: Duration) => ScenarioContinuousEffectDuration;
};

/** The inverse of {@link CombatRuleNames}, on the rebuilt board. */
export type CombatRuleIds = {
    playerId: (seat: Seat) => string;
    instanceId: (ref: ScenarioZoneObjectRef, what: string) => string;
    durationOf: (spec: ScenarioContinuousEffectDuration) => Duration;
};

/** One placed permanent whose combat rules are seeded once the whole board is
 *  placed: an attacker it must block can be listed after it. */
export type PendingCombatRules = {
    card: CardInstanceState;
    rules: ScenarioCardCombatRules;
};

const MUST_BLOCK_KEYS = [
    "mustBlockAttackersThisTurn",
    "mustBlockAttackersThisCombat",
] as const;

/** Whether `filter` names an object by instance id, which the rebuild
 *  reassigns and no spec value could carry. */
export function filterNamesInstance(filter: PermanentFilter): boolean {
    return (
        filter.instanceIds !== undefined ||
        filter.excludeInstanceIds !== undefined ||
        filter.createdBy !== undefined ||
        (filter.any ?? []).some(filterNamesInstance)
    );
}

/** The combat rules on a battlefield permanent, or `undefined` when it carries
 *  none. `refuse` reports a field the spec cannot carry, by name. */
export function lowerCardCombatRules(
    card: CardInstanceState,
    names: CombatRuleNames,
    refuse: (field: string, why: string) => void
): ScenarioCardCombatRules | undefined {
    const out: ScenarioCardCombatRules = {};
    for (let i = 0; i < SCENARIO_CARD_COMBAT_FLAGS.length; i++) {
        const key = SCENARIO_CARD_COMBAT_FLAGS[i];
        if (card[key]) out[key] = true;
    }
    if (card.canBlockAdditional) {
        out.canBlockAdditional = card.canBlockAdditional;
    }
    if (card.cantBeBlockedBySubtypesThisTurn?.length) {
        out.cantBeBlockedBySubtypesThisTurn =
            card.cantBeBlockedBySubtypesThisTurn.slice();
    }
    const filters = card.cantBeBlockedExceptByThisTurn ?? [];
    if (filters.some(filterNamesInstance)) {
        refuse(
            "cantBeBlockedExceptByThisTurn",
            "filters by an instance id, which the rebuild reassigns (CR 509.1b)"
        );
    } else if (filters.length > 0) {
        out.cantBeBlockedExceptByThisTurn = structuredClone(filters);
    }
    for (let i = 0; i < MUST_BLOCK_KEYS.length; i++) {
        const key = MUST_BLOCK_KEYS[i];
        const refs = (card[key] ?? []).map(names.refOf);
        if (refs.includes("unplaceable")) {
            refuse(
                key,
                "names an attacker in no zone the spec places (CR 509.1c)"
            );
            continue;
        }
        // An attacker in no zone of the game never attacks again, so the
        // requirement naming it binds nothing (CR 509.1c: "if able").
        const placed = refs.filter(
            (ref): ref is ScenarioZoneObjectRef => typeof ref !== "string"
        );
        if (placed.length > 0) out[key] = placed;
    }
    const grants = card.grantedAttackRequirements ?? [];
    if (grants.length > 0) {
        const lowered = lowerAttackGrants(grants, names);
        if (lowered) out.grantedAttackRequirements = lowered;
        else {
            refuse(
                "grantedAttackRequirements",
                "names an unseated player (CR 508.1d)"
            );
        }
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/** The attack-requirement grants in the engine's order, which decides whose
 *  pinned player answers first; `undefined` when one names an unseated
 *  player. Their timestamps are re-minted by the rebuild: no reader compares
 *  them. */
function lowerAttackGrants(
    grants: readonly GrantedAttackRequirement[],
    names: CombatRuleNames
): ScenarioCardCombatRules["grantedAttackRequirements"] {
    const out: NonNullable<
        ScenarioCardCombatRules["grantedAttackRequirements"]
    > = [];
    for (let i = 0; i < grants.length; i++) {
        const { duration, defenderId } = grants[i];
        const defender =
            defenderId === undefined ? undefined : names.seatOf(defenderId);
        if (defenderId !== undefined && !defender) return undefined;
        if (
            duration?.playerId !== undefined &&
            !names.seatOf(duration.playerId)
        ) {
            return undefined;
        }
        out.push({
            ...(duration ? { duration: names.durationOf(duration) } : {}),
            ...(defender ? { defender } : {}),
        });
    }
    return out;
}

/** The inverse of {@link lowerCardCombatRules}, on the finished board. */
export function seedCardCombatRules(
    state: GameState,
    pending: readonly PendingCombatRules[],
    ids: CombatRuleIds
): void {
    for (let i = 0; i < pending.length; i++) {
        const { card, rules } = pending[i];
        for (let j = 0; j < SCENARIO_CARD_COMBAT_FLAGS.length; j++) {
            const key = SCENARIO_CARD_COMBAT_FLAGS[j];
            if (rules[key]) card[key] = true;
        }
        if (rules.canBlockAdditional !== undefined) {
            card.canBlockAdditional = rules.canBlockAdditional;
        }
        if (rules.cantBeBlockedBySubtypesThisTurn) {
            card.cantBeBlockedBySubtypesThisTurn =
                rules.cantBeBlockedBySubtypesThisTurn.slice();
        }
        if (rules.cantBeBlockedExceptByThisTurn) {
            card.cantBeBlockedExceptByThisTurn = structuredClone(
                rules.cantBeBlockedExceptByThisTurn
            );
        }
        for (let j = 0; j < MUST_BLOCK_KEYS.length; j++) {
            const key = MUST_BLOCK_KEYS[j];
            const refs = rules[key];
            if (!refs) continue;
            card[key] = refs.map((ref) =>
                ids.instanceId(ref, `a card's combatRules.${key}`)
            );
        }
        if (rules.grantedAttackRequirements) {
            card.grantedAttackRequirements =
                rules.grantedAttackRequirements.map((grant) => ({
                    ...(grant.duration
                        ? { duration: ids.durationOf(grant.duration) }
                        : {}),
                    seq: allocStaticTimestamp(state),
                    ...(grant.defender
                        ? { defenderId: ids.playerId(grant.defender) }
                        : {}),
                }));
        }
    }
}

/** Lower the game's combat rules into `spec.combatRules`, omitted when none
 *  stands. */
export function lowerGameCombatRules(
    state: GameState,
    spec: ScenarioSpec,
    names: CombatRuleNames,
    refuse: (field: string, why: string) => void
): void {
    const out: ScenarioCombatRules = {};
    for (let i = 0; i < SCENARIO_COMBAT_FLAGS.length; i++) {
        const key = SCENARIO_COMBAT_FLAGS[i];
        if (state[key]) out[key] = true;
    }
    const seatKeys = [
        "allCreaturesMustAttack",
        "playerAttackRequirements",
    ] as const;
    for (let i = 0; i < seatKeys.length; i++) {
        const key = seatKeys[i];
        const playerId = state[key];
        if (playerId === undefined) continue;
        const seat = names.seatOf(playerId);
        if (seat) out[key] = seat;
        else refuse(key, "names an unseated player");
    }
    const piles = (state.combatBlockRestrictions ?? []).map((row) => ({
        attacker: names.refOf(row.attackerId),
        allowedPileLabel: row.allowedPileLabel,
    }));
    if (piles.some((row) => row.attacker === "unplaceable")) {
        refuse(
            "combatBlockRestrictions",
            "names an attacker in no zone the spec places (CR 509.1b)"
        );
    } else {
        // An attacker in no zone of the game is blocked by nobody, so the
        // restriction on it decides nothing.
        const placed = piles.flatMap(({ attacker, allowedPileLabel }) =>
            typeof attacker === "string" ? [] : [{ attacker, allowedPileLabel }]
        );
        if (placed.length > 0) out.combatBlockRestrictions = placed;
    }
    if (Object.keys(out).length > 0) spec.combatRules = out;
}

/** The inverse of {@link lowerGameCombatRules}. EVERY field is written, an
 *  omitted one as absent, so a rebuild onto a live game inherits none of that
 *  game's combat rules. */
export function seedGameCombatRules(
    state: GameState,
    rules: ScenarioCombatRules | undefined,
    ids: CombatRuleIds
): void {
    for (let i = 0; i < SCENARIO_COMBAT_FLAGS.length; i++) {
        const key = SCENARIO_COMBAT_FLAGS[i];
        state[key] = rules?.[key] ? true : undefined;
    }
    state.allCreaturesMustAttack = rules?.allCreaturesMustAttack
        ? ids.playerId(rules.allCreaturesMustAttack)
        : undefined;
    state.playerAttackRequirements = rules?.playerAttackRequirements
        ? ids.playerId(rules.playerAttackRequirements)
        : undefined;
    state.combatBlockRestrictions = rules?.combatBlockRestrictions?.map(
        (row) => ({
            attackerId: ids.instanceId(
                row.attacker,
                "combatRules.combatBlockRestrictions"
            ),
            allowedPileLabel: row.allowedPileLabel,
        })
    );
}
