// The deck page's vocabulary (issue #15161). Derived from the deck's cards on
// the client; nothing here is stored.
import type { DragEvent, HTMLAttributes, ReactNode } from "react";
import type { CardType, Color } from "@convex/cards/types";
import type { SideboardZone } from "~/lib/sideboard-pool";

/** W U B R G, then M (two or more colours) and C (none). */
export type DeckColorKey = "W" | "U" | "B" | "R" | "G" | "M" | "C";

/** One distinct printing of the deck, with its copies. */
export interface DeckRow {
    /** The chosen printing (`DeckCard.cardId`). */
    cardId: string;
    definitionId?: string;
    /** This printing was picked for this deck (`DeckCard.printChosen`). */
    printChosen?: true;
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
    /** A Column the player made: it stays while empty. */
    manual?: true;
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

/** Where a card sits, in the words Sideboarding uses. */
export type DeckZone = SideboardZone;

/** What the page around the cards adds to one of them: the deck page its
 *  legality, the editor its controls too (issue #15196). */
export interface DeckCardExtras {
    /** The format refuses the card. */
    illegal?: boolean;
    /** Drawn over the card while it is pointed at or focused. */
    controls?: ReactNode;
    drag?: {
        draggable: true;
        onDragStart: (e: DragEvent<HTMLElement>) => void;
        onDragEnd: () => void;
    };
}

export type DeckCardExtrasFor = (
    row: DeckRow,
    zone: DeckZone,
    shape: "tile" | "row"
) => DeckCardExtras;

/** What the editor adds to one group of the Piles. */
export interface DeckGroupExtras {
    /** Beside the title: a manual Column's own controls. */
    actions?: ReactNode;
    /** Makes the whole group a place to drop a card. */
    drop?: Pick<
        HTMLAttributes<HTMLElement>,
        "onDragOver" | "onDragLeave" | "onDrop"
    >;
    /** A dragged card is over it. */
    over?: boolean;
}
