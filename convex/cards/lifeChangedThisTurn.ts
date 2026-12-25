/**
 * CR 119.3 — "you gained life this turn", "you've lost life this turn", "an
 * opponent lost 3 or more life this turn": one condition over the two per-turn
 * life tallies the engine keeps at its life choke points, read by a trigger's
 * intervening-if (CR 603.4) and by a static's "as long as" (CR 611.3a).
 */

import type { LifeChangeDirection } from "./abilities/triggers/lifeChangedTrigger";

export type LifeChangedThisTurnCondition = {
    readonly kind: "life-changed-this-turn";
    /** Whose tallies: the controller's, or any ONE opponent's. */
    readonly player: "you" | "opponent";
    /** The tallies read; `all` is "and", `any` is "or". */
    readonly directions: readonly LifeChangeDirection[];
    readonly combine: "any" | "all";
    /** "3 or more life": the least each tally read must reach; absent is any
     *  change at all. A tally of 0 is no change (CR 119.9). */
    readonly atLeast?: number;
};

/** The two tallies and the players, as every view of the game carries them. An
 *  absent tally reads as nothing gained or lost, so a view without one fails
 *  the condition closed. */
export interface LifeTallyView {
    readonly players: ReadonlyArray<{ readonly id: string }>;
    readonly lifeGainedThisTurn?: Readonly<Record<string, number>>;
    readonly lifeLostThisTurn?: Readonly<Record<string, number>>;
}

/** Whether the condition holds for an ability `controllerId` controls. */
export function lifeChangedThisTurn(
    condition: LifeChangedThisTurnCondition,
    controllerId: string,
    state: LifeTallyView
): boolean {
    const least = Math.max(1, condition.atLeast ?? 1);
    const changed = (playerId: string, direction: LifeChangeDirection) =>
        ((direction === "gained"
            ? state.lifeGainedThisTurn
            : state.lifeLostThisTurn)?.[playerId] ?? 0) >= least;
    return state.players
        .filter((p) =>
            condition.player === "you"
                ? p.id === controllerId
                : p.id !== controllerId
        )
        .some((p) =>
            condition.combine === "all"
                ? condition.directions.every((d) => changed(p.id, d))
                : condition.directions.some((d) => changed(p.id, d))
        );
}

/** CR 119.3 — how many opponents of `controllerId` lost life this turn. */
export function opponentsWhoLostLifeThisTurn(
    controllerId: string,
    state: LifeTallyView
): number {
    return state.players.filter(
        (p) =>
            p.id !== controllerId && (state.lifeLostThisTurn?.[p.id] ?? 0) > 0
    ).length;
}
