// "You may play cards exiled with [this object]" — the battlefield-derived
// permission over a permanent's LINKED exile pile (CR 607.2b), declared as
// `CardDefinition.playsCardsExiledWithThis` (Valgavoth, Terror Eater).
//
// The pile is the set of exiled cards whose `exiledBySourceId` names the
// permanent: the link its own exile-producing ability stamped (a graveyard-
// bound replacement's `exiledWithSourceId`, `applyGraveyardRedirectStamp`). The
// permission is a static ability's effect, so it is never stamped on the
// cards: it is read live off the battlefield every time (CR 611.3a). It ends
// the moment the permanent leaves or loses its abilities, it moves with a
// control change (the controller holds it), and a permanent that comes back is
// a new object whose old links are already gone (CR 400.7,
// `clearExileLinksToEnteringSource`).
//
// This module is the ONE authority: the exile cast routes (`gre/castCost.ts`,
// the `"linked"` route), the land play (`gre/playLand.ts`, `gre/rules.ts`), the
// life payment and the projection all ask it.

import type { CardDefinition } from "../cards/types";
import { liveStaticDefinition } from "./constants";
import type { CardInstanceState, GameState } from "./state/declarations";

export type LinkedExilePlayPermission = NonNullable<
    CardDefinition["playsCardsExiledWithThis"]
>;

/** The permission `card`'s linking permanent declares, with that permanent's
 *  controller (who holds it), or `undefined` when the card is linked to no
 *  permanent on the battlefield carrying one. Ignores the timing gate: what
 *  decides whether the holder sees a Play/Cast button at all. */
function linkedExilePlaySource(
    state: GameState,
    card: Pick<CardInstanceState, "exiledBySourceId">
): { holderId: string; permission: LinkedExilePlayPermission } | undefined {
    const sourceId = card.exiledBySourceId;
    if (sourceId === undefined) return undefined;
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const source = playerList[i].battlefield.find((c) => c.id === sourceId);
        if (source === undefined) continue;
        const permission =
            liveStaticDefinition(source)?.playsCardsExiledWithThis;
        return permission === undefined
            ? undefined
            : { holderId: source.controllerId, permission };
    }
    return undefined;
}

/** The player who holds a linked-exile play permission on `card`, open or not
 *  (the projection's `linkedExilePlayBy`), or `undefined`. */
export function linkedExilePlayHolder(
    state: GameState,
    card: Pick<CardInstanceState, "exiledBySourceId">
): string | undefined {
    return linkedExilePlaySource(state, card)?.holderId;
}

/** CR 607.2b / 601.3 — the permission `casterId` holds RIGHT NOW to play
 *  `card` out of exile because it was exiled with a permanent they control
 *  that says so, or `undefined`. "During your turn" (`duringYourTurnOnly`)
 *  closes it on any other player's turn. */
export function linkedExilePlayGrant(
    state: GameState,
    card: Pick<CardInstanceState, "exiledBySourceId">,
    casterId: string
): LinkedExilePlayPermission | undefined {
    const source = linkedExilePlaySource(state, card);
    if (source === undefined || source.holderId !== casterId) return undefined;
    if (
        source.permission.duringYourTurnOnly === true &&
        state.activePlayerId !== casterId
    ) {
        return undefined;
    }
    return source.permission;
}
