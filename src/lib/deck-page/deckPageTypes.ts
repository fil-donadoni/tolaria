// The deck page's vocabulary (issue #15161). Derived from the deck's cards on
// the client; nothing here is stored.
import type { CardType, Color } from "@convex/cards/types";

/** W U B R G, then M (two or more colours) and C (none). */
export type DeckColorKey = "W" | "U" | "B" | "R" | "G" | "M" | "C";

/** One distinct printing of the deck, with its copies. */
export interface DeckRow {
    /** The chosen printing (`DeckCard.cardId`). */
    cardId: string;
    definitionId?: string;
    name: string;
    count: number;
    /** False when neither the registry nor the catalogue can describe the
     *  card: it is listed, and left out of every statistic. */
    known: boolean;
    isLand: boolean;
    isCreature: boolean;
    manaValue: number;
    /** Curve bucket, an index of `CURVE_LABELS`. */
    bucket: number;
    /** The printed cost as a symbol string, empty when there is none. */
    cost: string;
    /** Coloured mana symbols in ONE copy's cost. */
    pips: Partial<Record<Color, number>>;
    /** Colours one copy could produce. */
    makes: readonly Color[];
}

/** One heading and its cards, in the Piles and in the List. */
export interface DeckGroup {
    /** The Column Layout engine's column id, or `side` for the Sideboard. */
    key: string;
    title: string;
    rows: readonly DeckRow[];
    /** Set by the Colour grouping. */
    color?: DeckColorKey;
    /** Set by the Type grouping. */
    type?: CardType;
}

/** The whole deck, or one half of it under Split creatures. */
export interface DeckBand {
    key: "all" | "creatures" | "others";
    /** Maindeck copies in the band. */
    count: number;
    groups: readonly DeckGroup[];
}

/** The cards a chart puts in the spotlight. */
export interface DeckFocus {
    title: string;
    ids: ReadonlySet<string>;
    /** Set when a bar of the page's own curve was picked: the cards light up
     *  where they are, so no list of them is shown. */
    bucket?: number;
}
