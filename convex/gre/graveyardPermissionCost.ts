// The additional cost a graveyard play permission charges on top of a spell's
// own costs (CR 601.2b). It is laid over the card definition — a forage as
// `oneOf` legs, life as `payLife` — so the announcement, the pickers, the
// commit and the Bot all pay it through the machinery `additionalCosts` has.
import type {
    CardDefinition,
    LiveGraveyardPlayPermission,
} from "../cards/types";
import { withAdditionalLife } from "./additionalCost";
import { graveyardCastMechanism } from "./castCost";
import { FORAGE_ADDITIONAL_COST_LEGS } from "./forage";
import { selectGraveyardPlayPermission } from "./rules";
import type { CardInstanceState, GameState } from "./state/declarations";

/** The graveyard play permission `casterId`'s cast of `card` runs under, or
 *  `undefined` when it runs under another mechanism or from another zone. */
function castPermissionOf(
    state: GameState,
    casterId: string,
    card: CardInstanceState
): LiveGraveyardPlayPermission | undefined {
    const player = state.players.find((p) => p.id === casterId);
    if (!player?.graveyard.some((c) => c.id === card.id)) return undefined;
    if (graveyardCastMechanism(state, player, card, casterId) !== "permission")
        return undefined;
    return selectGraveyardPlayPermission(state, player, "cast", card);
}

/** CR 119.4 — the life that permission charges `casterId`'s cast of `card`. */
export function permissionAdditionalLife(
    state: GameState,
    casterId: string,
    card: CardInstanceState
): number {
    return castPermissionOf(state, casterId, card)?.additionalLife ?? 0;
}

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
    const permission = castPermissionOf(state, casterId, card);
    if (!permission) return def;
    const base =
        permission.additionalCost === "forage"
            ? { oneOf: [...FORAGE_ADDITIONAL_COST_LEGS] }
            : def.additionalCosts;
    if (permission.additionalLife !== undefined)
        return {
            ...def,
            additionalCosts: withAdditionalLife(
                base,
                permission.additionalLife
            ),
        };
    return base === def.additionalCosts
        ? def
        : { ...def, additionalCosts: base };
}
