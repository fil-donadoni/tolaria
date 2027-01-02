// A search that puts a land card into its controller's hand while that
// player's land drop for the turn is still open, and the hand holds no land
// to make it with.
//
// CR 305.1 lets a player play a land only during a main phase of their own
// turn, and CR 305.2 gives them one such play per turn. The land found now is
// played now; the same search held for the opponent's end step finds the same
// land a turn too late for this turn's drop. So the later window does not
// reach the board the activation reaches, and the `hold-trick` rule's premise
// (holding is outcome-equal, and keeps an option) does not hold for it.

import type { ActivatedAbility, EffectOp } from "../../cards/types";
import { childOpArrays } from "./effectOpChildren";
import { isLandDropOpen } from "./asEntersDiscard";
import type { GameState, PlayerState } from "../state";

function filterTypes(filter: unknown): readonly string[] {
    const type = (filter as { type?: string | readonly string[] } | undefined)
        ?.type;
    if (type === undefined) return [];
    return typeof type === "string" ? [type] : type;
}

/** Whether `ops` search the controller's library for a land card and move
 *  what they bound into the controller's hand. */
function searchesLandToHand(ops: readonly EffectOp[]): boolean {
    const landBinds = new Set<string>();
    let found = false;
    const walk = (list: readonly EffectOp[]): void => {
        for (let i = 0; i < list.length && !found; i++) {
            const op = list[i] as EffectOp & Record<string, unknown>;
            if (
                op.op === "choice" &&
                op.kind === "search-library" &&
                op.player === "controller" &&
                typeof op.bind === "string" &&
                filterTypes(op.filter).includes("Land")
            ) {
                landBinds.add(op.bind);
            }
            if (
                op.op === "moveZone" &&
                op.to === "hand" &&
                op.player === "controller"
            ) {
                const ref = (op.cards as { ref?: string } | undefined)?.ref;
                if (ref !== undefined && landBinds.has(ref)) found = true;
            }
            const children = childOpArrays(list[i]);
            for (let c = 0; c < children.length; c++) walk(children[c]);
        }
    };
    walk(ops);
    return found;
}

/** True when `ability`, activated by `player` now, searches for a land card
 *  to hand while `player`'s land drop is open this turn and no land card is
 *  in its hand (CR 305.1, CR 305.2): the find's play is this turn's, and no
 *  later window can make it. */
export function fetchesLandForOpenDrop(
    state: GameState,
    player: PlayerState,
    ability: Pick<ActivatedAbility, "effects">
): boolean {
    if (state.activePlayerId !== player.id) return false;
    if (!isLandDropOpen(state, player)) return false;
    if (player.hand.some((c) => c.types.includes("Land"))) return false;
    return searchesLandToHand(ability.effects ?? []);
}
