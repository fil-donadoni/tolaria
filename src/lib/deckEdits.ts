// What the Constructed deck editor does to a deck, one function per gesture
// (issue #15196). Pure: each takes the working deck and returns the next one,
// or the SAME object when nothing changes, so a no-op takes no undo step.
// Copies are counted per PRINTING: two printings of a card are two rows.
import type { WorkingDeck } from "~/components/deckbuilder/deckBuilderVariant";
import { effectiveFeatured } from "~/lib/featuredPicker";
import { remapStoredPins } from "~/lib/deckPrints";
import type { DeckZone } from "~/lib/deck-page/deckPageTypes";
import { moveToMaindeck, moveToSideboard } from "~/lib/deckSideboard";
import type { DeckCard, ZoneCard } from "~/types/game";

const LIST = { main: "cards", side: "sideboard" } as const;

export const copiesIn = (
    deck: WorkingDeck,
    zone: DeckZone,
    cardId: string
): number => deck[LIST[zone]].filter((c) => c.cardId === cardId).length;

/** The deck's own entry of a card, the Maindeck's first: what one more copy of
 *  it looks like. */
export const ownEntry = (
    deck: WorkingDeck,
    is: (card: ZoneCard) => boolean
): ZoneCard | undefined => deck.cards.find(is) ?? deck.sideboard.find(is);

export function addCopies(
    deck: WorkingDeck,
    card: DeckCard,
    zone: DeckZone,
    count = 1
): WorkingDeck {
    if (count < 1) return deck;
    const entry = ownEntry(deck, (c) => c.cardId === card.cardId) ?? card;
    const list = LIST[zone];
    return {
        ...deck,
        [list]: [
            ...deck[list],
            ...Array.from({ length: count }, () => ({ ...entry })),
        ],
    };
}

/** Takes out the last copy, so the cards before it keep their order. */
export function removeCopy(
    deck: WorkingDeck,
    cardId: string,
    zone: DeckZone
): WorkingDeck {
    const list = LIST[zone];
    const at = deck[list].findLastIndex((c) => c.cardId === cardId);
    return at < 0
        ? deck
        : { ...deck, [list]: deck[list].filter((_, i) => i !== at) };
}

export function moveCopy(
    deck: WorkingDeck,
    cardId: string,
    from: DeckZone
): WorkingDeck {
    if (copiesIn(deck, from, cardId) === 0) return deck;
    const move = from === "main" ? moveToSideboard : moveToMaindeck;
    const { cards, sideboard } = move(deck, cardId);
    return { ...deck, cards, sideboard };
}

export interface Reprint {
    printId: string;
    /** The printing is this deck's own; without it the deck goes back to
     *  following the user's. */
    chosen: boolean;
    /** Names the card once its id is a printing the registry does not know. */
    definitionId?: string;
    /** The art the deck was opened with, until another is picked. */
    openedArt?: string | null;
}

/** Every copy `stale` names takes another printing, in both zones. The deck
 *  art and the Card Pins follow their card. */
export function reprintCopies(
    deck: WorkingDeck,
    stale: ReadonlySet<string>,
    { printId, chosen, definitionId, openedArt }: Reprint
): WorkingDeck {
    const swap = (card: ZoneCard): ZoneCard => {
        if (!stale.has(card.cardId)) return card;
        const named = card.definitionId ?? definitionId;
        const next = {
            ...card,
            cardId: printId,
            ...(named && { definitionId: named }),
        };
        delete next.printChosen;
        return chosen ? { ...next, printChosen: true } : next;
    };
    const all = [...deck.cards, ...deck.sideboard];
    if (
        !all.some(
            (c) =>
                stale.has(c.cardId) &&
                (c.cardId !== printId || Boolean(c.printChosen) !== chosen)
        )
    )
        return deck;
    const art = effectiveFeatured(deck.featuredCardId, openedArt, deck.cards);
    const layout = remapStoredPins(
        deck.layout,
        [...stale].filter((id) => id !== printId),
        printId
    );
    return {
        ...deck,
        cards: deck.cards.map(swap),
        sideboard: deck.sideboard.map(swap),
        ...(art && stale.has(art) && { featuredCardId: printId }),
        ...(layout && { layout }),
    };
}

/**
 * The deck a decklist asks for. The list says only names, so a card the deck
 * already has keeps its printings: the zone's own copies first, then the other
 * zone's, then more of the same. Only a NEW name takes the parsed printing.
 */
export function replaceCards(
    deck: WorkingDeck,
    parsed: { cards: readonly DeckCard[]; sideboard: readonly DeckCard[] }
): WorkingDeck {
    const left = { main: [...deck.cards], side: [...deck.sideboard] };
    const take = (zone: DeckZone, name: string): ZoneCard | undefined => {
        const at = left[zone].findIndex((c) => c.cardName === name);
        return at < 0 ? undefined : left[zone].splice(at, 1)[0];
    };
    const own = (zone: DeckZone, list: readonly DeckCard[]) =>
        list.map((card) => take(zone, card.cardName) ?? card);
    const fill = (zone: DeckZone, list: readonly DeckCard[]) =>
        list.map((card): ZoneCard => {
            if (deck[LIST[zone]].includes(card)) return card;
            const same = (c: ZoneCard) => c.cardName === card.cardName;
            const kept =
                take(zone === "main" ? "side" : "main", card.cardName) ??
                ownEntry(deck, same);
            return kept ? { ...kept } : card;
        });
    const cards = own("main", parsed.cards);
    const sideboard = own("side", parsed.sideboard);
    return {
        ...deck,
        cards: fill("main", cards),
        sideboard: fill("side", sideboard),
    };
}
