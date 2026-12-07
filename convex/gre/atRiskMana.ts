// At-risk mana: what a player loses if the current step or phase ends now.
// Pure and shared — the server drain (`gre/autoPass.ts`), the client auto-pass
// gate and the pass confirmation dialog all read this one predicate.
//
// CR 500.5 — a mana pool empties as a step or phase ends. A unit with a
// lifetime that spans this boundary is spared; which boundary that is stays
// `manaPersistenceSurvives`' call, the authority `emptyManaPools` uses.

import { manaPersistenceSurvives } from "./state";
import type { PlayerState } from "./state";
import type { Phase } from "./types";

export type AtRiskMana = { color: string; amount: number };

/** The mana `player` loses when `leavingPhase` ends, one entry per color.
 *  Empty means nothing is at risk. */
export function atRiskMana(
    player: Pick<PlayerState, "manaPool" | "restrictedMana">,
    leavingPhase: Phase
): AtRiskMana[] {
    const totals: Record<string, number> = {};
    const add = (color: string, amount: number) => {
        if (amount > 0) totals[color] = (totals[color] ?? 0) + amount;
    };
    Object.keys(player.manaPool).forEach((color) =>
        add(color, player.manaPool[color])
    );
    player.restrictedMana?.forEach((unit) => {
        if (!manaPersistenceSurvives(unit.persistsUntil, leavingPhase)) {
            add(unit.color, unit.amount);
        }
    });
    return Object.keys(totals).map((color) => ({
        color,
        amount: totals[color],
    }));
}
