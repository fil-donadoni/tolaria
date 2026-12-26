// The additional cost a graveyard play permission charges on top of a spell's
// own costs (CR 601.2b). It is laid over the card definition — a forage as
// `oneOf` legs carrying the card's own cost, life as `payLife` — so the announcement, the pickers, the
// commit and the Bot all pay it through the machinery `additionalCosts` has.
import type {
    CardDefinition,
    LiveGraveyardPlayPermission,
} from "../cards/types";
import { withAdditionalLife, withForageCost } from "./additionalCost";
import {
    graveyardCastMechanism,
    graveyardPermissionCastChoice,
} from "./castCost";
import { selectGraveyardPlayPermission, type CastAnnouncement } from "./rules";
import type {
    CardInstanceState,
    GameState,
    PlayerState,
} from "./state/declarations";

/** CR 601.3 / 601.2b — `announceCast`'s `viaGraveyardPermission`: the caster
 *  casts `cardInstanceId` out of their graveyard under the graveyard play
 *  permission that charges a cost rather than under the card's own retrace or
 *  "you may cast this card from your graveyard". Refused where it chooses
 *  nothing ({@link graveyardPermissionCastChoice}); else written on the card
 *  (`castUnderGraveyardPermission`), where every reader of the mechanism, the
 *  permission's charge and its riders finds it until the cast commits or is
 *  abandoned. */
export function announceGraveyardPermissionCast(
    state: GameState,
    player: PlayerState,
    cardInstanceId: string,
    chosen: boolean
): void {
    if (!chosen) return;
    const card = player.graveyard.find((c) => c.id === cardInstanceId);
    if (!card || !graveyardPermissionCastChoice(state, player, card)) {
        throw new Error(
            "No graveyard permission with a cost of its own lets you choose it for that spell"
        );
    }
    card.castUnderGraveyardPermission = true;
}

/** The graveyard play permission `casterId`'s cast of `card` runs under, or
 *  `undefined` when it runs under another mechanism or from another zone, or
 *  no permission covers the spell `announced` names (CR 601.3e). */
function castPermissionOf(
    state: GameState,
    casterId: string,
    card: CardInstanceState,
    announced?: CastAnnouncement
): LiveGraveyardPlayPermission | undefined {
    const player = state.players.find((p) => p.id === casterId);
    if (!player?.graveyard.some((c) => c.id === card.id)) return undefined;
    if (graveyardCastMechanism(state, player, card, casterId) !== "permission")
        return undefined;
    return selectGraveyardPlayPermission(
        state,
        player,
        "cast",
        card,
        announced
    );
}

/** CR 119.4 — the life that permission charges `casterId`'s cast of `card`. */
export function permissionAdditionalLife(
    state: GameState,
    casterId: string,
    card: CardInstanceState,
    announced?: CastAnnouncement
): number {
    return (
        castPermissionOf(state, casterId, card, announced)?.additionalLife ?? 0
    );
}

/** `def` as `casterId`'s cast of `card` must pay it: unchanged unless that cast
 *  runs under a graveyard play permission that charges an additional cost. */
export function withPermissionCosts<
    D extends CardDefinition | null | undefined,
>(
    state: GameState,
    casterId: string,
    card: CardInstanceState | undefined,
    def: D,
    announced?: CastAnnouncement
): D {
    if (!def || !card) return def;
    const permission = castPermissionOf(state, casterId, card, announced);
    if (!permission) return def;
    const base =
        permission.additionalCost === "forage"
            ? withForageCost(def.additionalCosts)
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
