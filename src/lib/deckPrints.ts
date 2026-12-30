// Which printing a deck's card shows (issue #15196). First match wins:
//   1. the printing chosen FOR THIS DECK (`DeckCard.printChosen`);
//   2. the user's own printing of the card (`userCardPrints`);
//   3. the default printing the deck stores.
// Applied when a deck is READ, so a new preference reaches every saved deck and
// every preset at once and nothing is rewritten in the database.
import type { CardPrinting } from "@convex/cards/catalogue";
import { foldCardName } from "@convex/cards/textNormalize";
import type {
    StoredColumnLayout,
    StoredDeckColumnLayout,
} from "@convex/deckLayout";
import { FORMAT_RULES, type FormatId } from "@convex/formats";
import type { DeckCard } from "~/types/game";

export type PreferredPrint = (cardName: string) => CardPrinting | undefined;

/** Whether the user's printings reach a deck of this Format. Not where the
 *  Format has its own list of sets (Premodern, Alpha 40, Old School), nor in
 *  Limited, where the printing is the one that was opened. */
export function followsUserPrints(format: FormatId): boolean {
    return format !== "limited" && FORMAT_RULES[format].allowedSets === null;
}

const ZONES = ["maindeck", "sideboard"] as const;

// Works on the STORED shape and imports `convex/deckLayout` for types only: its
// runtime edge to the card registry would put the catalogue in the static
// closure of every light surface that shows a deck (the Setup flow).

/** One Zone's stored Pins with `staleIds` re-keyed to `printId`: a Pin already
 *  at `printId` wins per namespace. The same object when no Pin moves. */
function remapZonePins(
    zone: StoredColumnLayout,
    staleIds: readonly string[],
    printId: string
): StoredColumnLayout {
    if (!zone.pins) return zone;
    let pins = zone.pins;
    for (const stale of staleIds) {
        const moved = pins[stale];
        if (!moved || stale === printId) continue;
        const { [stale]: _gone, ...rest } = pins;
        pins = { ...rest, [printId]: { ...moved, ...rest[printId] } };
    }
    return pins === zone.pins ? zone : { ...zone, pins };
}

/** A stored Layout whose Card Pins follow their card to a new printing: a Pin
 *  is keyed by the printing's id. The same object when no Pin moves. */
export function remapStoredPins(
    layout: StoredDeckColumnLayout | undefined,
    staleIds: readonly string[],
    printId: string
): StoredDeckColumnLayout | undefined {
    if (!layout) return layout;
    let next = layout;
    for (const zone of ZONES) {
        const stored = layout[zone];
        if (!stored) continue;
        const moved = remapZonePins(stored, staleIds, printId);
        if (moved !== stored) next = { ...next, [zone]: moved };
    }
    return next;
}

interface PrintedDeck {
    format: FormatId;
    cards: DeckCard[];
    sideboard?: DeckCard[];
    featuredCardId?: string | null;
    layout?: StoredDeckColumnLayout;
}

/** The deck with the user's printings in place of the default ones; the deck
 *  art and the Card Pins follow. The same object when nothing changes. */
export function applyUserPrints<D extends PrintedDeck>(
    deck: D,
    preferredFor: PreferredPrint
): D {
    if (!followsUserPrints(deck.format)) return deck;
    const all = [...deck.cards, ...(deck.sideboard ?? [])];
    // One card in two printings was mixed on purpose: left alone.
    const printings = new Map<string, Set<string>>();
    const chosen = new Set<string>();
    for (const card of all) {
        const key = foldCardName(card.cardName);
        printings.set(key, (printings.get(key) ?? new Set()).add(card.cardId));
        if (card.printChosen) chosen.add(key);
    }
    const swap = new Map<string, string>();
    for (const card of all) {
        const key = foldCardName(card.cardName);
        const print = preferredFor(card.cardName);
        if (
            print &&
            print.printId !== card.cardId &&
            !chosen.has(key) &&
            printings.get(key)?.size === 1
        )
            swap.set(card.cardId, print.printId);
    }
    if (swap.size === 0) return deck;
    const reprint = (card: DeckCard): DeckCard => {
        const printId = swap.get(card.cardId);
        return printId ? { ...card, cardId: printId } : card;
    };
    let { layout } = deck;
    for (const [stale, printId] of swap)
        layout = remapStoredPins(layout, [stale], printId);
    const art = deck.featuredCardId && swap.get(deck.featuredCardId);
    return {
        ...deck,
        cards: deck.cards.map(reprint),
        ...(deck.sideboard && { sideboard: deck.sideboard.map(reprint) }),
        ...(art && { featuredCardId: art }),
        ...(layout && { layout }),
    };
}

/** Deck entries without the per-deck mark: what leaves the editor's own save
 *  (a preset, a game about to start) stores none. */
export function withoutPrintMarks<C extends DeckCard>(cards: C[]): C[] {
    if (!cards.some((c) => c.printChosen !== undefined)) return cards;
    return cards.map((card) => {
        const rest = { ...card };
        delete rest.printChosen;
        return rest;
    });
}

/** A saved deck as every screen but the editor shows it: printings resolved,
 *  marks spent. */
export function deckAsShown<D extends PrintedDeck>(
    deck: D,
    preferredFor: PreferredPrint
): D {
    const shown = applyUserPrints(deck, preferredFor);
    const cards = withoutPrintMarks(shown.cards);
    const sideboard = shown.sideboard && withoutPrintMarks(shown.sideboard);
    return cards === shown.cards && sideboard === shown.sideboard
        ? shown
        : { ...shown, cards, ...(sideboard && { sideboard }) };
}
