import type { CardLookup } from "@convex/deckLayout";
import { isLandDefinition, manaValue } from "@convex/gre/constants";
import { MANA_COLORS } from "@convex/gre/manaColors";
import { manaCostToString } from "~/lib/card-utils";
import {
    definitionOfDeckEntry,
    type DeckEntryIdentity,
} from "~/lib/deckCardShape";
import { computeDeckStats, CURVE_BUCKET_COUNT } from "~/lib/deckStats";
import type { DeckCard } from "~/types/game";
import type { DeckRow } from "./deckPageTypes";

export const totalCopies = (rows: readonly DeckRow[]): number =>
    rows.reduce((n, r) => n + r.count, 0);

function toRow(card: DeckCard, lookup: CardLookup): DeckRow {
    const { cardId } = card;
    const def = lookup(cardId);
    // Symbols, sources and the printed cost need a real Card Definition: a
    // card only the catalogue knows has a mana value, not a cost.
    const own = computeDeckStats([card]);
    const mv = Math.max(0, manaValue(def?.manaCost));
    return {
        cardId,
        definitionId: card.definitionId,
        ...(card.printChosen && { printChosen: true as const }),
        name: card.cardName ?? def?.name ?? cardId,
        count: 1,
        known: def !== undefined,
        isLand: def !== undefined && isLandDefinition(def),
        isCreature: def?.types.includes("Creature") ?? false,
        manaValue: mv,
        bucket: Math.min(mv, CURVE_BUCKET_COUNT - 1),
        cost: manaCostToString(definitionOfDeckEntry(cardId, card)?.manaCost),
        pips: own.pips,
        makes: MANA_COLORS.filter(
            (c) => own.sources.lands[c] || own.sources.nonlands[c]
        ),
    };
}

/** One row per distinct printing, in the deck's own order. */
export function toDeckRows(
    cards: readonly DeckCard[],
    lookup: CardLookup
): DeckRow[] {
    const byId = new Map<string, DeckRow>();
    for (const card of cards) {
        const seen = byId.get(card.cardId);
        if (seen) seen.count += 1;
        else byId.set(card.cardId, toRow(card, lookup));
    }
    return [...byId.values()];
}

/** The deck entry one more copy of a row is. */
export const deckRowCard = (row: DeckRow): DeckCard => ({
    cardId: row.cardId,
    cardName: row.name,
    ...(row.definitionId && { definitionId: row.definitionId }),
    ...(row.printChosen && { printChosen: true }),
});

/** What names a row's Card Definition when its printing does not. */
export const deckRowIdentity = (row: DeckRow): DeckEntryIdentity => ({
    cardName: row.name,
    definitionId: row.definitionId,
});
