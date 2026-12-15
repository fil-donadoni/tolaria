// The Lowering of what comes after a decision in the turn order (ADR 0189): an
// extra turn or combat already earned, a draw step or a turn that will be
// skipped, a permanent that will not untap. What a resolved effect left
// behind, which nothing on the rebuilt board could re-derive. None is inert —
// the Bot's search looks ahead through each of them.
//
// On the game, `spec.turnStructure`:
//  - CR 500.7 — `extraTurns`, `scheduledExtraTurns`;
//  - CR 500.8 — `extraPhases`, `extraCombatsThisTurn`;
//  - CR 504.1 / 614.10 — `skipDrawStepThisTurn`;
//  - CR 614.10 / 614.10a — `skipNextTurn`, the one field that rides on the
//    player, lowered as a count per seat.
//
// On a battlefield permanent, `ScenarioCard.turnStructure`:
//  - CR 502.3 / 701.43a — `skipNextUntap`;
//  - CR 502.3 / 611.2b — `untapLockedBy`.
//
// Each key is named after its engine field. A player is a seat and a source
// of a lock a zone reference, because a rebuild reassigns both ids. The card
// fields are read by the untap step of a permanent on the battlefield and a
// card returning there is reset first (CR 400.7), so one left on a card in
// another zone says nothing and is not lowered.

import type {
    ScenarioCardTurnStructure,
    ScenarioSpec,
    ScenarioTurnStructure,
} from "../debugScenarioSpec";
import type { CombatRuleIds, CombatRuleNames } from "./scenarioCombatRules";
import type { CardInstanceState, GameState } from "./state";

/** How the Lowering names a player and an object: the same as the combat
 *  rules', supplied by `scenarioBuilder.ts` so this module stays below it. */
export type TurnStructureNames = Pick<CombatRuleNames, "seatOf" | "refOf">;

/** The inverse of {@link TurnStructureNames}, on the rebuilt board. */
export type TurnStructureIds = Pick<CombatRuleIds, "playerId" | "instanceId">;

/** One placed permanent whose untap restrictions are seeded once the whole
 *  board is placed: a source it is locked by can be listed after it. */
export type PendingTurnStructure = {
    card: CardInstanceState;
    rules: ScenarioCardTurnStructure;
};

/** The untap restrictions on a battlefield permanent, or `undefined` when it
 *  carries none. `refuse` reports a field the spec cannot carry, by name. */
export function lowerCardTurnStructure(
    card: CardInstanceState,
    names: TurnStructureNames,
    refuse: (field: string, why: string) => void
): ScenarioCardTurnStructure | undefined {
    const out: ScenarioCardTurnStructure = {};
    if (card.skipNextUntap) out.skipNextUntap = true;
    const refs = (card.untapLockedBy ?? []).map(names.refOf);
    if (refs.includes("unplaceable")) {
        refuse(
            "untapLockedBy",
            "names a source in no zone the spec places (CR 611.2b)"
        );
    } else {
        // A source in no zone of the game is no longer tapped, so the lock it
        // held ends at the next state-based check and binds nothing
        // (CR 611.2b).
        const placed = refs.flatMap((ref) =>
            typeof ref === "string" ? [] : [ref]
        );
        if (placed.length > 0) out.untapLockedBy = placed;
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/** The inverse of {@link lowerCardTurnStructure}, on the finished board. */
export function seedCardTurnStructure(
    pending: readonly PendingTurnStructure[],
    ids: TurnStructureIds
): void {
    for (let i = 0; i < pending.length; i++) {
        const { card, rules } = pending[i];
        if (rules.skipNextUntap) card.skipNextUntap = true;
        if (rules.untapLockedBy) {
            card.untapLockedBy = rules.untapLockedBy.map((ref) =>
                ids.instanceId(ref, "a card's turnStructure.untapLockedBy")
            );
        }
    }
}

/** The seats of `playerIds` in order, or `undefined` when one seats nobody. */
function seatsOf(
    playerIds: readonly string[],
    names: TurnStructureNames
): ("me" | "opp")[] | undefined {
    const seats: ("me" | "opp")[] = [];
    for (let i = 0; i < playerIds.length; i++) {
        const seat = names.seatOf(playerIds[i]);
        if (!seat) return undefined;
        seats.push(seat);
    }
    return seats;
}

/** Lower the game's turn structure into `spec.turnStructure`, omitted when
 *  none stands. A queue naming a player nobody seats refuses by name. */
export function lowerGameTurnStructure(
    state: GameState,
    spec: ScenarioSpec,
    names: TurnStructureNames,
    refuse: (field: string, why: string) => void
): void {
    const out: ScenarioTurnStructure = {};
    const unseated = (field: string, cr: string) =>
        refuse(field, `names an unseated player (${cr})`);

    const extraTurns = state.extraTurns ?? [];
    if (extraTurns.length > 0) {
        const seats = seatsOf(extraTurns, names);
        if (seats) out.extraTurns = seats;
        else unseated("extraTurns", "CR 500.7");
    }
    const scheduled = state.scheduledExtraTurns ?? [];
    if (scheduled.length > 0) {
        const rows: NonNullable<ScenarioTurnStructure["scheduledExtraTurns"]> =
            [];
        for (let i = 0; i < scheduled.length; i++) {
            const seats = seatsOf(
                [scheduled[i].playerId, scheduled[i].afterNextTurnOf],
                names
            );
            if (!seats) break;
            rows.push({
                player: seats[0],
                afterNextTurnOf: seats[1],
                ...(scheduled[i].armed ? { armed: true as const } : {}),
            });
        }
        if (rows.length === scheduled.length) {
            out.scheduledExtraTurns = rows;
        } else unseated("scheduledExtraTurns", "CR 500.7");
    }
    const phases = state.extraPhases ?? [];
    if (phases.length > 0) {
        out.extraPhases = phases.map(({ kind }) => ({ kind }));
    }
    if (state.extraCombatsThisTurn) {
        out.extraCombatsThisTurn = state.extraCombatsThisTurn;
    }
    const skippedDraws = state.skipDrawStepThisTurn ?? [];
    if (skippedDraws.length > 0) {
        const seats = seatsOf(skippedDraws, names);
        if (seats) out.skipDrawStepThisTurn = seats;
        else unseated("skipDrawStepThisTurn", "CR 504.1");
    }
    const skips: NonNullable<ScenarioTurnStructure["skipNextTurn"]> = {};
    for (let i = 0; i < state.players.length; i++) {
        const player = state.players[i];
        const count = player.skipNextTurn ?? 0;
        if (count <= 0) continue;
        const seat = names.seatOf(player.id);
        if (seat) skips[seat] = count;
    }
    if (Object.keys(skips).length > 0) out.skipNextTurn = skips;

    if (Object.keys(out).length > 0) spec.turnStructure = out;
}

/** The inverse of {@link lowerGameTurnStructure}. EVERY field is written, an
 *  omitted one as absent, so a rebuild onto a live game inherits none of that
 *  game's queued turns, phases or skips. */
export function seedGameTurnStructure(
    state: GameState,
    turns: ScenarioTurnStructure | undefined,
    ids: TurnStructureIds
): void {
    state.extraTurns = turns?.extraTurns?.map(ids.playerId);
    state.scheduledExtraTurns = turns?.scheduledExtraTurns?.map((row) => ({
        playerId: ids.playerId(row.player),
        afterNextTurnOf: ids.playerId(row.afterNextTurnOf),
        ...(row.armed ? { armed: true as const } : {}),
    }));
    state.extraPhases = turns?.extraPhases?.map(({ kind }) => ({ kind }));
    state.extraCombatsThisTurn = turns?.extraCombatsThisTurn;
    state.skipDrawStepThisTurn = turns?.skipDrawStepThisTurn?.map(ids.playerId);
    const seats = ["me", "opp"] as const;
    for (let i = 0; i < seats.length; i++) {
        const playerId = ids.playerId(seats[i]);
        const player = state.players.find((p) => p.id === playerId);
        if (player) player.skipNextTurn = turns?.skipNextTurn?.[seats[i]];
    }
}
