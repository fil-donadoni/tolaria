// Graveyard-position readers (issue #9555) — the permanents a player controls
// whose text reads the TOP card of that player's graveyard, and so give the
// CR 404.3 arrangement of a graveyard batch a value the Bot can act on.
//
// The CLASS, never a card (ADR 0102): a reader is detected off the structured
// `fullText` field of its layer-1 definition (CR 612.6, `gre/fullText.ts`),
// never a name. The reads come from `graveyardOrderReadsOf`
// (`cards/graveyardOrder.ts`), the one definition of an order reader the
// CR 404.3 prompt gate shares; this detector keeps its `top-full-text` family.
// A second family joins by reading another read kind, not by a registry row.
//
// `copiableDefId` is deliberate: a reader already presenting another card's
// text carries that card's id in `card.card.id`, and only the anchor still
// says it is a reader.

import type { CardType } from "../../cards/types";
import { graveyardOrderReadsOf } from "../../cards/graveyardOrder";
import { declaresFullTextEffect, tryGetDefinition } from "../../cards";
import { copiableDefId } from "../fullText";
import type { CardInstanceState } from "../state";

/** What a reader is read off: the layer-1 anchor, the presented id, face-down
 *  status and control. Structural, so the client's projected state (a slim
 *  `card: { id }`) reads the same board the search reads. */
type ReaderCard = Pick<
    CardInstanceState,
    "fullTextAnchor" | "faceDown" | "controllerId"
> & { card: { id?: string } | Record<string, unknown> };

/** The board a reader scan needs — a `GameState` or the projected public one. */
export type ReaderBoard = {
    players: ReadonlyArray<{
        id: string;
        battlefield: ReadonlyArray<ReaderCard>;
    }>;
};

/** The card types `card`'s layer-1 text wants on top of its controller's
 *  graveyard: its `top-full-text` order reads (`graveyardOrderReadsOf`, the
 *  one definition of an order reader the CR 404.3 prompt gate shares). A
 *  face-down reader reads nothing (CR 708.2). */
function topReadTypesOf(card: ReaderCard): CardType[] {
    if (card.faceDown) return [];
    const layer1Id = copiableDefId({
        card: card.card as Record<string, unknown>,
        fullTextAnchor: card.fullTextAnchor,
    });
    if (!declaresFullTextEffect(layer1Id)) return [];
    const def = tryGetDefinition(layer1Id);
    if (!def) return [];
    const out: CardType[] = [];
    const reads = graveyardOrderReadsOf(def);
    for (let i = 0; i < reads.length; i++) {
        const read = reads[i];
        if (read.kind === "top-full-text") out.push(read.requiresType);
    }
    return out;
}

/** The card types the readers `playerId` controls want on top of
 *  `playerId`'s own graveyard. Empty when the player controls no reader —
 *  the gate every consumer tests first: with no reader the arrangement is
 *  not a decision (`graveyardOrderCandidates`, `choiceCandidates.ts`). */
export function graveyardTopReadTypes(
    state: ReaderBoard,
    playerId: string
): Set<CardType> {
    const out = new Set<CardType>();
    const player = state.players.find((p) => p.id === playerId);
    const cardList = player?.battlefield ?? [];
    for (let i = 0; i < cardList.length; i++) {
        const card = cardList[i];
        if (card.controllerId !== playerId) continue;
        const typeList = topReadTypesOf(card);
        for (let j = 0; j < typeList.length; j++) {
            const type = typeList[j];
            out.add(type);
        }
    }
    return out;
}
