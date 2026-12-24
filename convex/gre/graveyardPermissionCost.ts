// The additional cost a graveyard play permission charges on top of a spell's
// own costs (CR 601.2b). It is laid over the card definition as `oneOf` legs,
// so the announcement, the pickers, the commit and the Bot all pay it through
// the machinery an `additionalCosts` leg already has.
import type { CardDefinition } from "../cards/types";
import { graveyardCastMechanism } from "./castCost";
import { FORAGE_ADDITIONAL_COST_LEGS } from "./forage";
import { selectGraveyardPlayPermission } from "./rules";
import type { CardInstanceState, GameState } from "./state/declarations";

/** `def` as `casterId`'s cast of `card` must pay it: unchanged unless that cast
 *  runs under a graveyard play permission that charges an additional cost. */
export function withPermissionCosts<
    D extends CardDefinition | null | undefined,
>(
    state: GameState,
    casterId: string,
    card: CardInstanceState | undefined,
    def: D
): D {
    if (!def || !card) return def;
    const player = state.players.find((p) => p.id === casterId);
    if (!player?.graveyard.some((c) => c.id === card.id)) return def;
    if (graveyardCastMechanism(state, player, card, casterId) !== "permission")
        return def;
    const permission = selectGraveyardPlayPermission(
        state,
        player,
        "cast",
        card
    );
    if (permission?.additionalCost !== "forage") return def;
    return {
        ...def,
        additionalCosts: { oneOf: [...FORAGE_ADDITIONAL_COST_LEGS] },
    };
}
